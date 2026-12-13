// Unit creation from the rosters and small queries over the unit list:
// who is alive, who stands where, and the initiative (turn) order shown
// in the side panel.

import { ENEMY_ROSTER, PLAYER_ROSTER } from './config.js';
import { tileCenterPx } from './terrain.js';

function makeUnit(definition, team) {
  const { px, py } = tileCenterPx(definition.x, definition.y);
  return {
    ...definition,
    team,
    maxHp: definition.hp,
    px,
    py,
    hasMoved: false,
    hasActed: false,
    flashT: 0, // white hit-flash timer, seconds remaining
    lungeT: 0, // attack lunge timer
    lungeDx: 0,
    lungeDy: 0,
    bobSeed: (definition.x * 7 + definition.y * 13) % 10,
  };
}

export function createAllUnits() {
  return [
    ...PLAYER_ROSTER.map((definition) => makeUnit(definition, 'player')),
    ...ENEMY_ROSTER.map((definition) => makeUnit(definition, 'enemy')),
  ];
}

export function livingUnits(units, team) {
  return units.filter((unit) => unit.hp > 0 && (team === undefined || unit.team === team));
}

export function unitById(units, id) {
  return units.find((unit) => unit.id === id) || null;
}

export function unitAtTile(units, x, y) {
  return units.find((unit) => unit.hp > 0 && unit.x === x && unit.y === y) || null;
}

// A player unit is "ready" until it has attacked/healed or waited.
export function isReady(unit) {
  return unit.team === 'player' && unit.hp > 0 && !unit.hasActed;
}

/**
 * Initiative order for the turn-order panel: fastest first, ties broken by
 * roster position so the order is stable between rounds. Dead units drop
 * out of the list entirely.
 */
export function turnOrder(units) {
  return livingUnits(units)
    .map((unit, index) => ({ unit, index }))
    .sort((a, b) => b.unit.spd - a.unit.spd || a.index - b.index)
    .map((entry) => entry.unit);
}

export function resetUnitForNewRound(unit) {
  unit.hasMoved = false;
  unit.hasActed = false;
}
