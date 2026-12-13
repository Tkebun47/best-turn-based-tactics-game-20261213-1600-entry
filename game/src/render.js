// All painting for EMBERFALL TACTICS: the blue-dusk snowfield board with
// procedural terrain (pine forest, frozen river, lantern-lit houses, high
// rock, watchtower), big role-silhouette units, highlights, the side panel
// with turn order + unit stats + damage forecast, and the title / pause /
// victory overlays. Reads game state, never mutates it.

import {
  BOARD_X, BOARD_Y, BUTTONS, COLS, COLORS, PANEL_W, PANEL_X, ROWS,
  TILE_H, TILE_W, VIEW_H, VIEW_W,
} from './config.js';
import { terrainAt, terrainBonusText, terrainCodeAt, tileCenterPx } from './terrain.js';
import { isReady, livingUnits, turnOrder, unitById } from './units.js';

const TITLE_FONT = 'Georgia, "Times New Roman", serif';
const UI_FONT = 'Arial, Helvetica, sans-serif';

// Small deterministic hash so tile speckles/trees never flicker between frames.
function hash2(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function label(ctx, text, x, y, { size = 15, color = COLORS.parchment, bold = false, align = 'left', font = UI_FONT } = {}) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function labelShadow(ctx, text, x, y, options = {}) {
  const { size = 15, align = 'left', font = UI_FONT, bold = false } = options;
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(4,8,18,0.85)';
  ctx.fillText(text, x + 2, y + 2);
  label(ctx, text, x, y, options);
}

// ---------------------------------------------------------------- backdrop

function drawBackdrop(ctx, state) {
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  sky.addColorStop(0, '#16264d');
  sky.addColorStop(0.45, '#1d3464');
  sky.addColorStop(0.75, '#2a4478');
  sky.addColorStop(1, '#101c38');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // Pale dusk moon and a scatter of early stars in the margins.
  const moonGlow = ctx.createRadialGradient(1218, 34, 4, 1218, 34, 70);
  moonGlow.addColorStop(0, 'rgba(240,246,255,0.85)');
  moonGlow.addColorStop(0.25, 'rgba(200,220,255,0.28)');
  moonGlow.addColorStop(1, 'rgba(200,220,255,0)');
  ctx.fillStyle = moonGlow;
  ctx.fillRect(1140, 0, 140, 110);
  ctx.fillStyle = '#eef3ff';
  ctx.beginPath();
  ctx.arc(1218, 34, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(22,38,77,0.9)';
  ctx.beginPath();
  ctx.arc(1227, 29, 13, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 46; i++) {
    const sx = hash2(i, 3, 7) * VIEW_W;
    const sy = hash2(i, 9, 11) * 58;
    ctx.fillStyle = `rgba(230,240,255,${0.25 + hash2(i, 5, 13) * 0.6})`;
    ctx.fillRect(sx, sy, 2, 2);
  }

  // Warm lantern glow pooling under the board's village edge.
  const hearth = ctx.createRadialGradient(430, 380, 60, 430, 380, 560);
  hearth.addColorStop(0, 'rgba(255,166,66,0.14)');
  hearth.addColorStop(1, 'rgba(255,166,66,0)');
  ctx.fillStyle = hearth;
  ctx.fillRect(0, 40, 900, 640);

  void state;
}

// ------------------------------------------------------------------- tiles

function tileBaseColor(code, x, y) {
  const checker = (x + y) % 2 === 0;
  switch (code) {
    case 'R': return checker ? '#7fb6d9' : '#74aacf';
    case 'B': return checker ? '#8a6844' : '#7d5f3d';
    case 'F': return checker ? '#a8c4de' : '#9db9d6';
    case '^': return checker ? '#93a7c4' : '#869abc';
    case 'H': return checker ? '#b9cfe6' : '#aec6e0';
    case 'T': return checker ? '#a9c0da' : '#9eb6d2';
    default: return checker ? '#c3d6ec' : '#b7cbe6';
  }
}

function drawTileBase(ctx, x, y) {
  const px = BOARD_X + x * TILE_W;
  const py = BOARD_Y + y * TILE_H;
  const code = terrainCodeAt(x, y);
  const grad = ctx.createLinearGradient(px, py, px, py + TILE_H);
  grad.addColorStop(0, tileBaseColor(code, x, y));
  grad.addColorStop(1, shade(tileBaseColor(code, x, y), -18));
  ctx.fillStyle = grad;
  ctx.fillRect(px, py, TILE_W, TILE_H);

  // Snow sparkle + drift shading, seeded per tile.
  for (let i = 0; i < 7; i++) {
    const sx = px + 6 + hash2(x, y, i) * (TILE_W - 12);
    const sy = py + 5 + hash2(y, x, i + 20) * (TILE_H - 10);
    ctx.fillStyle = code === 'R' ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.55)';
    ctx.fillRect(sx, sy, 2.4, 2.4);
  }
  ctx.fillStyle = 'rgba(70,100,150,0.16)';
  ctx.beginPath();
  ctx.ellipse(px + TILE_W * (0.25 + hash2(x, y, 31) * 0.5), py + TILE_H - 9, 26, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  if (code === 'R') drawFrozenRiver(ctx, px, py, x, y);
  if (code === 'B') drawBridge(ctx, px, py);
  if (code === '^') drawHighRock(ctx, px, py, x, y);

  ctx.strokeStyle = 'rgba(38,58,96,0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px + 0.75, py + 0.75, TILE_W - 1.5, TILE_H - 1.5);
}

// Darken/lighten a #rrggbb colour by `amount` per channel.
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp((n >> 16) + amount);
  const g = clamp(((n >> 8) & 0xff) + amount);
  const b = clamp((n & 0xff) + amount);
  return `rgb(${r},${g},${b})`;
}

function drawFrozenRiver(ctx, px, py, x, y) {
  const grad = ctx.createLinearGradient(px, py, px + TILE_W, py + TILE_H);
  grad.addColorStop(0, 'rgba(190,228,250,0.75)');
  grad.addColorStop(0.5, 'rgba(120,180,225,0.55)');
  grad.addColorStop(1, 'rgba(170,215,245,0.7)');
  ctx.fillStyle = grad;
  ctx.fillRect(px + 3, py + 3, TILE_W - 6, TILE_H - 6);
  // Ice cracks.
  ctx.strokeStyle = 'rgba(240,250,255,0.8)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) {
    let cx = px + 12 + hash2(x, y, 40 + i) * 55;
    let cy = py + 10 + hash2(y, x, 50 + i) * 45;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 3; s++) {
      cx += (hash2(x + s, y, 60 + i) - 0.35) * 26;
      cy += (hash2(y + s, x, 70 + i) - 0.5) * 20;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  label(ctx, '❄', px + TILE_W - 13, py + 13, { size: 13, color: 'rgba(235,248,255,0.9)', align: 'center' });
}

function drawBridge(ctx, px, py) {
  // Planks across the river with rope rails top and bottom.
  for (let i = 0; i < 5; i++) {
    const plankX = px + 4 + i * 16;
    ctx.fillStyle = i % 2 ? '#966f47' : '#a67a4f';
    ctx.fillRect(plankX, py + 8, 13, TILE_H - 16);
    ctx.fillStyle = 'rgba(60,38,18,0.5)';
    ctx.fillRect(plankX, py + 8, 13, 3);
    ctx.fillRect(plankX, py + TILE_H - 11, 13, 3);
  }
  ctx.strokeStyle = '#5d4126';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px + 2, py + 10);
  ctx.quadraticCurveTo(px + TILE_W / 2, py + 18, px + TILE_W - 2, py + 10);
  ctx.moveTo(px + 2, py + TILE_H - 10);
  ctx.quadraticCurveTo(px + TILE_W / 2, py + TILE_H - 18, px + TILE_W - 2, py + TILE_H - 10);
  ctx.stroke();
  ctx.fillStyle = '#4c341e';
  for (const postX of [px + 6, px + TILE_W - 10]) {
    ctx.fillRect(postX, py + 4, 5, 14);
    ctx.fillRect(postX, py + TILE_H - 18, 5, 14);
  }
}

function drawHighRock(ctx, px, py, x, y) {
  const cx = px + TILE_W / 2;
  const baseY = py + TILE_H - 8;
  const peakY = py + 14 + hash2(x, y, 3) * 6;
  const rock = ctx.createLinearGradient(cx - 30, peakY, cx + 30, baseY);
  rock.addColorStop(0, '#8fa3c2');
  rock.addColorStop(0.55, '#66799c');
  rock.addColorStop(1, '#4c5e80');
  ctx.fillStyle = rock;
  ctx.beginPath();
  ctx.moveTo(cx - 32, baseY);
  ctx.lineTo(cx - 12, peakY + 16);
  ctx.lineTo(cx - 2, peakY);
  ctx.lineTo(cx + 14, peakY + 20);
  ctx.lineTo(cx + 32, baseY);
  ctx.closePath();
  ctx.fill();
  // Snow cap + facet lines.
  ctx.fillStyle = '#eef4fc';
  ctx.beginPath();
  ctx.moveTo(cx - 11, peakY + 13);
  ctx.lineTo(cx - 2, peakY);
  ctx.lineTo(cx + 8, peakY + 12);
  ctx.lineTo(cx + 1, peakY + 8);
  ctx.lineTo(cx - 5, peakY + 14);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,45,75,0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 2, peakY + 4);
  ctx.lineTo(cx - 6, baseY - 6);
  ctx.moveTo(cx + 12, peakY + 22);
  ctx.lineTo(cx + 18, baseY - 4);
  ctx.stroke();
  ctx.fillStyle = 'rgba(28,42,70,0.85)';
  roundRect(ctx, cx - 34, py + TILE_H - 19, 68, 16, 5);
  ctx.fill();
  label(ctx, '▲ RNG+1', cx, py + TILE_H - 10.5, { size: 11.5, color: '#dbe7fa', bold: true, align: 'center' });
}

// ------------------------------------------------------------- tall props

function drawPineTree(ctx, cx, baseY, scale, seed) {
  const trunkH = 10 * scale;
  ctx.fillStyle = '#4a3421';
  ctx.fillRect(cx - 2.5 * scale, baseY - trunkH, 5 * scale, trunkH);
  const layers = [
    { w: 30, y: 0, color: '#1e4d3a' },
    { w: 24, y: 15, color: '#256048' },
    { w: 17, y: 29, color: '#2e7355' },
  ];
  for (const layer of layers) {
    const w = layer.w * scale;
    const topY = baseY - trunkH - (layer.y + 20) * scale;
    const botY = baseY - trunkH - layer.y * scale + 4 * scale;
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, botY);
    ctx.quadraticCurveTo(cx - w / 4, topY + 8 * scale, cx, topY);
    ctx.quadraticCurveTo(cx + w / 4, topY + 8 * scale, cx + w / 2, botY);
    ctx.quadraticCurveTo(cx, botY - 6 * scale, cx - w / 2, botY);
    ctx.fill();
    // Snow resting on the layer's shoulders.
    ctx.fillStyle = 'rgba(238,245,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(cx - w * 0.22, botY - 3 * scale, w * 0.2, 2.6 * scale, -0.25, 0, Math.PI * 2);
    ctx.ellipse(cx + w * 0.24, botY - 3 * scale, w * 0.18, 2.4 * scale, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  void seed;
}

function drawForestTile(ctx, px, py, x, y, time) {
  const sway = Math.sin(time * 0.9 + x * 1.7 + y) * 1.2;
  drawPineTree(ctx, px + 24, py + TILE_H - 8, 0.92, x);
  drawPineTree(ctx, px + 58 + sway, py + TILE_H - 6, 1.12, y);
  drawPineTree(ctx, px + 42, py + TILE_H - 20, 0.72, x + y);
  ctx.fillStyle = 'rgba(16,44,32,0.82)';
  roundRect(ctx, px + TILE_W / 2 - 34, py + TILE_H - 19, 68, 16, 5);
  ctx.fill();
  label(ctx, '🌲 DEF+2', px + TILE_W / 2, py + TILE_H - 10.5, { size: 11.5, color: '#c8f2dc', bold: true, align: 'center' });
}

function drawHouseTile(ctx, px, py, x, y, time) {
  const cx = px + TILE_W / 2;
  const wallY = py + 30;
  const wallH = 34;
  const wallW = 58;
  // Lantern glow spilling from the windows.
  const flicker = 0.75 + Math.sin(time * 7 + x * 3 + y * 5) * 0.08;
  const glow = ctx.createRadialGradient(cx, wallY + 18, 4, cx, wallY + 18, 62);
  glow.addColorStop(0, `rgba(255,190,90,${0.5 * flicker})`);
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - 26, py - 14, TILE_W + 52, TILE_H + 40);

  ctx.fillStyle = '#6e5138';
  ctx.fillRect(cx - wallW / 2, wallY, wallW, wallH);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let i = 1; i < 4; i++) ctx.fillRect(cx - wallW / 2, wallY + i * 9, wallW, 2);
  // Snowy pitched roof.
  ctx.fillStyle = '#7a3b2e';
  ctx.beginPath();
  ctx.moveTo(cx - wallW / 2 - 8, wallY + 2);
  ctx.lineTo(cx, py + 4);
  ctx.lineTo(cx + wallW / 2 + 8, wallY + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f2f6fd';
  ctx.beginPath();
  ctx.moveTo(cx - wallW / 2 - 8, wallY + 2);
  ctx.lineTo(cx, py + 4);
  ctx.lineTo(cx + wallW / 2 + 8, wallY + 2);
  ctx.lineTo(cx + wallW / 2 - 2, wallY + 2);
  ctx.lineTo(cx, py + 13);
  ctx.lineTo(cx - wallW / 2 + 2, wallY + 2);
  ctx.closePath();
  ctx.fill();
  // Chimney with drifting smoke.
  ctx.fillStyle = '#5a4a42';
  ctx.fillRect(cx + 16, py + 8, 9, 16);
  ctx.fillStyle = 'rgba(235,242,252,0.55)';
  for (let i = 0; i < 3; i++) {
    const smokeT = (time * 0.35 + i / 3 + hash2(x, y, i)) % 1;
    ctx.beginPath();
    ctx.arc(cx + 20 + smokeT * 10, py + 6 - smokeT * 22, 3 + smokeT * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Lit windows + door.
  for (const winX of [cx - 20, cx + 11]) {
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(winX, wallY + 10, 11, 13);
    ctx.strokeStyle = '#4c341e';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(winX, wallY + 10, 11, 13);
    ctx.beginPath();
    ctx.moveTo(winX + 5.5, wallY + 10);
    ctx.lineTo(winX + 5.5, wallY + 23);
    ctx.stroke();
  }
  ctx.fillStyle = '#46301d';
  ctx.fillRect(cx - 6, wallY + 16, 12, wallH - 16);
  ctx.fillStyle = '#f2b64f';
  ctx.beginPath();
  ctx.arc(cx + 3, wallY + 26, 1.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawTowerTile(ctx, px, py, time) {
  const cx = px + TILE_W / 2;
  const baseY = py + TILE_H - 4;
  const topY = py + 20;
  const glow = ctx.createRadialGradient(cx, topY + 16, 3, cx, topY + 16, 66);
  glow.addColorStop(0, 'rgba(255,196,96,0.55)');
  glow.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - 30, topY - 30, TILE_W + 60, 130);
  // Stone shaft.
  const shaft = ctx.createLinearGradient(cx - 20, 0, cx + 20, 0);
  shaft.addColorStop(0, '#5d6f8f');
  shaft.addColorStop(0.5, '#7d90b2');
  shaft.addColorStop(1, '#4c5e80');
  ctx.fillStyle = shaft;
  ctx.beginPath();
  ctx.moveTo(cx - 21, baseY);
  ctx.lineTo(cx - 15, topY + 26);
  ctx.lineTo(cx + 15, topY + 26);
  ctx.lineTo(cx + 21, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(28,42,70,0.5)';
  ctx.lineWidth = 1.4;
  for (let i = 1; i < 5; i++) {
    const ly = topY + 26 + i * 15;
    ctx.beginPath();
    ctx.moveTo(cx - 20 + i * 1.2, ly);
    ctx.lineTo(cx + 20 - i * 1.2, ly);
    ctx.stroke();
  }
  // Beacon room + conical snowy roof.
  ctx.fillStyle = '#ffd98a';
  ctx.fillRect(cx - 13, topY + 8, 26, 18);
  ctx.strokeStyle = '#4c341e';
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - 13, topY + 8, 26, 18);
  ctx.beginPath();
  ctx.moveTo(cx, topY + 8);
  ctx.lineTo(cx, topY + 26);
  ctx.stroke();
  ctx.fillStyle = '#33507e';
  ctx.beginPath();
  ctx.moveTo(cx - 22, topY + 10);
  ctx.lineTo(cx, topY - 18);
  ctx.lineTo(cx + 22, topY + 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f2f6fd';
  ctx.beginPath();
  ctx.moveTo(cx - 22, topY + 10);
  ctx.lineTo(cx, topY - 18);
  ctx.lineTo(cx + 22, topY + 10);
  ctx.lineTo(cx + 13, topY + 10);
  ctx.lineTo(cx, topY - 8);
  ctx.lineTo(cx - 13, topY + 10);
  ctx.closePath();
  ctx.fill();
  // Pennant.
  const wave = Math.sin(time * 4) * 3;
  ctx.strokeStyle = '#2c3c5e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, topY - 18);
  ctx.lineTo(cx, topY - 27);
  ctx.stroke();
  ctx.fillStyle = '#e8842c';
  ctx.beginPath();
  ctx.moveTo(cx, topY - 27);
  ctx.lineTo(cx + 17, topY - 23.5 + wave);
  ctx.lineTo(cx, topY - 19.5);
  ctx.closePath();
  ctx.fill();
}

function drawTallProp(ctx, x, y, time) {
  const px = BOARD_X + x * TILE_W;
  const py = BOARD_Y + y * TILE_H;
  const code = terrainCodeAt(x, y);
  if (code === 'F') drawForestTile(ctx, px, py, x, y, time);
  else if (code === 'H') drawHouseTile(ctx, px, py, x, y, time);
  else if (code === 'T') drawTowerTile(ctx, px, py, time);
}

// ---------------------------------------------------------------- highlights

function drawHighlights(ctx, state) {
  const pulse = 0.5 + Math.sin(state.time * 5) * 0.18;
  const paintTiles = (tiles, fill, edge) => {
    for (const tile of tiles) {
      const px = BOARD_X + tile.x * TILE_W;
      const py = BOARD_Y + tile.y * TILE_H;
      ctx.fillStyle = fill;
      roundRect(ctx, px + 3, py + 3, TILE_W - 6, TILE_H - 6, 9);
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  };
  if (state.moveTiles) {
    paintTiles([...state.moveTiles.values()], COLORS.moveBlue, COLORS.moveBlueEdge);
    // Bright diamond in each reachable tile so the move zone reads at a glance.
    ctx.fillStyle = 'rgba(220,238,255,0.95)';
    for (const tile of state.moveTiles.values()) {
      const { px, py } = tileCenterPx(tile.x, tile.y);
      ctx.beginPath();
      ctx.moveTo(px, py - 7);
      ctx.lineTo(px + 6, py);
      ctx.lineTo(px, py + 7);
      ctx.lineTo(px - 6, py);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (state.attackTiles?.length) {
    paintTiles(state.attackTiles, `rgba(255,72,64,${0.34 + pulse * 0.22})`, COLORS.attackRedEdge);
  }
  if (state.healTiles?.length) paintTiles(state.healTiles, COLORS.healGreen, COLORS.healGreenEdge);

  // Hovered destination: bright frame + dotted path the unit will walk.
  if (state.hoverPath?.length) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.4;
    ctx.setLineDash([2, 9]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    const selected = unitById(state.units, state.selectedId);
    if (selected) ctx.moveTo(selected.px, selected.py);
    for (const step of state.hoverPath) {
      const { px, py } = tileCenterPx(step.x, step.y);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (state.hoverTile) {
    const px = BOARD_X + state.hoverTile.x * TILE_W;
    const py = BOARD_Y + state.hoverTile.y * TILE_H;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 3;
    roundRect(ctx, px + 2, py + 2, TILE_W - 4, TILE_H - 4, 10);
    ctx.stroke();
  }
  // Keyboard cursor: corner brackets.
  if (state.cursor && state.phase === 'player' && !state.forecast) {
    const px = BOARD_X + state.cursor.x * TILE_W;
    const py = BOARD_Y + state.cursor.y * TILE_H;
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 3.4;
    const arm = 15;
    for (const [cx, cy, sx, sy] of [
      [px + 3, py + 3, 1, 1], [px + TILE_W - 3, py + 3, -1, 1],
      [px + 3, py + TILE_H - 3, 1, -1], [px + TILE_W - 3, py + TILE_H - 3, -1, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * arm, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * arm);
      ctx.stroke();
    }
  }
}

// -------------------------------------------------------------------- units
// Big silhouettes, one painter per role: warm lantern-keepers vs blue
// frost-shadows. Each unit is ~62px tall inside its 84x72 tile.

function drawUnitBase(ctx, unit, state) {
  const isSelected = state.selectedId === unit.id;
  const isActiveEnemy = state.activeEnemyId === unit.id;
  const spent = unit.team === 'player' && unit.hasActed;
  // Soft shadow + team ring.
  ctx.fillStyle = 'rgba(16,28,54,0.4)';
  ctx.beginPath();
  ctx.ellipse(unit.px, unit.py + 27, 27, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = spent ? 'rgba(150,160,180,0.8)' : unit.team === 'player' ? COLORS.playerRing : COLORS.enemyRing;
  ctx.lineWidth = isSelected || isActiveEnemy ? 4.4 : 3;
  ctx.beginPath();
  ctx.ellipse(unit.px, unit.py + 27, 27, 9.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (isSelected || isActiveEnemy) {
    const pulse = 1 + Math.sin(state.time * 6) * 0.07;
    ctx.strokeStyle = isSelected ? 'rgba(255,220,140,0.9)' : 'rgba(160,230,255,0.9)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(unit.px, unit.py + 27, 33 * pulse, 12 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Bouncing marker arrow over the head.
    const bobY = unit.py - 52 + Math.sin(state.time * 6) * 3.5;
    ctx.fillStyle = isSelected ? '#ffd166' : '#8fe3ff';
    ctx.beginPath();
    ctx.moveTo(unit.px - 9, bobY);
    ctx.lineTo(unit.px + 9, bobY);
    ctx.lineTo(unit.px, bobY + 12);
    ctx.closePath();
    ctx.fill();
  }
  if (unit.team === 'player') {
    // Lantern light pooling around every keeper.
    const glow = ctx.createRadialGradient(unit.px, unit.py + 6, 4, unit.px, unit.py + 6, 58);
    glow.addColorStop(0, spent ? 'rgba(255,180,90,0.10)' : 'rgba(255,180,90,0.26)');
    glow.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(unit.px - 60, unit.py - 52, 120, 120);
  }
}

function cloakBody(ctx, cx, baseY, topY, halfW, colorTop, colorBottom) {
  const grad = ctx.createLinearGradient(cx, topY, cx, baseY);
  grad.addColorStop(0, colorTop);
  grad.addColorStop(1, colorBottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, baseY);
  ctx.quadraticCurveTo(cx - halfW - 3, (topY + baseY) / 2, cx - halfW * 0.55, topY);
  ctx.quadraticCurveTo(cx, topY - 7, cx + halfW * 0.55, topY);
  ctx.quadraticCurveTo(cx + halfW + 3, (topY + baseY) / 2, cx + halfW, baseY);
  ctx.quadraticCurveTo(cx, baseY + 5, cx - halfW, baseY);
  ctx.fill();
}

function headWithHood(ctx, cx, cy, hoodColor, skin = '#f0c8a0') {
  ctx.fillStyle = hoodColor;
  ctx.beginPath();
  ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 8.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2c2118';
  ctx.beginPath();
  ctx.arc(cx - 3.2, cy + 1.4, 1.5, 0, Math.PI * 2);
  ctx.arc(cx + 3.2, cy + 1.4, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,50,30,0.8)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy + 5.4, 3.2, 0.25, Math.PI - 0.25);
  ctx.stroke();
}

function lanternInHand(ctx, x, y, time) {
  const flicker = 0.8 + Math.sin(time * 9 + x) * 0.14;
  const glow = ctx.createRadialGradient(x, y, 1, x, y, 30);
  glow.addColorStop(0, `rgba(255,214,130,${0.85 * flicker})`);
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 30, y - 30, 60, 60);
  ctx.strokeStyle = '#3a2a18';
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 5, y - 7, 10, 14);
  ctx.fillStyle = '#ffcf7d';
  ctx.fillRect(x - 3.6, y - 5, 7.2, 10);
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath();
  ctx.arc(x, y, 2.6 * flicker, 0, Math.PI * 2);
  ctx.fill();
}

const UNIT_PAINTERS = {
  knight(ctx, unit, cx, baseY, time) {
    cloakBody(ctx, cx, baseY, baseY - 38, 19, '#8a4a26', '#5d2f16');
    // Steel breastplate + gold trim.
    ctx.fillStyle = '#aebdd2';
    roundRect(ctx, cx - 11, baseY - 38, 22, 24, 6);
    ctx.fill();
    ctx.strokeStyle = '#d9a441';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = '#f2b64f';
    ctx.beginPath();
    ctx.arc(cx, baseY - 27, 4, 0, Math.PI * 2);
    ctx.fill();
    // Helmet with plume.
    ctx.fillStyle = '#c3d0e4';
    ctx.beginPath();
    ctx.arc(cx, baseY - 46, 12, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(cx - 12, baseY - 47, 24, 5);
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath();
    ctx.arc(cx, baseY - 41, 8.4, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#2c2118';
    ctx.beginPath();
    ctx.arc(cx - 3.2, baseY - 42, 1.5, 0, Math.PI * 2);
    ctx.arc(cx + 3.2, baseY - 42, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8842c';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, baseY - 58);
    ctx.quadraticCurveTo(cx + 4, baseY - 68, cx + 13, baseY - 64 + Math.sin(time * 3) * 1.6);
    ctx.stroke();
    // Shield (left) with ember sigil.
    ctx.fillStyle = '#7a3b2e';
    ctx.beginPath();
    ctx.moveTo(cx - 26, baseY - 36);
    ctx.lineTo(cx - 12, baseY - 36);
    ctx.lineTo(cx - 12, baseY - 16);
    ctx.quadraticCurveTo(cx - 19, baseY - 6, cx - 26, baseY - 16);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f2b64f';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(cx - 19, baseY - 31);
    ctx.quadraticCurveTo(cx - 14.5, baseY - 24, cx - 19, baseY - 18);
    ctx.quadraticCurveTo(cx - 23.5, baseY - 24, cx - 19, baseY - 31);
    ctx.fill();
    // Raised sword (right).
    ctx.strokeStyle = '#e8eef8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + 15, baseY - 30);
    ctx.lineTo(cx + 29, baseY - 54);
    ctx.stroke();
    ctx.strokeStyle = '#8a5a24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 11, baseY - 34);
    ctx.lineTo(cx + 19, baseY - 26);
    ctx.stroke();
  },
  archer(ctx, unit, cx, baseY, time) {
    cloakBody(ctx, cx, baseY, baseY - 36, 16, '#2e6b46', '#1a4530');
    ctx.strokeStyle = '#d9a441';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 12, baseY - 20);
    ctx.lineTo(cx + 12, baseY - 20);
    ctx.stroke();
    headWithHood(ctx, cx, baseY - 44, '#256048');
    // Quiver peeking over the shoulder.
    ctx.fillStyle = '#6e5138';
    ctx.save();
    ctx.translate(cx - 14, baseY - 34);
    ctx.rotate(0.5);
    ctx.fillRect(-3.4, -8, 6.8, 18);
    ctx.restore();
    ctx.strokeStyle = '#e8eef8';
    ctx.lineWidth = 1.8;
    for (const off of [-3, 0, 3]) {
      ctx.beginPath();
      ctx.moveTo(cx - 17 + off, baseY - 44);
      ctx.lineTo(cx - 19 + off, baseY - 52);
      ctx.stroke();
    }
    // Big recurve bow held out front.
    ctx.strokeStyle = '#7a4a22';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 20, baseY - 56);
    ctx.quadraticCurveTo(cx + 34, baseY - 30, cx + 20, baseY - 4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,246,255,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + 20, baseY - 56);
    ctx.lineTo(cx + 15, baseY - 30);
    ctx.lineTo(cx + 20, baseY - 4);
    ctx.stroke();
    ctx.strokeStyle = '#c8a06a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx + 15, baseY - 30);
    ctx.lineTo(cx + 33, baseY - 30);
    ctx.stroke();
    ctx.fillStyle = '#e8eef8';
    ctx.beginPath();
    ctx.moveTo(cx + 38, baseY - 30);
    ctx.lineTo(cx + 31, baseY - 33.4);
    ctx.lineTo(cx + 31, baseY - 26.6);
    ctx.closePath();
    ctx.fill();
    void time;
  },
  mage(ctx, unit, cx, baseY, time) {
    cloakBody(ctx, cx, baseY, baseY - 36, 17, '#6b2e5e', '#421a3e');
    ctx.fillStyle = '#f2b64f';
    for (const [sx, sy] of [[-8, -14], [6, -24], [0, -8], [9, -12]]) {
      label(ctx, '✦', cx + sx, baseY + sy, { size: 11, color: '#ffd166', align: 'center' });
    }
    headWithHood(ctx, cx, baseY - 43, '#55224c');
    // Tall pointed hat with a bent tip.
    ctx.fillStyle = '#55224c';
    ctx.beginPath();
    ctx.moveTo(cx - 15, baseY - 50);
    ctx.quadraticCurveTo(cx - 4, baseY - 78, cx + 9, baseY - 84 + Math.sin(time * 2.4) * 1.5);
    ctx.quadraticCurveTo(cx + 8, baseY - 66, cx + 15, baseY - 50);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#6b2e5e';
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 50, 17, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2b64f';
    ctx.fillRect(cx - 10, baseY - 54, 20, 4);
    // Ember staff.
    ctx.strokeStyle = '#5d3a1e';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 19, baseY - 2);
    ctx.lineTo(cx + 23, baseY - 58);
    ctx.stroke();
    const flame = 1 + Math.sin(time * 11) * 0.16;
    const glow = ctx.createRadialGradient(cx + 23, baseY - 64, 1, cx + 23, baseY - 64, 34);
    glow.addColorStop(0, 'rgba(255,190,90,0.9)');
    glow.addColorStop(1, 'rgba(255,110,40,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 12, baseY - 98, 70, 70);
    ctx.fillStyle = '#ff8a3c';
    ctx.beginPath();
    ctx.moveTo(cx + 23, baseY - 78 * flame + 6);
    ctx.quadraticCurveTo(cx + 32, baseY - 62, cx + 23, baseY - 54);
    ctx.quadraticCurveTo(cx + 14, baseY - 62, cx + 23, baseY - 78 * flame + 6);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(cx + 23, baseY - 61, 4.6, 0, Math.PI * 2);
    ctx.fill();
  },
  healer(ctx, unit, cx, baseY, time) {
    cloakBody(ctx, cx, baseY, baseY - 36, 17, '#e8e0cc', '#b8ab8c');
    ctx.strokeStyle = '#c9963c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 13, baseY - 18);
    ctx.lineTo(cx + 13, baseY - 18);
    ctx.stroke();
    // Red-cross sash.
    ctx.fillStyle = '#c23b31';
    ctx.fillRect(cx - 2.6, baseY - 34, 5.2, 15);
    ctx.fillRect(cx - 7.5, baseY - 29.4, 15, 5.2);
    headWithHood(ctx, cx, baseY - 44, '#e8e0cc');
    ctx.strokeStyle = '#c9963c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, baseY - 45, 12.5, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    // Lantern on a short pole, held high.
    ctx.strokeStyle = '#5d3a1e';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 16, baseY - 4);
    ctx.lineTo(cx + 20, baseY - 46);
    ctx.stroke();
    lanternInHand(ctx, cx + 20, baseY - 54, time);
  },
  shade(ctx, unit, cx, baseY, time) {
    const hover = Math.sin(time * 3.2 + unit.bobSeed) * 3;
    const topY = baseY - 44 + hover;
    // Wispy shadow body with a tattered hem.
    const grad = ctx.createLinearGradient(cx, topY, cx, baseY);
    grad.addColorStop(0, '#2b3f66');
    grad.addColorStop(0.6, '#182a4a');
    grad.addColorStop(1, 'rgba(16,28,54,0.25)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - 17, baseY + hover);
    for (let i = 0; i <= 4; i++) {
      const tx = cx - 17 + i * 8.5;
      ctx.lineTo(tx + 4.2, baseY - 9 + hover + (i % 2) * 5);
      ctx.lineTo(tx + 8.5, baseY + hover);
    }
    ctx.quadraticCurveTo(cx + 20, (topY + baseY) / 2, cx + 11, topY + 8);
    ctx.quadraticCurveTo(cx, topY - 6, cx - 11, topY + 8);
    ctx.quadraticCurveTo(cx - 20, (topY + baseY) / 2, cx - 17, baseY + hover);
    ctx.fill();
    // Ice-crystal crown spikes.
    ctx.fillStyle = '#a8dcf5';
    for (const [off, h] of [[-10, 13], [-3, 19], [4, 15], [10, 10]]) {
      ctx.beginPath();
      ctx.moveTo(cx + off - 3.4, topY + 6);
      ctx.lineTo(cx + off, topY + 6 - h);
      ctx.lineTo(cx + off + 3.4, topY + 6);
      ctx.closePath();
      ctx.fill();
    }
    // Glowing eyes + grin.
    ctx.fillStyle = '#8fe3ff';
    ctx.beginPath();
    ctx.ellipse(cx - 5, topY + 15, 3, 4.2, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 5, topY + 15, 3, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(143,227,255,0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, topY + 21, 5.5, 0.3, Math.PI - 0.3);
    ctx.stroke();
    // Long claws reaching forward.
    ctx.strokeStyle = '#cfeaff';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      for (let c = 0; c < 3; c++) {
        ctx.beginPath();
        ctx.moveTo(cx + side * 15, baseY - 26 + hover);
        ctx.quadraticCurveTo(
          cx + side * 26, baseY - 22 + c * 5 + hover,
          cx + side * 30, baseY - 14 + c * 6 + hover,
        );
        ctx.stroke();
      }
    }
  },
  frost(ctx, unit, cx, baseY, time) {
    const hover = Math.sin(time * 2.6 + unit.bobSeed) * 2.4;
    cloakBody(ctx, cx, baseY + hover, baseY - 36 + hover, 16, '#3a5a86', '#1e3355');
    headWithHood(ctx, cx, baseY - 44 + hover, '#2c4a73', '#cfe4f5');
    // Ice antler spikes on the hood.
    ctx.strokeStyle = '#a8dcf5';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 8, baseY - 54 + hover);
      ctx.lineTo(cx + side * 15, baseY - 68 + hover);
      ctx.moveTo(cx + side * 12, baseY - 62 + hover);
      ctx.lineTo(cx + side * 19, baseY - 64 + hover);
      ctx.stroke();
    }
    // Pale ice bow.
    ctx.strokeStyle = '#bfe6fa';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 20, baseY - 56 + hover);
    ctx.quadraticCurveTo(cx - 34, baseY - 30 + hover, cx - 20, baseY - 4 + hover);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220,245,255,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 20, baseY - 56 + hover);
    ctx.lineTo(cx - 15, baseY - 30 + hover);
    ctx.lineTo(cx - 20, baseY - 4 + hover);
    ctx.stroke();
    ctx.strokeStyle = '#8fe3ff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 15, baseY - 30 + hover);
    ctx.lineTo(cx - 34, baseY - 30 + hover);
    ctx.stroke();
    ctx.fillStyle = '#eaf7ff';
    ctx.beginPath();
    ctx.moveTo(cx - 39, baseY - 30 + hover);
    ctx.lineTo(cx - 32, baseY - 33.6 + hover);
    ctx.lineTo(cx - 32, baseY - 26.4 + hover);
    ctx.closePath();
    ctx.fill();
  },
  brute(ctx, unit, cx, baseY, time) {
    const breathe = Math.sin(time * 1.8 + unit.bobSeed) * 1.6;
    // Massive ice body, wider than tall.
    const grad = ctx.createLinearGradient(cx, baseY - 52, cx, baseY);
    grad.addColorStop(0, '#4a6ea3');
    grad.addColorStop(0.55, '#2e4a75');
    grad.addColorStop(1, '#1c3050');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - 27, baseY);
    ctx.quadraticCurveTo(cx - 31, baseY - 34 + breathe, cx - 16, baseY - 48 + breathe);
    ctx.quadraticCurveTo(cx, baseY - 56 + breathe, cx + 16, baseY - 48 + breathe);
    ctx.quadraticCurveTo(cx + 31, baseY - 34 + breathe, cx + 27, baseY);
    ctx.quadraticCurveTo(cx, baseY + 6, cx - 27, baseY);
    ctx.fill();
    // Cracked ice plates.
    ctx.strokeStyle = 'rgba(168,220,245,0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 18, baseY - 30);
    ctx.lineTo(cx - 4, baseY - 20);
    ctx.lineTo(cx - 12, baseY - 8);
    ctx.moveTo(cx + 16, baseY - 36);
    ctx.lineTo(cx + 6, baseY - 24);
    ctx.lineTo(cx + 15, baseY - 12);
    ctx.stroke();
    // Shoulder boulders + back spikes.
    ctx.fillStyle = '#5d82b5';
    ctx.beginPath();
    ctx.arc(cx - 24, baseY - 40 + breathe, 11, 0, Math.PI * 2);
    ctx.arc(cx + 24, baseY - 40 + breathe, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a8dcf5';
    for (const [off, h] of [[-14, 16], [0, 22], [14, 16]]) {
      ctx.beginPath();
      ctx.moveTo(cx + off - 5, baseY - 50 + breathe);
      ctx.lineTo(cx + off, baseY - 50 - h + breathe);
      ctx.lineTo(cx + off + 5, baseY - 50 + breathe);
      ctx.closePath();
      ctx.fill();
    }
    // Small glowing eyes deep in the mass + jagged maw.
    ctx.fillStyle = '#8fe3ff';
    ctx.beginPath();
    ctx.ellipse(cx - 6, baseY - 38 + breathe, 3.2, 4.4, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 6, baseY - 38 + breathe, 3.2, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d8f2ff';
    for (let i = 0; i < 5; i++) {
      const tx = cx - 11 + i * 5.5;
      ctx.beginPath();
      ctx.moveTo(tx, baseY - 26 + breathe);
      ctx.lineTo(tx + 2.6, baseY - 19 + breathe);
      ctx.lineTo(tx + 5.2, baseY - 26 + breathe);
      ctx.closePath();
      ctx.fill();
    }
    // Huge fists.
    ctx.fillStyle = '#3a5a86';
    ctx.beginPath();
    ctx.arc(cx - 30, baseY - 14, 10, 0, Math.PI * 2);
    ctx.arc(cx + 30, baseY - 14, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(168,220,245,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx - 30, baseY - 14, 10, 0.4, Math.PI - 0.4);
    ctx.arc(cx + 30, baseY - 14, 10, 0.4, Math.PI - 0.4);
    ctx.stroke();
  },
};

const ROLE_ICON = {
  knight: '🛡', archer: '🏹', mage: '🔥', healer: '✚', shade: '👁', frost: '❄', brute: '🧊',
};

function drawHpBar(ctx, unit) {
  const w = unit.kind === 'brute' ? 62 : 52;
  const x = unit.px - w / 2;
  const y = unit.py - 46;
  ctx.fillStyle = 'rgba(8,14,28,0.82)';
  roundRect(ctx, x - 2, y - 2, w + 4, 13, 4);
  ctx.fill();
  const ratio = Math.max(0, unit.hp / unit.maxHp);
  const barColor = unit.team === 'enemy' ? '#57c8f0' : ratio > 0.5 ? '#7ddb6a' : ratio > 0.25 ? '#f2c14f' : '#f0564a';
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(x, y, w, 9);
  ctx.fillStyle = barColor;
  ctx.fillRect(x, y, w * ratio, 9);
  labelShadow(ctx, `${unit.hp}`, unit.px, y + 4.6, { size: 11.5, bold: true, align: 'center', color: '#ffffff' });
}

function drawUnit(ctx, unit, state) {
  if (unit.hp <= 0) return;
  drawUnitBase(ctx, unit, state);
  const bob = unit.team === 'player' ? Math.sin(state.time * 2.2 + unit.bobSeed) * 1.4 : 0;
  const lungeK = unit.lungeT > 0 ? Math.sin(Math.min(1, unit.lungeT / 0.32) * Math.PI) : 0;
  const cx = unit.px + unit.lungeDx * lungeK * 16;
  const baseY = unit.py + 26 + bob + unit.lungeDy * lungeK * 10;
  const painter = UNIT_PAINTERS[unit.kind];
  const spent = unit.team === 'player' && unit.hasActed;
  ctx.save();
  if (spent) ctx.globalAlpha = 0.62;
  painter(ctx, unit, cx, baseY, state.time);
  if (unit.flashT > 0) {
    ctx.globalAlpha = Math.min(0.75, unit.flashT * 3);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 30, 24, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  drawHpBar(ctx, unit);
  if (spent) {
    labelShadow(ctx, '✓ DONE', unit.px, unit.py + 40, { size: 12, bold: true, align: 'center', color: '#c8d4e8' });
  }
}

// ------------------------------------------------------- effects & weather

function drawProjectiles(ctx, state) {
  for (const shot of state.projectiles) {
    const k = Math.min(1, shot.t / shot.duration);
    const x = shot.fromX + (shot.toX - shot.fromX) * k;
    const arc = Math.sin(k * Math.PI) * (shot.kind === 'arrow' || shot.kind === 'ice' ? 46 : 18);
    const y = shot.fromY + (shot.toY - shot.fromY) * k - arc;
    if (shot.kind === 'fire') {
      const glow = ctx.createRadialGradient(x, y, 1, x, y, 26);
      glow.addColorStop(0, 'rgba(255,220,150,0.95)');
      glow.addColorStop(0.4, 'rgba(255,140,50,0.8)');
      glow.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 26, y - 26, 52, 52);
      ctx.fillStyle = '#fff0c0';
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const angle = Math.atan2(shot.toY - shot.fromY - arc * 0.4, shot.toX - shot.fromX);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.strokeStyle = shot.kind === 'ice' ? '#bfe6fa' : '#e8d8b0';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(9, 0);
      ctx.stroke();
      ctx.fillStyle = shot.kind === 'ice' ? '#eaf7ff' : '#f5f5f5';
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(7, -3.6);
      ctx.lineTo(7, 3.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawParticles(ctx, state) {
  for (const particle of state.particles) {
    const alpha = Math.max(0, 1 - particle.t / particle.life);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFloaters(ctx, state) {
  for (const floater of state.floaters) {
    const k = floater.t / floater.life;
    const alpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
    const scale = floater.big ? 30 : 23;
    ctx.globalAlpha = Math.max(0, alpha);
    labelShadow(ctx, floater.text, floater.x, floater.y - k * 44, {
      size: scale, bold: true, align: 'center', color: floater.color, font: TITLE_FONT,
    });
  }
  ctx.globalAlpha = 1;
}

function drawSnowfall(ctx, state) {
  ctx.fillStyle = 'rgba(245,250,255,0.85)';
  for (const flake of state.snow) {
    ctx.globalAlpha = flake.alpha;
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// -------------------------------------------------------------------- HUD

function drawTopBar(ctx, state) {
  ctx.fillStyle = 'rgba(10,18,36,0.88)';
  ctx.fillRect(0, 0, VIEW_W, 56);
  ctx.fillStyle = COLORS.panelEdge;
  ctx.fillRect(0, 56, VIEW_W, 2.5);
  label(ctx, '🔥 EMBERFALL TACTICS', 18, 29, { size: 24, bold: true, color: COLORS.gold, font: TITLE_FONT });

  const phaseText = state.phase === 'enemy' ? '❄ ENEMY PHASE' : '🏮 YOUR PHASE';
  const phaseColor = state.phase === 'enemy' ? '#8fe3ff' : '#ffd166';
  roundRect(ctx, 392, 9, 268, 38, 9);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fill();
  ctx.strokeStyle = phaseColor;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  label(ctx, `ROUND ${state.round}   ·   ${phaseText}`, 526, 29, { size: 19, bold: true, color: phaseColor, align: 'center' });

  const keepers = livingUnits(state.units, 'player').length;
  const shadows = livingUnits(state.units, 'enemy').length;
  label(ctx, `🏮 Keepers ${keepers}`, 700, 29, { size: 19, bold: true, color: '#ffd9a0' });
  label(ctx, 'vs', 838, 29, { size: 16, color: COLORS.mutedText, align: 'center' });
  label(ctx, `❄ Shadows ${shadows}`, 872, 29, { size: 19, bold: true, color: '#a8dcf5' });
  label(ctx, state.muted ? '🔇 muted (M)' : '🔊 sound on (M)', 1258, 29, { size: 14.5, color: COLORS.mutedText, align: 'right' });
}

function drawBottomBar(ctx, state) {
  const y = 648;
  ctx.fillStyle = 'rgba(10,18,36,0.88)';
  roundRect(ctx, 12, y, VIEW_W - 24, 62, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,150,60,0.65)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  label(ctx, '🎯 OBJECTIVE: Defeat all 6 frost-shadows before the lanterns go out.', 26, y + 20, {
    size: 17.5, bold: true, color: COLORS.parchment,
  });
  label(ctx, state.message || '', 26, y + 45, { size: 15.5, color: '#ffd9a0' });
  label(ctx, 'Click unit → blue tile = move · red tile = strike · Tab next unit · Space end turn · Esc cancel', 1254, y + 20, {
    size: 14.5, color: COLORS.mutedText, align: 'right',
  });
  label(ctx, '🌲 forest DEF+2 · ▲ rock RNG+1 · ❄ frozen river = slow · bridge = fast crossing', 1254, y + 45, {
    size: 14.5, color: COLORS.mutedText, align: 'right',
  });
}

// -------------------------------------------------------------- side panel

function drawButton(ctx, rect, { enabled = true, primary = false, danger = false, hovered = false } = {}) {
  const grad = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  if (!enabled) {
    grad.addColorStop(0, '#33415e');
    grad.addColorStop(1, '#26334d');
  } else if (danger) {
    grad.addColorStop(0, hovered ? '#d84a3c' : '#b83a2e');
    grad.addColorStop(1, '#8e2a20');
  } else if (primary) {
    grad.addColorStop(0, hovered ? '#f5c15e' : '#e8a83e');
    grad.addColorStop(1, '#c47f24');
  } else {
    grad.addColorStop(0, hovered ? '#3d5a8a' : '#2e4a75');
    grad.addColorStop(1, '#21365a');
  }
  ctx.fillStyle = grad;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 11);
  ctx.fill();
  ctx.strokeStyle = enabled ? (primary ? '#ffe1a0' : '#7fa6d9') : '#4a5a78';
  ctx.lineWidth = 2;
  ctx.stroke();
  label(ctx, rect.label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1, {
    size: rect.h >= 56 ? 21 : 17,
    bold: true,
    align: 'center',
    color: enabled ? (primary ? '#3a2408' : '#ffffff') : '#8fa2c0',
  });
}

function drawTurnOrder(ctx, state) {
  const x = PANEL_X + 16;
  label(ctx, '⏳ TURN ORDER', x, 84, { size: 17, bold: true, color: COLORS.gold });
  label(ctx, '(fastest first)', x + 148, 84, { size: 13.5, color: COLORS.mutedText });
  const order = turnOrder(state.units);
  const chipW = 176;
  const chipH = 31;
  order.forEach((unit, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cx = x + col * (chipW + 8);
    const cy = 98 + row * (chipH + 5);
    const isActive = state.selectedId === unit.id || state.activeEnemyId === unit.id;
    const spent = unit.team === 'player' && unit.hasActed;
    ctx.fillStyle = isActive
      ? unit.team === 'player' ? 'rgba(242,182,79,0.32)' : 'rgba(111,216,255,0.30)'
      : 'rgba(255,255,255,0.06)';
    roundRect(ctx, cx, cy, chipW, chipH, 8);
    ctx.fill();
    ctx.strokeStyle = isActive ? (unit.team === 'player' ? COLORS.gold : COLORS.enemyRing) : 'rgba(140,165,205,0.4)';
    ctx.lineWidth = isActive ? 2.6 : 1.3;
    ctx.stroke();
    // Team colour dot.
    ctx.fillStyle = unit.team === 'player' ? COLORS.playerRing : COLORS.enemyRing;
    ctx.beginPath();
    ctx.arc(cx + 13, cy + chipH / 2, 5.5, 0, Math.PI * 2);
    ctx.fill();
    const shortName = unit.team === 'player' ? unit.name : unit.name.replace('Gloom ', '').replace('Frost ', 'Frost ').replace('Rime ', '');
    label(ctx, `${ROLE_ICON[unit.kind]} ${shortName}`, cx + 24, cy + chipH / 2 + 0.5, {
      size: 14.5, bold: isActive, color: spent ? '#8fa2c0' : '#ffffff',
    });
    label(ctx, spent ? '✓' : `♥${unit.hp}`, cx + chipW - 8, cy + chipH / 2 + 0.5, {
      size: 13.5, bold: true, align: 'right', color: spent ? '#8fa2c0' : unit.team === 'player' ? '#ffd9a0' : '#a8dcf5',
    });
  });
  return 98 + Math.ceil(order.length / 2) * (chipH + 5) + 6;
}

function statPill(ctx, x, y, w, icon, value, accent) {
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  roundRect(ctx, x, y, w, 40, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,165,205,0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  label(ctx, icon, x + w / 2, y + 11, { size: 12, bold: true, color: COLORS.mutedText, align: 'center' });
  label(ctx, value, x + w / 2, y + 28, { size: 18, bold: true, color: accent, align: 'center' });
}

function drawUnitPanel(ctx, state, topY) {
  const x = PANEL_X + 16;
  const w = PANEL_W - 32;
  const unit = unitById(state.units, state.selectedId)
    || (state.hoverTile ? state.units.find((u) => u.hp > 0 && u.x === state.hoverTile.x && u.y === state.hoverTile.y) : null)
    || livingUnits(state.units, 'player')[0];
  if (!unit) return;
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  roundRect(ctx, x - 6, topY, w + 12, 196, 12);
  ctx.fill();
  ctx.strokeStyle = unit.team === 'player' ? 'rgba(242,182,79,0.7)' : 'rgba(111,216,255,0.7)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  label(ctx, `${ROLE_ICON[unit.kind]} ${unit.name}`, x + 4, topY + 24, {
    size: 23, bold: true, color: '#ffffff', font: TITLE_FONT,
  });
  label(ctx, unit.title + (unit.team === 'enemy' ? ' · ENEMY' : ''), x + w - 4, topY + 24, {
    size: 15, bold: true, align: 'right', color: unit.team === 'player' ? COLORS.gold : '#8fe3ff',
  });

  // HP bar with numbers.
  const barY = topY + 42;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, x + 4, barY, w - 8, 20, 6);
  ctx.fill();
  const ratio = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = unit.team === 'enemy' ? '#57c8f0' : ratio > 0.5 ? '#7ddb6a' : ratio > 0.25 ? '#f2c14f' : '#f0564a';
  if (ratio > 0) {
    roundRect(ctx, x + 4, barY, Math.max(14, (w - 8) * ratio), 20, 6);
    ctx.fill();
  }
  labelShadow(ctx, `HP ${unit.hp} / ${unit.maxHp}`, x + w / 2, barY + 10.5, {
    size: 15, bold: true, align: 'center', color: '#ffffff',
  });

  const pillY = topY + 74;
  const pillW = (w - 8 - 18) / 4;
  statPill(ctx, x + 4, pillY, pillW, '» MOV', `${unit.mov}`, '#9fd0ff');
  statPill(ctx, x + 4 + (pillW + 6), pillY, pillW, '◎ RNG', `${unit.rng}`, '#ffb0a0');
  statPill(ctx, x + 4 + (pillW + 6) * 2, pillY, pillW, '⚔ ATK', `${unit.atk}`, '#ffd166');
  statPill(ctx, x + 4 + (pillW + 6) * 3, pillY, pillW, '◆ DEF', `${unit.def}`, '#b8e6c8');

  label(ctx, `⌖ ${terrainBonusText(unit.x, unit.y)}`, x + 4, topY + 136, { size: 15, color: COLORS.parchment });
  label(ctx, unit.blurb, x + 4, topY + 160, { size: 14.5, color: COLORS.mutedText });
  const status = state.phase === 'enemy'
    ? '❄ Enemy phase — brace for the shadows!'
    : unit.team === 'enemy'
      ? 'It will hunt your weakest keeper.'
      : unit.hasActed
      ? '✓ Finished this round.'
      : unit.hasMoved
        ? 'Moved — now strike, heal, or WAIT. UNDO takes the move back.'
        : 'Ready: click a blue tile to move, red tile to strike.';
  label(ctx, status, x + 4, topY + 182, { size: 13.5, bold: true, color: '#ffd9a0' });
}

function drawForecastPanel(ctx, state, topY) {
  const { attacker, target, forecast } = state.forecast;
  const x = PANEL_X + 16;
  const w = PANEL_W - 32;
  const healing = forecast.kind === 'heal';
  ctx.fillStyle = healing ? 'rgba(24,64,44,0.95)' : 'rgba(74,26,24,0.95)';
  roundRect(ctx, x - 6, topY, w + 12, 196, 12);
  ctx.fill();
  ctx.strokeStyle = healing ? COLORS.healGreenEdge : COLORS.attackRedEdge;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  label(ctx, healing ? '✚ HEAL FORECAST' : '⚔ STRIKE FORECAST', x + w / 2, topY + 22, {
    size: 20, bold: true, align: 'center', color: healing ? '#a8f5c8' : '#ffb0a0', font: TITLE_FONT,
  });
  label(ctx, `${ROLE_ICON[attacker.kind]} ${attacker.name}`, x + 8, topY + 52, { size: 19, bold: true, color: '#ffffff' });
  label(ctx, '➜', x + w / 2, topY + 52, { size: 20, bold: true, align: 'center', color: COLORS.gold });
  label(ctx, `${ROLE_ICON[target.kind]} ${target.name}`, x + w - 8, topY + 52, {
    size: 19, bold: true, align: 'right', color: '#ffffff',
  });
  label(ctx, `HP ${attacker.hp}/${attacker.maxHp}`, x + 8, topY + 74, { size: 14.5, color: COLORS.mutedText });
  label(ctx, `HP ${target.hp}/${target.maxHp}`, x + w - 8, topY + 74, { size: 14.5, align: 'right', color: COLORS.mutedText });

  const outcome = healing
    ? `Restores ${forecast.damage} HP`
    : `Damage ${forecast.damage}   ·   Hit ${forecast.hitChance}%`;
  label(ctx, outcome, x + w / 2, topY + 104, { size: 24, bold: true, align: 'center', color: '#ffd166' });
  const notes = [];
  if (forecast.lethal) notes.push('☠ LETHAL!');
  if (forecast.splashDamage > 0) notes.push(`🔥 Splash ${forecast.splashDamage} nearby`);
  if (!healing && terrainAt(target.x, target.y).hitPenalty > 0) notes.push('🌲 Target has forest cover');
  label(ctx, notes.join('   ') || (healing ? 'Lantern light mends wounds.' : 'Enter = confirm · Esc = cancel'), x + w / 2, topY + 130, {
    size: 15, bold: forecast.lethal, align: 'center', color: forecast.lethal ? '#ff9a8a' : COLORS.mutedText,
  });
}

function drawSidePanel(ctx, state) {
  ctx.fillStyle = COLORS.panel;
  roundRect(ctx, PANEL_X, BOARD_Y, PANEL_W, ROWS * TILE_H, 14);
  ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 2;
  ctx.stroke();

  const afterOrder = drawTurnOrder(ctx, state);
  if (state.forecast) drawForecastPanel(ctx, state, afterOrder + 2);
  else drawUnitPanel(ctx, state, afterOrder + 2);

  const hovered = state.hoverButton;
  if (state.forecast) {
    drawButton(ctx, { ...BUTTONS.confirmAttack, label: state.forecast.forecast.kind === 'heal' ? '✚ HEAL!' : BUTTONS.confirmAttack.label },
      { danger: state.forecast.forecast.kind !== 'heal', primary: state.forecast.forecast.kind === 'heal', hovered: hovered === 'confirmAttack' });
    drawButton(ctx, BUTTONS.cancelAttack, { hovered: hovered === 'cancelAttack' });
  } else {
    const selected = unitById(state.units, state.selectedId);
    const playerActing = state.phase === 'player' && state.screen === 'battle' && !state.busy;
    drawButton(ctx, BUTTONS.waitUnit, { enabled: Boolean(playerActing && selected && isReady(selected)), hovered: hovered === 'waitUnit' });
    drawButton(ctx, { ...BUTTONS.pauseGame, label: state.paused ? 'RESUME' : 'PAUSE' }, { hovered: hovered === 'pauseGame' });
    drawButton(ctx, { ...BUTTONS.muteSound, label: state.muted ? '🔇 OFF' : '🔊 ON' }, { hovered: hovered === 'muteSound' });
    drawButton(ctx, BUTTONS.endTurn, {
      primary: true,
      enabled: playerActing,
      hovered: hovered === 'endTurn',
    });
    drawButton(ctx, BUTTONS.undoMove, { enabled: Boolean(playerActing && state.undoAvailable), hovered: hovered === 'undoMove' });
  }
}

// ------------------------------------------------------------------ banner

function drawBanner(ctx, state) {
  if (!state.banner) return;
  const { text, sub, t, life } = state.banner;
  const k = t / life;
  const alpha = k < 0.15 ? k / 0.15 : k > 0.8 ? (1 - k) / 0.2 : 1;
  const scale = 0.92 + Math.min(1, k / 0.18) * 0.08;
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.translate(436, 148);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(10,18,36,0.88)';
  roundRect(ctx, -290, -46, 580, 92, 16);
  ctx.fill();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  label(ctx, text, 0, sub ? -15 : 2, { size: 38, bold: true, align: 'center', color: '#ffd166', font: TITLE_FONT });
  if (sub) label(ctx, sub, 0, 25, { size: 17.5, align: 'center', color: COLORS.parchment });
  ctx.restore();
}

// ---------------------------------------------------------------- overlays

function drawTitleOverlay(ctx, state) {
  ctx.fillStyle = 'rgba(8,14,30,0.66)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const glow = ctx.createRadialGradient(640, 210, 30, 640, 210, 520);
  glow.addColorStop(0, 'rgba(255,166,66,0.30)');
  glow.addColorStop(1, 'rgba(255,166,66,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(80, 0, 1120, 560);

  labelShadow(ctx, '🔥', 640, 108, { size: 54, align: 'center' });
  labelShadow(ctx, 'EMBERFALL', 640, 178, { size: 92, bold: true, align: 'center', color: '#ffd166', font: TITLE_FONT });
  labelShadow(ctx, 'T A C T I C S', 640, 240, { size: 44, bold: true, align: 'center', color: '#f5e6c8', font: TITLE_FONT });
  labelShadow(ctx, 'Four lantern-keepers. Six frost-shadows. One snowy village at blue dusk.', 640, 292, {
    size: 20, align: 'center', color: '#dbe7fa',
  });

  const cards = [
    ['🛡 BRAM', 'Lantern Knight', 'MOV 4 · RNG 1 · HP 36'],
    ['🏹 SINTA', 'Archer', 'MOV 4 · RNG 3 · HP 24'],
    ['🔥 RAKA', 'Ember Mage', 'MOV 3 · RNG 2 splash'],
    ['✚ LARAS', 'Lantern Healer', 'MOV 4 · heals 10 HP'],
  ];
  cards.forEach(([name, role, stats], i) => {
    const cx = 252 + i * 196;
    ctx.fillStyle = 'rgba(13,22,42,0.9)';
    roundRect(ctx, cx - 90, 326, 180, 104, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(242,182,79,0.8)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    label(ctx, name, cx, 352, { size: 19, bold: true, align: 'center', color: '#ffd166' });
    label(ctx, role, cx, 380, { size: 15.5, align: 'center', color: '#ffffff' });
    label(ctx, stats, cx, 406, { size: 13.5, align: 'center', color: COLORS.mutedText });
  });

  labelShadow(ctx, 'Click a keeper → blue tiles move · red tiles strike · check the forecast, then STRIKE!', 640, 462, {
    size: 18, bold: true, align: 'center', color: '#ffffff',
  });
  labelShadow(ctx, '🌲 Forest = cover   ▲ High rock = +1 range   ❄ Frozen river = slow   Tab / Space / Esc on keyboard', 640, 490, {
    size: 16, align: 'center', color: '#c8d8f2',
  });
  drawButton(ctx, BUTTONS.startBattle, { primary: true, hovered: state.hoverButton === 'startBattle' });
  labelShadow(ctx, 'Defeat every frost-shadow to win. If all four lanterns fall, the village goes dark.', 640, 612, {
    size: 15.5, align: 'center', color: '#a9bcd8',
  });
}

function starPath(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? r : r * 0.46;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawEndOverlay(ctx, state) {
  const won = state.screen === 'victory';
  ctx.fillStyle = won ? 'rgba(20,16,6,0.55)' : 'rgba(6,10,24,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  if (won) {
    const glow = ctx.createRadialGradient(640, 300, 40, 640, 300, 560);
    glow.addColorStop(0, 'rgba(255,190,90,0.38)');
    glow.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(60, 0, 1160, 640);
  }
  ctx.fillStyle = 'rgba(13,22,42,0.94)';
  roundRect(ctx, 340, 92, 600, 436, 20);
  ctx.fill();
  ctx.strokeStyle = won ? COLORS.gold : '#5d82b5';
  ctx.lineWidth = 3;
  ctx.stroke();

  label(ctx, won ? '🏮 VICTORY!' : '❄ THE LANTERNS FALL', 640, 152, {
    size: won ? 58 : 44, bold: true, align: 'center', color: won ? '#ffd166' : '#a8dcf5', font: TITLE_FONT,
  });
  label(ctx, won ? 'The village glows safe through the longest night.' : 'Frost creeps over the rooftops… but dawn will come again.', 640, 198, {
    size: 17.5, align: 'center', color: COLORS.parchment,
  });

  if (won) {
    for (let i = 0; i < 3; i++) {
      const cx = 560 + i * 80;
      const earned = i < state.stars;
      starPath(ctx, cx, 258, 34);
      ctx.fillStyle = earned ? '#ffd166' : 'rgba(255,255,255,0.14)';
      ctx.fill();
      ctx.strokeStyle = earned ? '#c47f24' : 'rgba(160,180,215,0.5)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  const survivors = livingUnits(state.units, 'player').length;
  const rows = [
    ['Rounds fought', `${state.round}`],
    ['Lantern-keepers standing', `${survivors} / 4`],
    ['Frost-shadows banished', `${state.stats.kills} / 6`],
    ['Damage dealt', `${state.stats.damageDealt}`],
    ['Wounds mended', `${state.stats.healed}`],
  ];
  rows.forEach(([name, value], i) => {
    const ry = (won ? 322 : 262) + i * 38;
    label(ctx, name, 430, ry, { size: 18, color: COLORS.mutedText });
    label(ctx, value, 850, ry, { size: 20, bold: true, align: 'right', color: '#ffffff' });
    if (i < rows.length - 1) {
      ctx.strokeStyle = 'rgba(140,165,205,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(430, ry + 19);
      ctx.lineTo(850, ry + 19);
      ctx.stroke();
    }
  });
  drawButton(ctx, BUTTONS.playAgain, { primary: true, hovered: state.hoverButton === 'playAgain' });
}

function drawPauseOverlay(ctx, state) {
  ctx.fillStyle = 'rgba(6,10,24,0.66)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = 'rgba(13,22,42,0.95)';
  roundRect(ctx, 420, 210, 440, 280, 18);
  ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  label(ctx, '⏸ PAUSED', 640, 268, { size: 44, bold: true, align: 'center', color: '#ffd166', font: TITLE_FONT });
  label(ctx, 'The snow keeps falling. The lanterns wait.', 640, 316, { size: 16.5, align: 'center', color: COLORS.parchment });
  label(ctx, 'Tab next keeper · Space end turn · Esc cancel · M mute', 640, 352, {
    size: 14.5, align: 'center', color: COLORS.mutedText,
  });
  drawButton(ctx, BUTTONS.resumeGame, { primary: true, hovered: state.hoverButton === 'resumeGame' });
  void state;
}

// --------------------------------------------------------------- main draw

export function drawScene(ctx, state) {
  ctx.save();
  if (state.shake > 0) {
    const magnitude = state.shake * 7;
    ctx.translate((Math.random() - 0.5) * magnitude, (Math.random() - 0.5) * magnitude);
  }
  drawBackdrop(ctx, state);

  // Board frame.
  ctx.fillStyle = '#0d1830';
  roundRect(ctx, BOARD_X - 7, BOARD_Y - 7, COLS * TILE_W + 14, ROWS * TILE_H + 14, 14);
  ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) drawTileBase(ctx, x, y);
  }
  drawHighlights(ctx, state);

  // Tall props and units interleaved by row so southern rows overlap
  // northern ones, giving the board its slight top-down depth.
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) drawTallProp(ctx, x, y, state.time);
    const rowUnits = state.units
      .filter((unit) => unit.hp > 0 && Math.round((unit.py - BOARD_Y - TILE_H / 2) / TILE_H) === y)
      .sort((a, b) => a.py - b.py);
    for (const unit of rowUnits) drawUnit(ctx, unit, state);
  }

  drawProjectiles(ctx, state);
  drawParticles(ctx, state);
  drawFloaters(ctx, state);
  drawTopBar(ctx, state);
  drawSidePanel(ctx, state);
  drawBottomBar(ctx, state);
  drawBanner(ctx, state);
  drawSnowfall(ctx, state);

  if (state.screen === 'title') drawTitleOverlay(ctx, state);
  if (state.screen === 'victory' || state.screen === 'defeat') drawEndOverlay(ctx, state);
  if (state.paused && state.screen === 'battle') drawPauseOverlay(ctx, state);
  ctx.restore();
}
