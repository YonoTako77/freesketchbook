# ShiroBook

製作者自身の個人利用を目的として開発した、複数ページ対応・オフライン完結のデジタルスケッチブック（PWA）です。

---

## ご利用にあたって（権利表記・禁止事項）

**All Rights Reserved（無断利用・再配布禁止）**

本リポジトリは**製作者本人の個人利用（および GitHub Pages での個人運用）のみ**を目的として管理されており、オープンソースライセンスは付与していません。

本リポジトリに含まれるソースコード、アセット、アイコン、設定ファイルその他一切のコンテンツに関する著作権および関連する権利は、すべて製作者（本リポジトリオーナー）に帰属します。

製作者の事前の書面または明示的な許可なく、第三者が以下の行為を行うことを固く禁止します。

- ソースコード・ビルド成果物・アイコン等の全部または一部を複製・転載すること
- 第三者へ配布・再配布・販売・譲渡・貸与すること
- 本リポジトリのコードや成果物を改変し、自身のWebサイト・GitHub Pages・アプリ・サービス等で公開または再公開すること
- 商用・非商用を問わず、外部プロジェクトやサービスへ組み込んで利用すること

> **Notice (English — All Rights Reserved):**  
> This repository is created strictly for the author's personal use. No open-source license is granted. Any unauthorized copying, modification, redistribution, republication, mirroring, or commercial/non-commercial use by third parties is strictly prohibited without prior explicit permission from the author.

### 外部からのコントリビューションについて

個人利用専用のため、第三者からの Pull Request や改変提案は原則として受け付けていません。また、GitHub Actions ワークフローは外部フォークからの自動実行・デプロイを受け付けない構成になっています。

---

## 主な特徴

- **複数冊・複数ページ & 最大50レイヤー**: 用紙サイズ・DPIプリセット指定、後から一括リサイズ、ページ一覧での追加・複製・並び替え、PDF印刷および `.shirobook` 冊子ファイル入出力に対応
- **多彩な画材 & カスタムブラシスタジオ**: 鉛筆・インクペン・水彩・油彩・エアブラシ・グラデーション・定規・塗りつぶしに加え、`.abr` / `.brush` / `.brushset` / `.shirobrush` 読み込みとフォルダ整理に対応
- **選択範囲・非破壊トリミング・共有クリップボード**: 自由変形、挿入画像の非破壊トリミング、ブック／ページ／別タブや同一ドメイン上の ShiroBoard とのクリップボード連携に対応
- **OSフォルダ直結 & オフライン完結**: PCのOSローカルフォルダ直結保存および端末内OPFS/IndexedDB自動保存に対応し、データはすべて端末内で完結します（旧 `.shiroboard` からの設定・ブラシ移行インポートにも対応）

---

## オーナー向け開発・公開メモ

```bash
# ローカル開発サーバー起動
npm run dev

# 型チェック
npm run lint

# 本番ビルド（サブパス指定時は VITE_BASE_PATH を設定）
npm run build
```

GitHub Pages での公開手順および外部改変を防ぐためのリポジトリ保護設定については、[docs/github-pages-security.md](./docs/github-pages-security.md) を参照してください。
