// EMBERFALL TACTICS — game orchestration. Owns the state object, the
// player-phase actions (select / move / forecast / strike / heal / wait /
// undo), the animated enemy phase driven by ai.js, win/lose detection,
// the render loop, and the deterministic ?shot=1..4 screenshot scenes.
// Rules maths live in terrain.js/combat.js; painting lives in render.js.

import { BUTTONS, COLS, ROWS, VIEW_H, VIEW_W } from './config.js';
import { effectiveRange, manhattan, reachableTiles, strikeTilesFrom, tileCenterPx, tileKey } from './terrain.js';
import { createAllUnits, isReady, livingUnits, resetUnitForNewRound, unitAtTile, unitById } from './units.js';
import { forecastHeal, forecastStrike, resolveHeal, resolveStrike } from './combat.js';
import { planEnemyTurn } from './ai.js';
import { isMuted, playSound, setMuted, unlockAudio } from './audio.js';
import { attachInput } from './input.js';
import { drawScene } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const statusLine = document.getElementById('status');

const query = new URLSearchParams(window.location.search);
const shotMode = query.get('shot');
const seed = Number(query.get('seed') || 1);

// Deterministic RNG (mulberry32) so ?seed= pins combat rolls and snowfall.
function makeRng(startSeed) {
  let value = startSeed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const roll = makeRng(shotMode ? seed * 7919 : (Date.now() % 2147483647) + seed);

const state = {
  screen: 'title', // title | battle | victory | defeat
  paused: false,
  muted: false,
  round: 1,
  phase: 'player', // player | enemy
  units: createAllUnits(),
  selectedId: null,
  activeEnemyId: null,
  moveTiles: null,
  attackTiles: [],
  healTiles: [],
  hoverTile: null,
  hoverPath: null,
  hoverButton: null,
  cursor: { x: 3, y: 3 },
  forecast: null, // { attacker, target, forecast }
  undoInfo: null, // { unitId, fromX, fromY }
  undoAvailable: false,
  busy: false, // an animation sequence is running; input waits
  banner: null,
  message: '',
  floaters: [],
  particles: [],
  projectiles: [],
  snow: [],
  stats: { kills: 0, damageDealt: 0, healed: 0 },
  stars: 0,
  shake: 0,
  time: 0,
};

function seedSnowfall() {
  const snowRng = makeRng(seed * 104729 + 17);
  state.snow = Array.from({ length: 130 }, () => ({
    x: snowRng() * VIEW_W,
    y: snowRng() * VIEW_H,
    r: 1 + snowRng() * 2.4,
    speed: 22 + snowRng() * 46,
    drift: snowRng() * Math.PI * 2,
    alpha: 0.35 + snowRng() * 0.6,
  }));
}
seedSnowfall();

function announce(text) {
  state.message = text;
  if (statusLine) statusLine.textContent = text;
}

function showBanner(text, sub, life = 1.7) {
  state.banner = { text, sub, t: 0, life };
}

function sleep(ms) {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const tick = () => {
      if (state.paused) {
        setTimeout(tick, 90);
        return;
      }
      if (performance.now() - startedAt >= ms) resolve();
      else setTimeout(tick, 16);
    };
    tick();
  });
}

// ------------------------------------------------------------- fx helpers

function spawnBurst(px, py, colors, count = 16, speed = 130) {
  for (let i = 0; i < count; i++) {
    const angle = roll() * Math.PI * 2;
    const velocity = (0.35 + roll() * 0.85) * speed;
    state.particles.push({
      x: px, y: py - 24,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - 55,
      r: 1.8 + roll() * 3.2,
      color: colors[Math.floor(roll() * colors.length)],
      t: 0,
      life: 0.5 + roll() * 0.55,
    });
  }
}

function addFloater(unit, text, color, big = false) {
  state.floaters.push({ x: unit.px, y: unit.py - 58, text, color, big, t: 0, life: 1.25 });
}

// ---------------------------------------------------------- selection flow

function refreshHighlights() {
  const unit = unitById(state.units, state.selectedId);
  state.moveTiles = null;
  state.attackTiles = [];
  state.healTiles = [];
  state.hoverPath = null;
  if (!unit || unit.hp <= 0 || unit.team !== 'player' || unit.hasActed || state.phase !== 'player') return;
  if (!unit.hasMoved) state.moveTiles = reachableTiles(unit, state.units);
  const range = effectiveRange(unit);
  state.attackTiles = strikeTilesFrom(unit.x, unit.y, range)
    .filter((tile) => {
      const occupant = unitAtTile(state.units, tile.x, tile.y);
      return !occupant || occupant.team === 'enemy';
    });
  if (unit.kind === 'healer') {
    state.healTiles = livingUnits(state.units, 'player')
      .filter((ally) => ally.id !== unit.id && ally.hp < ally.maxHp
        && manhattan(unit.x, unit.y, ally.x, ally.y) <= range)
      .map((ally) => ({ x: ally.x, y: ally.y }));
  }
}

function selectUnit(unit, { silent = false } = {}) {
  state.selectedId = unit ? unit.id : null;
  state.forecast = null;
  if (unit) {
    state.cursor = { x: unit.x, y: unit.y };
    if (!silent) playSound('select');
    announce(unit.hasMoved
      ? `${unit.name} moved — strike a red tile, heal, or WAIT.`
      : `${unit.name} ready — blue tiles move, red tiles strike.`);
  }
  refreshHighlights();
}

function selectNextReadyUnit() {
  const ready = livingUnits(state.units, 'player').filter(isReady);
  if (ready.length === 0) {
    announce('All keepers finished — press END TURN (Space).');
    return;
  }
  const currentIndex = ready.findIndex((unit) => unit.id === state.selectedId);
  selectUnit(ready[(currentIndex + 1) % ready.length]);
}

async function animateMoveAlongPath(unit, path) {
  for (const step of path) {
    const from = { px: unit.px, py: unit.py };
    const to = tileCenterPx(step.x, step.y);
    const startedAt = performance.now();
    const duration = 135;
    await new Promise((resolve) => {
      const tick = () => {
        if (state.paused) {
          setTimeout(tick, 60);
          return;
        }
        const k = Math.min(1, (performance.now() - startedAt) / duration);
        unit.px = from.px + (to.px - from.px) * k;
        unit.py = from.py + (to.py - from.py) * k - Math.sin(k * Math.PI) * 5;
        if (k >= 1) resolve();
        else requestAnimationFrame(tick);
      };
      tick();
    });
    unit.x = step.x;
    unit.y = step.y;
    unit.px = to.px;
    unit.py = to.py;
    playSound('step');
  }
}

async function moveSelectedUnitTo(tile) {
  const unit = unitById(state.units, state.selectedId);
  const entry = state.moveTiles?.get(tileKey(tile.x, tile.y));
  if (!unit || !entry) return;
  state.busy = true;
  state.undoInfo = { unitId: unit.id, fromX: unit.x, fromY: unit.y };
  state.undoAvailable = true;
  state.moveTiles = null;
  state.attackTiles = [];
  state.healTiles = [];
  state.hoverPath = null;
  await animateMoveAlongPath(unit, entry.path);
  unit.hasMoved = true;
  state.busy = false;
  state.cursor = { x: unit.x, y: unit.y };
  refreshHighlights();
  const targets = livingUnits(state.units, 'enemy')
    .filter((enemy) => manhattan(unit.x, unit.y, enemy.x, enemy.y) <= effectiveRange(unit));
  announce(targets.length > 0
    ? `${unit.name} in position — click a shadow in the red zone to strike!`
    : `${unit.name} moved. No target in range — WAIT, UNDO, or pick another keeper.`);
}

function undoLastMove() {
  if (!state.undoAvailable || !state.undoInfo || state.busy || state.forecast) return;
  const unit = unitById(state.units, state.undoInfo.unitId);
  if (!unit || unit.hasActed) return;
  unit.x = state.undoInfo.fromX;
  unit.y = state.undoInfo.fromY;
  const { px, py } = tileCenterPx(unit.x, unit.y);
  unit.px = px;
  unit.py = py;
  unit.hasMoved = false;
  state.undoAvailable = false;
  state.undoInfo = null;
  playSound('select');
  selectUnit(unit, { silent: true });
  announce(`${unit.name} steps back. Choose a better tile.`);
}

function openForecast(attacker, target) {
  const healing = attacker.kind === 'healer' && target.team === 'player';
  state.forecast = {
    attacker,
    target,
    forecast: healing ? forecastHeal(attacker, target) : forecastStrike(attacker, target),
  };
  state.hoverPath = null;
  playSound('select');
  announce(healing
    ? `Heal ${target.name} for ${state.forecast.forecast.damage} HP?`
    : `${attacker.name} → ${target.name}: ${state.forecast.forecast.damage} damage, ${state.forecast.forecast.hitChance}% to hit.`);
}

// ------------------------------------------------------------ strike flow

const RANGED_KINDS = new Set(['archer', 'mage', 'frost']);

async function animateAttack(attacker, target) {
  if (RANGED_KINDS.has(attacker.kind)) {
    const projectile = {
      kind: attacker.kind === 'mage' ? 'fire' : attacker.kind === 'frost' ? 'ice' : 'arrow',
      fromX: attacker.px + (target.px > attacker.px ? 20 : -20),
      fromY: attacker.py - 34,
      toX: target.px,
      toY: target.py - 26,
      t: 0,
      duration: 0.42,
    };
    state.projectiles.push(projectile);
    playSound(projectile.kind === 'fire' ? 'fire' : projectile.kind === 'ice' ? 'ice' : 'arrow');
    await sleep(430);
    state.projectiles = state.projectiles.filter((entry) => entry !== projectile);
  } else {
    attacker.lungeDx = Math.sign(target.px - attacker.px) || 1;
    attacker.lungeDy = Math.sign(target.py - attacker.py) * 0.6;
    attacker.lungeT = 0.32;
    playSound('sword');
    await sleep(300);
  }
}

function presentStrikeEvents(attacker, events) {
  for (const event of events) {
    const victim = event.unit;
    if (event.missed) {
      addFloater(victim, 'MISS', '#c8d8f2');
      playSound('miss');
      continue;
    }
    if (event.healed) {
      addFloater(victim, `+${event.amount} HP`, '#7df0b0', true);
      spawnBurst(victim.px, victim.py, ['#7df0b0', '#ffd166', '#ffffff'], 18, 95);
      continue;
    }
    victim.flashT = 0.28;
    addFloater(victim, `-${event.amount}`, event.killed ? '#ff6a5a' : '#ffd166', event.killed || event.amount >= 10);
    spawnBurst(
      victim.px, victim.py,
      attacker.team === 'player' ? ['#ffd166', '#ff8a3c', '#fff3cf'] : ['#8fe3ff', '#cfeaff', '#ffffff'],
      event.killed ? 30 : 16,
      event.killed ? 175 : 125,
    );
    if (attacker.team === 'player') {
      state.stats.damageDealt += event.amount;
      if (event.killed) state.stats.kills += 1;
    }
    if (event.killed) {
      playSound('death');
      state.shake = Math.max(state.shake, 0.55);
      announce(attacker.team === 'player'
        ? `${victim.name} shatters into frost! ${livingUnits(state.units, 'enemy').length} shadows remain.`
        : `${victim.name} has fallen! The lantern dims…`);
    } else {
      playSound('hurt');
    }
  }
}

function checkBattleEnd() {
  if (livingUnits(state.units, 'enemy').length === 0) {
    state.screen = 'victory';
    const survivors = livingUnits(state.units, 'player').length;
    state.stars = survivors === 4 && state.round <= 7 ? 3 : survivors >= 3 ? 2 : 1;
    state.selectedId = null;
    state.forecast = null;
    playSound('victory');
    for (let i = 0; i < 5; i++) {
      spawnBurst(300 + i * 170, 300, ['#ffd166', '#ff8a3c', '#7df0b0', '#8fe3ff'], 22, 165);
    }
    announce('Victory! Every frost-shadow is banished.');
    return true;
  }
  if (livingUnits(state.units, 'player').length === 0) {
    state.screen = 'defeat';
    state.selectedId = null;
    state.forecast = null;
    playSound('defeat');
    announce('Defeat — all four lanterns have gone out.');
    return true;
  }
  return false;
}

async function confirmForecast() {
  if (!state.forecast || state.busy) return;
  const { attacker, target, forecast } = state.forecast;
  state.forecast = null;
  state.busy = true;
  if (forecast.kind === 'heal') {
    playSound('heal');
    const events = resolveHeal(attacker, target);
    state.stats.healed += events[0].amount;
    presentStrikeEvents(attacker, events);
    announce(`${attacker.name} mends ${target.name} (+${events[0].amount} HP).`);
    await sleep(480);
  } else {
    await animateAttack(attacker, target);
    const events = resolveStrike(attacker, target, state.units, roll);
    presentStrikeEvents(attacker, events);
    if (attacker.kind === 'mage' && !events[0].missed) state.shake = Math.max(state.shake, 0.4);
    await sleep(520);
  }
  attacker.hasActed = true;
  attacker.hasMoved = true;
  if (state.undoInfo?.unitId === attacker.id) {
    state.undoAvailable = false;
    state.undoInfo = null;
  }
  state.busy = false;
  if (checkBattleEnd()) return;
  const ready = livingUnits(state.units, 'player').filter(isReady);
  if (ready.length > 0) selectUnit(ready[0], { silent: true });
  else {
    state.selectedId = null;
    refreshHighlights();
    announce('All keepers finished — press END TURN (Space) and brace for the shadows.');
  }
}

function waitSelectedUnit() {
  const unit = unitById(state.units, state.selectedId);
  if (!unit || !isReady(unit) || state.busy || state.forecast) return;
  unit.hasActed = true;
  unit.hasMoved = true;
  if (state.undoInfo?.unitId === unit.id) {
    state.undoAvailable = false;
    state.undoInfo = null;
  }
  playSound('select');
  announce(`${unit.name} holds position, lantern raised.`);
  const ready = livingUnits(state.units, 'player').filter(isReady);
  if (ready.length > 0) selectUnit(ready[0], { silent: true });
  else {
    state.selectedId = null;
    refreshHighlights();
    announce('All keepers finished — press END TURN (Space).');
  }
}

// ------------------------------------------------------------- enemy phase

async function runEnemyPhase() {
  state.phase = 'enemy';
  state.selectedId = null;
  state.forecast = null;
  state.undoAvailable = false;
  state.undoInfo = null;
  refreshHighlights();
  playSound('enemyHorn');
  showBanner('❄ ENEMY PHASE', 'The frost-shadows hunt your weakest keeper…');
  announce('Enemy phase — the shadows move!');
  await sleep(1150);
  state.banner = null;

  const order = livingUnits(state.units, 'enemy')
    .sort((a, b) => b.spd - a.spd);
  for (const enemy of order) {
    if (enemy.hp <= 0 || state.screen !== 'battle') continue;
    state.activeEnemyId = enemy.id;
    await sleep(260);
    const plan = planEnemyTurn(enemy, state.units);
    if (plan.path.length > 0) await animateMoveAlongPath(enemy, plan.path);
    if (plan.target && plan.target.hp > 0) {
      announce(`${enemy.name} strikes ${plan.target.name}!`);
      await animateAttack(enemy, plan.target);
      const events = resolveStrike(enemy, plan.target, state.units, roll);
      presentStrikeEvents(enemy, events);
      await sleep(560);
      if (checkBattleEnd()) {
        state.activeEnemyId = null;
        state.busy = false;
        return;
      }
    } else {
      announce(`${enemy.name} creeps closer through the snow…`);
      await sleep(300);
    }
  }

  state.activeEnemyId = null;
  state.round += 1;
  state.phase = 'player';
  for (const unit of livingUnits(state.units, 'player')) resetUnitForNewRound(unit);
  state.busy = false;
  playSound('turnHorn');
  showBanner(`🏮 ROUND ${state.round}`, 'Your move, keeper of lanterns.');
  announce(`Round ${state.round} — ${livingUnits(state.units, 'enemy').length} shadows remain.`);
  const ready = livingUnits(state.units, 'player').filter(isReady);
  if (ready.length > 0) selectUnit(ready[0], { silent: true });
  await sleep(900);
  if (state.banner?.text.startsWith('🏮')) state.banner = null;
}

function endPlayerTurn() {
  if (state.screen !== 'battle' || state.phase !== 'player' || state.busy || state.paused) return;
  state.busy = true;
  runEnemyPhase();
}

// ------------------------------------------------------------ game control

function startBattle() {
  state.screen = 'battle';
  state.paused = false;
  state.round = 1;
  state.phase = 'player';
  state.units = createAllUnits();
  state.forecast = null;
  state.undoAvailable = false;
  state.undoInfo = null;
  state.activeEnemyId = null;
  state.busy = false;
  state.floaters = [];
  state.particles = [];
  state.projectiles = [];
  state.stats = { kills: 0, damageDealt: 0, healed: 0 };
  state.stars = 0;
  playSound('turnHorn');
  showBanner('🏮 DEFEND THE VILLAGE', 'Banish all 6 frost-shadows!');
  announce('Bram is ready — click a blue tile to move toward the bridge.');
  selectUnit(unitById(state.units, 'bram'), { silent: true });
}

function toggleMute() {
  state.muted = !state.muted;
  setMuted(state.muted);
  announce(state.muted ? 'Sound off.' : 'Sound on.');
}

function togglePause() {
  if (state.screen !== 'battle') return;
  state.paused = !state.paused;
  announce(state.paused ? 'Paused.' : 'Resumed.');
}

// ------------------------------------------------------------------- input

function handleTileClick(x, y) {
  unlockAudio();
  if (state.screen !== 'battle' || state.paused || state.busy || state.phase !== 'player') return;
  if (state.forecast) return; // forecast is modal: STRIKE / CANCEL / Enter / Esc
  state.cursor = { x, y };
  const clicked = unitAtTile(state.units, x, y);
  const selected = unitById(state.units, state.selectedId);

  // A healer mends any wounded ally in range, even one who already acted.
  if (clicked && clicked.team === 'player' && selected && isReady(selected)
    && selected.kind === 'healer' && clicked.id !== selected.id
    && clicked.hp < clicked.maxHp
    && manhattan(selected.x, selected.y, clicked.x, clicked.y) <= effectiveRange(selected)) {
    openForecast(selected, clicked);
    return;
  }
  if (clicked && clicked.team === 'player' && isReady(clicked)) {
    selectUnit(clicked);
    return;
  }
  if (selected && isReady(selected)) {
    if (clicked && clicked.team === 'enemy'
      && manhattan(selected.x, selected.y, clicked.x, clicked.y) <= effectiveRange(selected)
      && manhattan(selected.x, selected.y, clicked.x, clicked.y) >= 1) {
      openForecast(selected, clicked);
      return;
    }
    if (state.moveTiles?.has(tileKey(x, y))) {
      moveSelectedUnitTo({ x, y });
      return;
    }
  }
  if (clicked) {
    announce(clicked.team === 'enemy'
      ? `${clicked.name}: HP ${clicked.hp}/${clicked.maxHp} · MOV ${clicked.mov} · RNG ${clicked.rng} · ATK ${clicked.atk}. ${clicked.blurb}`
      : `${clicked.name} has finished this round.`);
    return;
  }
  if (selected) announce('That tile is out of reach — blue tiles are moves, red tiles are strikes.');
}

function handleButton(name) {
  unlockAudio();
  switch (name) {
    case 'startBattle':
    case 'playAgain':
      startBattle();
      break;
    case 'endTurn':
      endPlayerTurn();
      break;
    case 'undoMove':
      undoLastMove();
      break;
    case 'waitUnit':
      waitSelectedUnit();
      break;
    case 'pauseGame':
    case 'resumeGame':
      togglePause();
      break;
    case 'muteSound':
      toggleMute();
      break;
    case 'confirmAttack':
      confirmForecast();
      break;
    case 'cancelAttack':
      state.forecast = null;
      refreshHighlights();
      announce('Strike cancelled — reposition or pick another target.');
      break;
    default:
      break;
  }
}

function handleKey(action) {
  unlockAudio();
  if (action === 'mute') {
    toggleMute();
    return;
  }
  if (state.screen === 'title') {
    if (action === 'confirm' || action === 'endTurn') startBattle();
    return;
  }
  if (state.screen === 'victory' || state.screen === 'defeat') {
    if (action === 'confirm' || action === 'endTurn') startBattle();
    return;
  }
  if (action === 'pause') {
    togglePause();
    return;
  }
  if (state.paused) {
    if (action === 'cancel' || action === 'confirm') togglePause();
    return;
  }
  switch (action) {
    case 'nextUnit':
      if (state.phase === 'player' && !state.busy && !state.forecast) selectNextReadyUnit();
      break;
    case 'confirm':
      if (state.forecast) confirmForecast();
      else handleTileClick(state.cursor.x, state.cursor.y);
      break;
    case 'cancel':
      if (state.forecast) handleButton('cancelAttack');
      else if (state.selectedId) {
        state.selectedId = null;
        refreshHighlights();
        announce('Selection cleared. Click a keeper or press Tab.');
      } else togglePause();
      break;
    case 'endTurn':
      if (!state.forecast) endPlayerTurn();
      break;
    case 'undo':
      undoLastMove();
      break;
    case 'cursorLeft':
    case 'cursorRight':
    case 'cursorUp':
    case 'cursorDown': {
      const dx = action === 'cursorLeft' ? -1 : action === 'cursorRight' ? 1 : 0;
      const dy = action === 'cursorUp' ? -1 : action === 'cursorDown' ? 1 : 0;
      state.cursor = {
        x: Math.max(0, Math.min(COLS - 1, state.cursor.x + dx)),
        y: Math.max(0, Math.min(ROWS - 1, state.cursor.y + dy)),
      };
      handleHover(-1, -1, { ...state.cursor }, null);
      break;
    }
    default:
      break;
  }
}

function handleHover(px, py, tile, button) {
  void px;
  void py;
  state.hoverButton = button;
  state.hoverTile = tile;
  state.hoverPath = null;
  if (tile && state.moveTiles?.has(tileKey(tile.x, tile.y))) {
    state.hoverPath = state.moveTiles.get(tileKey(tile.x, tile.y)).path;
  }
  canvas.style.cursor = button ? 'pointer' : 'default';
}

function activeButtons() {
  if (state.screen === 'title') return [{ name: 'startBattle', rect: BUTTONS.startBattle }];
  if (state.screen === 'victory' || state.screen === 'defeat') return [{ name: 'playAgain', rect: BUTTONS.playAgain }];
  if (state.paused) return [{ name: 'resumeGame', rect: BUTTONS.resumeGame }];
  if (state.forecast) {
    return [
      { name: 'confirmAttack', rect: BUTTONS.confirmAttack },
      { name: 'cancelAttack', rect: BUTTONS.cancelAttack },
    ];
  }
  return [
    { name: 'waitUnit', rect: BUTTONS.waitUnit },
    { name: 'pauseGame', rect: BUTTONS.pauseGame },
    { name: 'muteSound', rect: BUTTONS.muteSound },
    { name: 'endTurn', rect: BUTTONS.endTurn },
    { name: 'undoMove', rect: BUTTONS.undoMove },
  ];
}

attachInput(canvas, {
  getActiveButtons: activeButtons,
  onTileClick: handleTileClick,
  onButton: handleButton,
  onHover: handleHover,
  onKey: handleKey,
  onOutsideClick: () => {},
});

// ------------------------------------------------------- screenshot scenes
// ?shot=1..4&seed=1 arranges a real, playable game state (same units,
// same rules) into the four moments the dossier screenshots show, then
// freezes the clock so the render is deterministic.

function placeUnit(id, x, y, hp) {
  const unit = unitById(state.units, id);
  unit.x = x;
  unit.y = y;
  if (hp !== undefined) unit.hp = hp;
  const { px, py } = tileCenterPx(x, y);
  unit.px = px;
  unit.py = py;
  return unit;
}

function arrangeShotScene(which) {
  state.screen = 'battle';
  state.time = 2.35;
  if (which === '1') {
    // Opening advance: Bram selected at the bridge approach, blue move
    // tiles + red strike zone + dotted path all visible.
    placeUnit('bram', 4, 3);
    placeUnit('sinta', 3, 2);
    placeUnit('raka', 3, 4);
    placeUnit('laras', 2, 4);
    placeUnit('shade2', 6, 3);
    state.round = 1;
    selectUnit(unitById(state.units, 'bram'), { silent: true });
    state.hoverTile = { x: 5, y: 3 };
    state.hoverPath = [{ x: 5, y: 3 }];
    announce('Bram ready — blue tiles move, red tiles strike. The bridge is the chokepoint!');
  } else if (which === '2') {
    // Ember strike moment: forecast open, fireball mid-flight, damage
    // number floating over the wounded shade.
    placeUnit('bram', 4, 3, 30);
    placeUnit('sinta', 3, 2);
    placeUnit('raka', 4, 4);
    placeUnit('laras', 2, 5);
    placeUnit('shade1', 7, 2, 12);
    const shade = placeUnit('shade2', 6, 4, 6);
    state.round = 2;
    state.stats = { kills: 0, damageDealt: 23, healed: 0 };
    selectUnit(unitById(state.units, 'raka'), { silent: true });
    openForecast(unitById(state.units, 'raka'), shade);
    state.projectiles.push({
      kind: 'fire',
      fromX: unitById(state.units, 'raka').px + 23,
      fromY: unitById(state.units, 'raka').py - 60,
      toX: shade.px,
      toY: shade.py - 26,
      t: 0.24,
      duration: 0.42,
    });
    shade.flashT = 0.22;
    addFloater(shade, '-12', '#ff6a5a', true);
    state.floaters[0].t = 0.32;
    spawnBurst(shade.px, shade.py, ['#ffd166', '#ff8a3c', '#fff3cf'], 18, 130);
    for (const particle of state.particles) particle.t = particle.life * 0.35;
    announce('Raka → Gloom Shade: 12 damage, 92% to hit. LETHAL!');
  } else if (which === '3') {
    // Mid-battle enemy phase: wounded keepers, two shadows already
    // banished, the brute bearing down on the bridge.
    placeUnit('bram', 5, 3, 19);
    placeUnit('sinta', 4, 2, 14);
    placeUnit('raka', 4, 5, 11);
    placeUnit('laras', 3, 4, 24);
    placeUnit('shade1', 7, 2, 0);
    placeUnit('shade2', 6, 4, 9);
    placeUnit('shade3', 6, 5, 13);
    placeUnit('frost1', 7, 1, 14);
    placeUnit('frost2', 8, 6, 0);
    placeUnit('brute', 6, 3, 27);
    state.round = 4;
    state.phase = 'enemy';
    state.activeEnemyId = 'brute';
    state.selectedId = null;
    state.stats = { kills: 2, damageDealt: 54, healed: 10 };
    showBanner('❄ ENEMY PHASE', 'The Rime Brute hunts your weakest keeper…', 99);
    state.banner.t = 30;
    const sinta = unitById(state.units, 'sinta');
    addFloater(sinta, '-8', '#8fe3ff', true);
    state.floaters[0].t = 0.3;
    spawnBurst(sinta.px, sinta.py, ['#8fe3ff', '#cfeaff', '#ffffff'], 14, 110);
    for (const particle of state.particles) particle.t = particle.life * 0.4;
    announce('Round 4 — two shadows banished, but Raka is hurt. Laras, get ready to heal!');
  } else if (which === '4') {
    // Victory: all shadows banished, keepers standing on the bridge.
    placeUnit('bram', 6, 3, 21);
    placeUnit('sinta', 5, 2, 14);
    placeUnit('raka', 5, 4, 11);
    placeUnit('laras', 4, 4, 24);
    for (const id of ['shade1', 'shade2', 'shade3', 'frost1', 'frost2', 'brute']) {
      const enemy = unitById(state.units, id);
      enemy.hp = 0;
    }
    state.round = 5;
    state.stats = { kills: 6, damageDealt: 97, healed: 20 };
    state.stars = 3;
    state.screen = 'victory';
    state.selectedId = null;
    for (let i = 0; i < 5; i++) {
      spawnBurst(280 + i * 180, 280, ['#ffd166', '#ff8a3c', '#7df0b0', '#8fe3ff'], 20, 160);
    }
    for (const particle of state.particles) particle.t = particle.life * 0.3;
    announce('Victory! Every frost-shadow is banished.');
  }
  refreshHighlights();
  if (which === '1') {
    // refreshHighlights cleared the hover path; restore the staged one.
    state.hoverTile = { x: 5, y: 3 };
    state.hoverPath = [{ x: 5, y: 3 }];
  }
}

// -------------------------------------------------------------- render loop

let lastTimestamp = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  if (!shotMode && !state.paused) {
    state.time += dt;
    for (const flake of state.snow) {
      flake.y += flake.speed * dt;
      flake.x += Math.sin(state.time * 0.9 + flake.drift) * 14 * dt;
      if (flake.y > VIEW_H + 4) {
        flake.y = -4;
        flake.x = roll() * VIEW_W;
      }
    }
    for (const particle of state.particles) {
      particle.t += dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 260 * dt;
    }
    state.particles = state.particles.filter((particle) => particle.t < particle.life);
    for (const floater of state.floaters) floater.t += dt;
    state.floaters = state.floaters.filter((floater) => floater.t < floater.life);
    for (const projectile of state.projectiles) projectile.t += dt;
    if (state.banner) state.banner.t += dt;
    for (const unit of state.units) {
      if (unit.flashT > 0) unit.flashT -= dt;
      if (unit.lungeT > 0) unit.lungeT -= dt;
    }
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 1.6);
  }
  drawScene(ctx, state);
  requestAnimationFrame(frame);
}

if (shotMode) arrangeShotScene(shotMode);
else announce('Defend the snowy village — click DEFEND THE VILLAGE to begin.');
requestAnimationFrame(frame);

// Read-only snapshot for automated play-testing: the test clicks real
// pixels; this only lets it see the board the way a player would.
window.__ember = {
  snapshot() {
    const selected = unitById(state.units, state.selectedId);
    return {
      screen: state.screen,
      phase: state.phase,
      round: state.round,
      busy: state.busy,
      paused: state.paused,
      forecastOpen: Boolean(state.forecast),
      selectedId: state.selectedId,
      undoAvailable: state.undoAvailable,
      message: state.message,
      units: state.units.map((unit) => ({
        id: unit.id, kind: unit.kind, team: unit.team, x: unit.x, y: unit.y,
        hp: unit.hp, maxHp: unit.maxHp, mov: unit.mov, rng: unit.rng,
        hasMoved: unit.hasMoved, hasActed: unit.hasActed,
      })),
      moveTiles: state.moveTiles ? [...state.moveTiles.keys()] : [],
      strikeTargetIds: selected
        ? livingUnits(state.units, 'enemy')
          .filter((enemy) => {
            const distance = manhattan(selected.x, selected.y, enemy.x, enemy.y);
            return distance >= 1 && distance <= effectiveRange(selected);
          })
          .map((enemy) => enemy.id)
        : [],
      healTargetIds: selected && selected.kind === 'healer'
        ? livingUnits(state.units, 'player')
          .filter((ally) => ally.id !== selected.id && ally.hp < ally.maxHp
            && manhattan(selected.x, selected.y, ally.x, ally.y) <= effectiveRange(selected))
          .map((ally) => ally.id)
        : [],
    };
  },
  tileCenter: tileCenterPx,
  isMuted,
};
