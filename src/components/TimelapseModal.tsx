import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  Film,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  TIMELAPSE_MAX_FRAMES,
  TimelapseFrameRecord,
  clearTimelapseFrames,
  listTimelapseFrames,
} from '../storage/timelapseStorage';
import {createZipBlob, ZipEntryInput} from '../engine/zipWriter';

const FPS_OPTIONS = [6, 12, 24, 30] as const;
type TimelapseFps = (typeof FPS_OPTIONS)[number];

interface TimelapseModalProps {
  isOpen: boolean;
  pageId: string;
  pageLabel: string;
  bookTitle: string;
  isRecordingEnabled: boolean;
  frameVersion: number;
  onToggleRecording: (enabled: boolean) => void;
  onFramesCleared: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

function detectSupportedWebmMime(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(mime)
    ) {
      return mime;
    }
  }
  return null;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds - Math.floor(seconds)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sanitizeFileStem(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || 'shirobook';
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function decodeBlobToDrawable(
  blob: Blob
): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(blob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode timelapse frame'));
    el.src = url;
  });
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => URL.revokeObjectURL(url),
  };
}

export const TimelapseModal: React.FC<TimelapseModalProps> = ({
  isOpen,
  pageId,
  pageLabel,
  bookTitle,
  isRecordingEnabled,
  frameVersion,
  onToggleRecording,
  onFramesCleared,
  onNotify,
  onClose,
}) => {
  const [frames, setFrames] = useState<TimelapseFrameRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [fps, setFps] = useState<TimelapseFps>(12);
  const [confirmClear, setConfirmClear] = useState(false);

  const [exportKind, setExportKind] = useState<'webm' | 'zip' | null>(null);
  const [exportProgress, setExportProgress] = useState({done: 0, total: 0});
  const exportCancelRef = useRef(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawSeqRef = useRef(0);

  const supportedWebmMime = useMemo(() => detectSupportedWebmMime(), []);
  const totalBytes = useMemo(
    () => frames.reduce((acc, f) => acc + (f.byteLength || f.blob.size), 0),
    [frames]
  );

  // Load frames whenever modal opens, page changes, or new frame recorded
  useEffect(() => {
    if (!isOpen || !pageId) return;
    let cancelled = false;
    setIsLoading(true);
    setConfirmClear(false);
    void listTimelapseFrames(pageId)
      .then((list) => {
        if (cancelled) return;
        setFrames(list);
        setCurrentIndex((prev) => {
          if (list.length === 0) return 0;
          return Math.min(prev, list.length - 1);
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, pageId, frameVersion]);

  // Reset playback and cancel any export when modal closes
  useEffect(() => {
    if (!isOpen) {
      setIsPlaying(false);
      setConfirmClear(false);
      exportCancelRef.current = true;
    }
  }, [isOpen]);

  // Render active frame onto the preview canvas
  useEffect(() => {
    if (!isOpen || frames.length === 0) return;
    const frame = frames[Math.max(0, Math.min(currentIndex, frames.length - 1))];
    const canvas = previewCanvasRef.current;
    if (!frame || !canvas) return;

    const seq = ++drawSeqRef.current;
    void decodeBlobToDrawable(frame.blob)
      .then(({source, width, height, cleanup}) => {
        try {
          if (seq !== drawSeqRef.current) return;
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        } finally {
          cleanup();
        }
      })
      .catch(() => {
        // Ignore single-frame decode error
      });
  }, [isOpen, frames, currentIndex]);

  // Playback timer loop
  useEffect(() => {
    if (!isOpen || !isPlaying || frames.length <= 1 || exportKind !== null) {
      return;
    }
    const intervalMs = Math.max(16, Math.round(1000 / fps));
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev >= frames.length - 1) {
          return 0;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isOpen, isPlaying, frames.length, fps, exportKind]);

  // Escape key closes modal (unless exporting)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (exportKind !== null) {
          exportCancelRef.current = true;
        } else {
          onClose();
        }
      } else if (e.key === ' ' && frames.length > 1 && exportKind === null) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'BUTTON')
        ) {
          return;
        }
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, exportKind, frames.length, onClose]);

  const handleStepFrame = useCallback(
    (delta: number) => {
      if (frames.length === 0) return;
      setIsPlaying(false);
      setCurrentIndex((prev) =>
        Math.max(0, Math.min(frames.length - 1, prev + delta))
      );
    },
    [frames.length]
  );

  const handleTogglePlay = useCallback(() => {
    if (frames.length <= 1) return;
    setIsPlaying((prev) => {
      if (!prev && currentIndex >= frames.length - 1) {
        setCurrentIndex(0);
      }
      return !prev;
    });
  }, [frames.length, currentIndex]);

  const handleClearFrames = useCallback(async () => {
    setIsPlaying(false);
    await clearTimelapseFrames(pageId);
    setFrames([]);
    setCurrentIndex(0);
    setConfirmClear(false);
    onFramesCleared();
    onNotify('このページのタイムラプス記録をクリアしました');
  }, [pageId, onFramesCleared, onNotify]);

  const handleExportZip = useCallback(async () => {
    if (frames.length === 0 || exportKind !== null) return;
    setIsPlaying(false);
    exportCancelRef.current = false;
    setExportKind('zip');
    setExportProgress({done: 0, total: frames.length});

    try {
      const entries: ZipEntryInput[] = [];
      for (let i = 0; i < frames.length; i++) {
        if (exportCancelRef.current) {
          onNotify('連番画像の書き出しをキャンセルしました');
          return;
        }
        const f = frames[i];
        const buf = await f.blob.arrayBuffer();
        entries.push({
          name: `frame_${String(i + 1).padStart(4, '0')}.jpg`,
          data: new Uint8Array(buf),
          mtime: new Date(f.createdAt),
        });
        if (i % 10 === 0 || i === frames.length - 1) {
          setExportProgress({done: i + 1, total: frames.length});
          await new Promise<void>((r) => window.setTimeout(r, 0));
        }
      }
      if (exportCancelRef.current) {
        onNotify('連番画像の書き出しをキャンセルしました');
        return;
      }
      const zipBlob = createZipBlob(entries);
      const stem = sanitizeFileStem(`${bookTitle}_${pageLabel}`);
      triggerBlobDownload(zipBlob, `${stem}_timelapse_frames.zip`);
      onNotify(`タイムラプス連番画像（${frames.length}枚）をZIP保存しました`);
    } catch (err) {
      console.error('Timelapse ZIP export failed:', err);
      onNotify('連番画像の書き出しに失敗しました');
    } finally {
      setExportKind(null);
    }
  }, [frames, exportKind, bookTitle, pageLabel, onNotify]);

  const handleExportWebm = useCallback(async () => {
    if (frames.length === 0 || exportKind !== null) return;
    if (!supportedWebmMime) {
      onNotify(
        'このブラウザは WebM 動画書き出しに非対応のため、連番画像 (ZIP) をご利用ください'
      );
      return;
    }

    setIsPlaying(false);
    exportCancelRef.current = false;
    setExportKind('webm');
    setExportProgress({done: 0, total: frames.length});

    const first = frames[0];
    const width = Math.max(16, Math.round(first.width / 2) * 2);
    const height = Math.max(16, Math.round(first.height / 2) * 2);

    const recordCanvas = document.createElement('canvas');
    recordCanvas.width = width;
    recordCanvas.height = height;
    const ctx = recordCanvas.getContext('2d');
    if (!ctx) {
      setExportKind(null);
      onNotify('動画書き出し用キャンバスの初期化に失敗しました');
      return;
    }

    let recorder: MediaRecorder | null = null;
    let stream: MediaStream | null = null;

    try {
      if (typeof recordCanvas.captureStream !== 'function') {
        throw new Error('captureStream is not supported');
      }
      stream = recordCanvas.captureStream(fps);
      const chunks: Blob[] = [];
      recorder = new MediaRecorder(stream, {
        mimeType: supportedWebmMime,
        videoBitsPerSecond: 4_500_000,
      });

      const stopPromise = new Promise<Blob>((resolve, reject) => {
        if (!recorder) {
          reject(new Error('No recorder'));
          return;
        }
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };
        recorder.onstop = () => {
          resolve(new Blob(chunks, {type: supportedWebmMime}));
        };
        recorder.onerror = () => {
          reject(new Error('MediaRecorder encoding error'));
        };
      });

      const frameDelayMs = Math.max(16, Math.round(1000 / fps));
      recorder.start();

      for (let i = 0; i < frames.length; i++) {
        if (exportCancelRef.current) {
          break;
        }
        const frame = frames[i];
        const decoded = await decodeBlobToDrawable(frame.blob);
        try {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          // Preserve aspect ratio cleanly if page was resized mid-session
          const scale = Math.min(
            width / Math.max(1, decoded.width),
            height / Math.max(1, decoded.height)
          );
          const drawW = decoded.width * scale;
          const drawH = decoded.height * scale;
          const drawX = (width - drawW) * 0.5;
          const drawY = (height - drawH) * 0.5;
          ctx.drawImage(decoded.source, drawX, drawY, drawW, drawH);
        } finally {
          decoded.cleanup();
        }
        setExportProgress({done: i + 1, total: frames.length});
        await new Promise<void>((r) => window.setTimeout(r, frameDelayMs));
      }

      // Hold final finished frame briefly so the ending doesn't cut off abruptly
      if (!exportCancelRef.current && frames.length > 0) {
        await new Promise<void>((r) =>
          window.setTimeout(r, Math.min(700, frameDelayMs * 6))
        );
      }

      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      const videoBlob = await stopPromise;

      if (exportCancelRef.current) {
        onNotify('WebM 動画書き出しをキャンセルしました');
        return;
      }
      const stem = sanitizeFileStem(`${bookTitle}_${pageLabel}`);
      triggerBlobDownload(videoBlob, `${stem}_timelapse_${fps}fps.webm`);
      onNotify(`タイムラプス動画（${fps}fps WebM）を書き出しました`);
    } catch (err) {
      console.error('Timelapse WebM export failed:', err);
      onNotify('WebM 動画書き出しに失敗しました');
    } finally {
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
      }
      recordCanvas.width = 1;
      recordCanvas.height = 1;
      setExportKind(null);
    }
  }, [frames, exportKind, supportedWebmMime, fps, bookTitle, pageLabel, onNotify]);

  if (!isOpen) return null;

  const activeFrame = frames[currentIndex] ?? null;
  const totalDurationSec = frames.length > 0 ? frames.length / fps : 0;
  const currentTimeSec = frames.length > 0 ? currentIndex / fps : 0;
  const isExporting = exportKind !== null;
  const exportPct =
    exportProgress.total > 0
      ? Math.round((exportProgress.done / exportProgress.total) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 backdrop-blur-xs p-3 sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !isExporting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-zinc-200/80 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-zinc-900 truncate">
                タイムラプス（{pageLabel}）
              </h2>
              <p className="text-[11px] text-zinc-500 truncate">
                ページ別オプトイン記録 · 長辺最大 1080px JPEG · 上限{' '}
                {TIMELAPSE_MAX_FRAMES.toLocaleString()} フレーム
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={isRecordingEnabled}
              disabled={isExporting}
              onClick={() => onToggleRecording(!isRecordingEnabled)}
              className={`h-8 px-3 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors ${
                isRecordingEnabled
                  ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                  : 'bg-zinc-100 border-zinc-200 text-zinc-600 hover:bg-zinc-200/70'
              } disabled:opacity-50`}
            >
              <span>{isRecordingEnabled ? '記録 ON' : '記録 OFF'}</span>
              <span
                className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                  isRecordingEnabled
                    ? 'bg-red-600 justify-end'
                    : 'bg-zinc-300 justify-start'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              aria-label="閉じる"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Preview Canvas Area */}
          <div className="relative rounded-xl bg-zinc-950 border border-zinc-200/80 min-h-[220px] sm:min-h-[280px] flex items-center justify-center overflow-hidden">
            {isLoading && frames.length === 0 ? (
              <div className="text-xs text-zinc-400">フレームを読み込み中...</div>
            ) : frames.length === 0 ? (
              <div className="px-6 py-8 text-center space-y-3 max-w-sm">
                <Video className="w-8 h-8 text-zinc-500 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-100">
                    まだ記録フレームがありません
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    記録を ON にすると、1ストローク・編集ごとに軽量な静止画を自動保存します（既定はページ別 OFF）。
                  </p>
                </div>
                {!isRecordingEnabled && (
                  <button
                    type="button"
                    onClick={() => onToggleRecording(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-zinc-900 hover:bg-zinc-100 text-xs font-semibold transition-colors"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>このページの記録を開始</span>
                  </button>
                )}
              </div>
            ) : (
              <canvas
                ref={previewCanvasRef}
                className="max-w-full max-h-[42vh] w-auto h-auto object-contain block"
              />
            )}

            {/* Export Progress Overlay */}
            {isExporting && (
              <div className="absolute inset-0 bg-zinc-950/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 gap-3">
                <p className="text-xs font-semibold text-white">
                  {exportKind === 'webm'
                    ? `WebM 動画をエンコード中 (${fps} fps)...`
                    : '連番画像 ZIP を作成中...'}
                </p>
                <div className="w-full max-w-xs h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-100"
                    style={{width: `${exportPct}%`}}
                  />
                </div>
                <div className="text-[11px] text-zinc-300 tabular-nums">
                  {exportProgress.done} / {exportProgress.total} フレーム（
                  {exportPct}%）
                </div>
                <button
                  type="button"
                  onClick={() => {
                    exportCancelRef.current = true;
                  }}
                  className="mt-1 px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 transition-colors"
                >
                  キャンセル
                </button>
              </div>
            )}
          </div>

          {/* Playback & Scrubber Controls */}
          {frames.length > 0 && (
            <div className="space-y-3 rounded-xl bg-zinc-50 border border-zinc-200/70 p-3.5">
              {/* Timeline Scrubber */}
              <div className="space-y-1.5">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, frames.length - 1)}
                  value={currentIndex}
                  disabled={isExporting || frames.length <= 1}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setCurrentIndex(Number(e.target.value));
                  }}
                  className="w-full accent-zinc-900 cursor-pointer disabled:opacity-50"
                />
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-zinc-600 tabular-nums">
                  <span>
                    フレーム {currentIndex + 1} / {frames.length}
                  </span>
                  <span>
                    {formatDuration(currentTimeSec)} /{' '}
                    {formatDuration(totalDurationSec)} ·{' '}
                    {formatBytes(totalBytes)}
                    {activeFrame
                      ? ` · ${activeFrame.width}×${activeFrame.height}`
                      : ''}
                  </span>
                </div>
              </div>

              {/* Transport + FPS selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-200/70">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={isExporting || frames.length <= 1}
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentIndex(0);
                    }}
                    title="先頭フレームへ"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-600 hover:bg-zinc-200/70 disabled:opacity-40 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isExporting || currentIndex <= 0}
                    onClick={() => handleStepFrame(-1)}
                    title="1フレーム戻る"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-700 hover:bg-zinc-200/70 disabled:opacity-40 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isExporting || frames.length <= 1}
                    onClick={handleTogglePlay}
                    className="h-8 px-3.5 rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>一時停止</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>再生</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={
                      isExporting || currentIndex >= frames.length - 1
                    }
                    onClick={() => handleStepFrame(1)}
                    title="1フレーム進む"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-700 hover:bg-zinc-200/70 disabled:opacity-40 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* FPS selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-500">
                    FPS
                  </span>
                  <div className="inline-flex rounded-lg bg-zinc-200/70 p-0.5">
                    {FPS_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={isExporting}
                        onClick={() => setFps(opt)}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold tabular-nums transition-colors ${
                          fps === opt
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Export & Clear Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  frames.length === 0 || isExporting || !supportedWebmMime
                }
                onClick={handleExportWebm}
                className="h-9 px-3.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>WebM 動画書き出し</span>
              </button>

              <button
                type="button"
                disabled={frames.length === 0 || isExporting}
                onClick={handleExportZip}
                className="h-9 px-3.5 rounded-xl bg-zinc-100 text-zinc-800 hover:bg-zinc-200/80 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <FileArchive className="w-3.5 h-3.5" />
                <span>連番画像 (ZIP)</span>
              </button>
            </div>

            {frames.length > 0 && (
              <div className="flex items-center gap-1.5">
                {confirmClear ? (
                  <>
                    <span className="text-[11px] text-red-700 font-medium">
                      全 {frames.length} 枚を削除？
                    </span>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={handleClearFrames}
                      className="h-8 px-2.5 rounded-lg bg-red-600 text-white hover:bg-red-700 text-xs font-semibold transition-colors"
                    >
                      削除する
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => setConfirmClear(false)}
                      className="h-8 px-2.5 rounded-lg bg-zinc-100 text-zinc-700 hover:bg-zinc-200 text-xs font-medium transition-colors"
                    >
                      戻る
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => setConfirmClear(true)}
                    className="h-9 px-3 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40 flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>記録をクリア</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {!supportedWebmMime && frames.length > 0 && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-lg px-3 py-2">
              このブラウザは WebM 動画エンコード（MediaRecorder）に非対応です。連番画像 (ZIP) から書き出してください。
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
