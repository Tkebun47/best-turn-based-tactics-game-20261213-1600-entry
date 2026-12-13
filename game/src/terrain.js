// Board geometry and terrain rules: which tiles a unit can reach this turn
// (Dijkstra over terrain move costs), which tiles it can strike, and the
// defensive bonuses a tile grants. No rendering here.

import { BOARD_X, BOARD_Y, COLS, MAP_ROWS, ROWS, TERRAIN, TILE_H, TILE_W } from './config.js';

export function inBounds(x, y) {
  return x >= 0 && x < COLS && y >= 0 && y < ROWS;
}

export function terrainCodeAt(x, y) {
  return MAP_ROWS[y][x];
}

export function terrainAt(x, y) {
  return TERRAIN[terrainCodeAt(x, y)];
}

export function manhattan(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function tileCenterPx(x, y) {
  return { px: BOARD_X + x * TILE_W + TILE_W / 2, py: BOARD_Y + y * TILE_H + TILE_H / 2 };
}

export function tileFromPx(px, py) {
  const x = Math.floor((px - BOARD_X) / TILE_W);
  const y = Math.floor((py - BOARD_Y) / TILE_H);
  return inBounds(x, y) ? { x, y } : null;
}

export function tileKey(x, y) {
  return `${x},${y}`;
}

// High rock extends a unit's reach by one tile while it stands there.
export function effectiveRange(unit) {
  return unit.rng + terrainAt(unit.x, unit.y).rangeBonus;
}

const DIRECTIONS = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

/**
 * Every tile `unit` can move to with its MOV points, honouring terrain
 * costs (forest 2, frozen river 3, high rock 2) and treating houses, the
 * watchtower and every other living unit as solid. Returns a Map keyed by
 * "x,y" with { x, y, cost, path } where path lists the stepped tiles from
 * (but not including) the unit's tile to the destination.
 */
export function reachableTiles(unit, units) {
  const occupied = new Set();
  for (const other of units) {
    if (other.hp > 0 && other.id !== unit.id) occupied.add(tileKey(other.x, other.y));
  }
  const best = new Map();
  const startKey = tileKey(unit.x, unit.y);
  best.set(startKey, { x: unit.x, y: unit.y, cost: 0, path: [] });
  const frontier = [{ x: unit.x, y: unit.y, cost: 0, path: [] }];
  while (frontier.length > 0) {
    frontier.sort((a, b) => a.cost - b.cost);
    const current = frontier.shift();
    const known = best.get(tileKey(current.x, current.y));
    if (known && current.cost > known.cost) continue;
    for (const { dx, dy } of DIRECTIONS) {
      const nx = current.x + dx;
      const ny = current.y + dy;
      if (!inBounds(nx, ny)) continue;
      const terrain = terrainAt(nx, ny);
      if (terrain.blocked || occupied.has(tileKey(nx, ny))) continue;
      const cost = current.cost + terrain.moveCost;
      if (cost > unit.mov) continue;
      const existing = best.get(tileKey(nx, ny));
      if (existing && existing.cost <= cost) continue;
      const entry = { x: nx, y: ny, cost, path: [...current.path, { x: nx, y: ny }] };
      best.set(tileKey(nx, ny), entry);
      frontier.push(entry);
    }
  }
  best.delete(startKey);
  return best;
}

/** Tiles inside strike range of a unit standing at (x, y) with `range`. */
export function strikeTilesFrom(x, y, range) {
  const tiles = [];
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const distance = manhattan(x, y, tx, ty);
      if (distance >= 1 && distance <= range) tiles.push({ x: tx, y: ty });
    }
  }
  return tiles;
}

/** Short human label for the terrain bonus line in the unit panel. */
export function terrainBonusText(x, y) {
  const code = terrainCodeAt(x, y);
  const terrain = terrainAt(x, y);
  const parts = [terrain.name];
  if (terrain.defense > 0) parts.push(`DEF +${terrain.defense}`);
  if (terrain.hitPenalty > 0) parts.push(`cover −${terrain.hitPenalty}% hit`);
  if (terrain.rangeBonus > 0) parts.push(`RNG +${terrain.rangeBonus}`);
  if (code === 'R') parts.push('slow crossing');
  return parts.join(' · ');
}
