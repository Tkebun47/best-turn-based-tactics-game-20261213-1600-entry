// Mouse + keyboard input. Translates raw browser events into game intents
// (tile clicked, button clicked, hover moved, named key action) and hands
// them to main.js, which owns every rule. Button rectangles come from
// config.js via the getActiveButtons callback so hit-testing always
// matches what render.js painted.

import { VIEW_H, VIEW_W } from './config.js';
import { tileFromPx } from './terrain.js';

function toGameCoords(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return {
    px: ((event.clientX - rect.left) / rect.width) * VIEW_W,
    py: ((event.clientY - rect.top) / rect.height) * VIEW_H,
  };
}

function buttonAt(buttons, px, py) {
  for (const { name, rect } of buttons) {
    if (px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h) return name;
  }
  return null;
}

const KEY_ACTIONS = {
  Tab: 'nextUnit',
  Enter: 'confirm',
  Escape: 'cancel',
  ' ': 'endTurn',
  m: 'mute',
  M: 'mute',
  p: 'pause',
  P: 'pause',
  u: 'undo',
  U: 'undo',
  ArrowLeft: 'cursorLeft',
  ArrowRight: 'cursorRight',
  ArrowUp: 'cursorUp',
  ArrowDown: 'cursorDown',
  a: 'cursorLeft',
  d: 'cursorRight',
  w: 'cursorUp',
  s: 'cursorDown',
};

export function attachInput(canvas, handlers) {
  canvas.addEventListener('mousemove', (event) => {
    const { px, py } = toGameCoords(canvas, event);
    handlers.onHover(px, py, tileFromPx(px, py), buttonAt(handlers.getActiveButtons(), px, py));
  });

  canvas.addEventListener('mouseleave', () => handlers.onHover(-1, -1, null, null));

  canvas.addEventListener('click', (event) => {
    const { px, py } = toGameCoords(canvas, event);
    const button = buttonAt(handlers.getActiveButtons(), px, py);
    if (button) {
      handlers.onButton(button);
      return;
    }
    const tile = tileFromPx(px, py);
    if (tile) handlers.onTileClick(tile.x, tile.y);
    else handlers.onOutsideClick();
  });

  // Touch taps behave as clicks at the same spot.
  canvas.addEventListener('touchstart', (event) => {
    const touch = event.changedTouches[0];
    if (!touch) return;
    event.preventDefault();
    const { px, py } = toGameCoords(canvas, touch);
    handlers.onHover(px, py, tileFromPx(px, py), buttonAt(handlers.getActiveButtons(), px, py));
    const button = buttonAt(handlers.getActiveButtons(), px, py);
    if (button) handlers.onButton(button);
    else {
      const tile = tileFromPx(px, py);
      if (tile) handlers.onTileClick(tile.x, tile.y);
    }
  }, { passive: false });

  window.addEventListener('keydown', (event) => {
    const action = KEY_ACTIONS[event.key];
    if (!action) return;
    // Tab/Space/arrows would scroll or move focus; the game owns them.
    if (['Tab', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
    }
    if (event.repeat && action !== 'cursorLeft' && action !== 'cursorRight'
      && action !== 'cursorUp' && action !== 'cursorDown') return;
    handlers.onKey(action);
  });
}
