import './ui/styles.css';
import { Game } from './core/Game.js';

/**
 * Entry point. Boots the game, drives the loading screen, and surfaces a
 * readable failure message instead of a blank canvas if WebGL is unavailable
 * or something throws during startup.
 */

const container = document.getElementById('app');
const loading = document.getElementById('loading');
const loadingFill = document.getElementById('loading-fill');
const loadingStatus = document.getElementById('loading-status');

function reportProgress(fraction, message) {
  if (loadingFill) loadingFill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  if (loadingStatus && message && loadingStatus.textContent !== message) {
    loadingStatus.textContent = message;
  }
}

function fail(message, detail) {
  console.error('[Brave New World]', message, detail || '');
  if (!loading) return;
  loading.classList.remove('loading--hidden');
  const status = loadingStatus;
  if (status) {
    status.style.color = '#e2766b';
    status.textContent = message;
  }
}

function hasWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    return !!canvas.getContext('webgl2');
  } catch {
    return false;
  }
}

async function boot() {
  if (!hasWebGL2()) {
    fail('WebGL2 is not available in this browser. Try a recent desktop Chrome, Edge or Firefox.');
    return;
  }

  let game;
  try {
    game = new Game(container);
    // Systems for later milestones attach themselves during content build.
    const { attachContent } = await import('./world/Content.js');
    game.buildContent = (report, yieldFrame) => attachContent(game, report, yieldFrame);

    await game.load(reportProgress);
  } catch (err) {
    fail('Failed to start. See the browser console for details.', err);
    return;
  }

  // Expose for debugging from the console; harmless in production.
  window.__bnw = game;

  loading.classList.add('loading--hidden');
  setTimeout(() => {
    loading.style.display = 'none';
  }, 800);

  game.start();

  window.addEventListener('error', (e) => {
    console.error('[Brave New World] uncaught error:', e.error || e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[Brave New World] unhandled rejection:', e.reason);
  });
}

boot();
