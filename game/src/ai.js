// Enemy brain. Each frost-shadow, on its turn, looks at every tile it can
// reach, scores the best strike available from each tile, and picks the
// plan with the highest score: kills first, then damage into the weakest
// lantern-keeper, with a small bonus for ending in forest cover or on high
// rock. If nothing is in reach it advances toward the nearest keeper.

import { forecastStrike } from './combat.js';
import { effectiveRange, manhattan, reachableTiles, terrainAt } from './terrain.js';
import { livingUnits } from './units.js';

function scoreStrikeFrom(enemy, fromX, fromY, target) {
  const ghost = { ...enemy, x: fromX, y: fromY };
  const forecast = forecastStrike(ghost, target);
  const expected = (forecast.damage * forecast.hitChance) / 100;
  let score = expected * 10;
  if (forecast.lethal) score += 500; // finish a keeper whenever possible
  score += (target.maxHp - target.hp) * 0.8; // lean toward the wounded
  if (target.kind === 'healer') score += 10; // healers are priority prey
  if (target.kind === 'mage') score += 6;
  return score;
}

function coverBonusAt(x, y) {
  const terrain = terrainAt(x, y);
  return terrain.defense * 6 + terrain.hitPenalty * 0.4 + terrain.rangeBonus * 5;
}

/**
 * Plan one enemy's whole turn. Returns { path, destination, target } where
 * path is the list of stepped tiles (possibly empty) and target is the
 * player unit to strike after moving, or null to just advance/wait.
 */
export function planEnemyTurn(enemy, units) {
  const prey = livingUnits(units, 'player');
  if (prey.length === 0) return { path: [], destination: { x: enemy.x, y: enemy.y }, target: null };

  const reach = reachableTiles(enemy, units);
  const candidateTiles = [{ x: enemy.x, y: enemy.y, cost: 0, path: [] }, ...reach.values()];

  let bestPlan = null;
  for (const tile of candidateTiles) {
    const range = enemy.rng + terrainAt(tile.x, tile.y).rangeBonus;
    for (const target of prey) {
      const distance = manhattan(tile.x, tile.y, target.x, target.y);
      if (distance < 1 || distance > range) continue;
      const score = scoreStrikeFrom(enemy, tile.x, tile.y, target) + coverBonusAt(tile.x, tile.y) - tile.cost;
      if (!bestPlan || score > bestPlan.score) {
        bestPlan = { score, path: tile.path, destination: { x: tile.x, y: tile.y }, target };
      }
    }
  }
  if (bestPlan) return bestPlan;

  // Nothing in striking distance: advance on the nearest keeper, preferring
  // tiles that close the gap most and still offer cover.
  let bestAdvance = null;
  for (const tile of candidateTiles) {
    const nearest = Math.min(...prey.map((target) => manhattan(tile.x, tile.y, target.x, target.y)));
    const score = -nearest * 20 + coverBonusAt(tile.x, tile.y) - tile.cost;
    if (!bestAdvance || score > bestAdvance.score) {
      bestAdvance = { score, path: tile.path, destination: { x: tile.x, y: tile.y }, target: null };
    }
  }
  return bestAdvance;
}

// Re-exported so main.js can ask "could this enemy hit anyone right now?"
// without importing terrain rules directly.
export { effectiveRange };
