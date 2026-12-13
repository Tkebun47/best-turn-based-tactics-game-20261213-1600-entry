// Combat maths: the damage forecast shown before the player confirms a
// strike, and resolving a strike (including the ember mage's splash and
// the healer's mend). Pure functions over unit objects — main.js owns the
// animation and sound that present the results.

import { BASE_HIT_CHANCE, HEAL_AMOUNT } from './config.js';
import { manhattan, terrainAt } from './terrain.js';

/**
 * What a strike would do, before it is confirmed: damage after the
 * defender's DEF and terrain defence, hit chance after forest cover, and
 * whether it would finish the target. High rock also steadies aim (+8%).
 */
export function forecastStrike(attacker, defender) {
  const ground = terrainAt(defender.x, defender.y);
  const damage = Math.max(1, attacker.atk - defender.def - ground.defense);
  let hitChance = BASE_HIT_CHANCE - ground.hitPenalty;
  if (terrainAt(attacker.x, attacker.y).rangeBonus > 0) hitChance += 8;
  hitChance = Math.max(35, Math.min(100, hitChance));
  return {
    kind: 'strike',
    damage,
    hitChance,
    lethal: damage >= defender.hp,
    splashDamage: attacker.kind === 'mage' ? Math.ceil(damage / 2) : 0,
  };
}

export function forecastHeal(healer, ally) {
  return {
    kind: 'heal',
    damage: Math.min(HEAL_AMOUNT, ally.maxHp - ally.hp),
    hitChance: 100,
    lethal: false,
    splashDamage: 0,
  };
}

/** Enemies standing beside the mage's target catch half the blast. */
export function splashVictims(attacker, target, units) {
  if (attacker.kind !== 'mage') return [];
  return units.filter(
    (unit) =>
      unit.hp > 0 &&
      unit.team !== attacker.team &&
      unit.id !== target.id &&
      manhattan(unit.x, unit.y, target.x, target.y) === 1,
  );
}

/**
 * Resolve one confirmed strike. `roll` is a 0..1 random source so the
 * screenshot scenes and tests can pin outcomes. Returns a list of result
 * events { unit, amount, killed, missed } for the presentation layer.
 */
export function resolveStrike(attacker, defender, units, roll) {
  const forecast = forecastStrike(attacker, defender);
  if (roll() * 100 >= forecast.hitChance) {
    return [{ unit: defender, amount: 0, killed: false, missed: true }];
  }
  const events = [];
  defender.hp = Math.max(0, defender.hp - forecast.damage);
  events.push({ unit: defender, amount: forecast.damage, killed: defender.hp === 0, missed: false });
  for (const victim of splashVictims(attacker, defender, units)) {
    victim.hp = Math.max(0, victim.hp - forecast.splashDamage);
    events.push({ unit: victim, amount: forecast.splashDamage, killed: victim.hp === 0, missed: false, splash: true });
  }
  return events;
}

export function resolveHeal(healer, ally) {
  const forecast = forecastHeal(healer, ally);
  ally.hp = Math.min(ally.maxHp, ally.hp + forecast.damage);
  return [{ unit: ally, amount: forecast.damage, killed: false, missed: false, healed: true }];
}
