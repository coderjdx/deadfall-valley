/// <reference types="vite/client" />
import './styles.css';
import { Game } from './engine/Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root');

if (!canvas || !hudRoot) {
  throw new Error('Missing #game-canvas or #hud-root element');
}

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
