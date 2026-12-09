/// <reference types="vite/client" />
import './styles.css';
import { Game } from './engine/Game';
import { SaveSystem } from './systems/SaveSystem';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root');

if (!canvas || !hudRoot) {
  throw new Error('Missing #game-canvas or #hud-root element');
}

// Prevent mobile double-tap zoom, pinch-zoom gestures, and accidental canvas touch scrolling
const preventZoom = (e: Event): void => {
  e.preventDefault();
};
document.addEventListener('gesturestart', preventZoom, { passive: false });
document.addEventListener('gesturechange', preventZoom, { passive: false });
document.addEventListener('gestureend', preventZoom, { passive: false });
document.addEventListener('dblclick', preventZoom, { passive: false });
canvas.addEventListener('touchstart', preventZoom, { passive: false });

const game = new Game(canvas, hudRoot);
game.startLoop();

if (import.meta.hot) {
  import.meta.hot.on('vite:beforeFullReload', () => {
    game.saveProgress(true);
  });
  import.meta.hot.dispose(() => {
    game.saveProgress(true);
    game.destroy();
  });
}

// Auto-updating PWA Service Worker registration
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloading) return;
    reloading = true;
    game.saveProgress(true);
    if (game.isInGame()) {
      SaveSystem.setSessionActive(true);
    }
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        void reg.update();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void reg.update();
          }
        });
        window.setInterval(() => {
          void reg.update();
        }, 5 * 60 * 1000);
      })
      .catch(() => {
        // Ignore registration issues on non-HTTPS previews
      });
  });
}
