import React from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker for offline-first PWA support with focus/visibility update checks
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      let lastCheckAt = Date.now();
      const checkForUpdate = () => {
        if (!navigator.onLine) return;
        const now = Date.now();
        if (now - lastCheckAt < 60_000) return;
        lastCheckAt = now;
        void registration.update().catch(() => {
          // Ignore transient offline/network update check errors
        });
      };
      window.addEventListener('focus', checkForUpdate);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });
      window.setInterval(checkForUpdate, 30 * 60_000);
    },
    onRegisterError() {
      // Ignore registration errors in restricted preview frames
    },
  });
}

if (typeof document !== 'undefined') {
  document.title = 'ShiroBook — スケッチブック';
}

createRoot(document.getElementById('root')!).render(<App />);
