// EMBERFALL TACTICS — shared constants: board geometry, terrain legend,
// unit roster definitions and UI button rectangles. Pure data, no logic.

export const VIEW_W = 1280;
export const VIEW_H = 720;

export const COLS = 10;
export const ROWS = 8;
export const TILE_W = 84;
export const TILE_H = 72;
export const BOARD_X = 16;
export const BOARD_Y = 64;
export const PANEL_X = 872;
export const PANEL_W = 392;

// Terrain codes used by the map rows below.
//   . snowfield   F pine forest   R frozen river   B wooden bridge
//   ^ high rock   H village house T watchtower
export const MAP_ROWS = [
  'F..^..F..T',
  '..H..R..H.',
  'F...^RF...',
  '..F..B.^F.',
  '.^...R..F.',
  'F..H.R.^..',
  '..F..R..H.',
  '...^F..F..',
];

export const TERRAIN = {
  '.': { name: 'Snowfield', moveCost: 1, defense: 0, hitPenalty: 0, rangeBonus: 0, blocked: false },
  F: { name: 'Pine Forest', moveCost: 2, defense: 2, hitPenalty: 15, rangeBonus: 0, blocked: false },
  R: { name: 'Frozen River', moveCost: 3, defense: 0, hitPenalty: 0, rangeBonus: 0, blocked: false },
  B: { name: 'Bridge', moveCost: 1, defense: 0, hitPenalty: 0, rangeBonus: 0, blocked: false },
  '^': { name: 'High Rock', moveCost: 2, defense: 1, hitPenalty: 0, rangeBonus: 1, blocked: false },
  H: { name: 'Village House', moveCost: 99, defense: 0, hitPenalty: 0, rangeBonus: 0, blocked: true },
  T: { name: 'Watchtower', moveCost: 99, defense: 0, hitPenalty: 0, rangeBonus: 0, blocked: true },
};

// The four lantern-keepers the player commands. `kind` selects the sprite
// painter and the special rule: splash (ember mage) or heal (healer).
export const PLAYER_ROSTER = [
  { id: 'bram', name: 'Bram', title: 'Lantern Knight', kind: 'knight', x: 3, y: 3, hp: 36, mov: 4, rng: 1, atk: 12, def: 3, spd: 6, blurb: 'Melee wall. Holds the bridge.' },
  { id: 'sinta', name: 'Sinta', title: 'Archer', kind: 'archer', x: 2, y: 2, hp: 24, mov: 4, rng: 3, atk: 10, def: 2, spd: 9, blurb: 'Long bow. Range 3.' },
  { id: 'raka', name: 'Raka', title: 'Ember Mage', kind: 'mage', x: 2, y: 5, hp: 22, mov: 3, rng: 2, atk: 12, def: 1, spd: 5, blurb: 'Fire splash hits neighbours.' },
  { id: 'laras', name: 'Laras', title: 'Lantern Healer', kind: 'healer', x: 1, y: 4, hp: 24, mov: 4, rng: 2, atk: 5, def: 2, spd: 8, blurb: 'Heals allies for 10 HP.' },
];

// The frost-shadow warband: fast shades, frost archers and one brute.
export const ENEMY_ROSTER = [
  { id: 'shade1', name: 'Gloom Shade', title: 'Fast Melee', kind: 'shade', x: 7, y: 2, hp: 15, mov: 5, rng: 1, atk: 6, def: 0, spd: 10, blurb: 'Quick claws, thin shadow.' },
  { id: 'shade2', name: 'Gloom Shade', title: 'Fast Melee', kind: 'shade', x: 7, y: 4, hp: 15, mov: 5, rng: 1, atk: 6, def: 0, spd: 10, blurb: 'Quick claws, thin shadow.' },
  { id: 'shade3', name: 'Gloom Shade', title: 'Fast Melee', kind: 'shade', x: 7, y: 5, hp: 15, mov: 5, rng: 1, atk: 6, def: 0, spd: 10, blurb: 'Quick claws, thin shadow.' },
  { id: 'frost1', name: 'Frost Archer', title: 'Ice Shooter', kind: 'frost', x: 8, y: 1, hp: 14, mov: 4, rng: 3, atk: 6, def: 0, spd: 7, blurb: 'Ice shards from afar.' },
  { id: 'frost2', name: 'Frost Archer', title: 'Ice Shooter', kind: 'frost', x: 8, y: 6, hp: 14, mov: 4, rng: 3, atk: 6, def: 0, spd: 7, blurb: 'Ice shards from afar.' },
  { id: 'brute', name: 'Rime Brute', title: 'Heavy Melee', kind: 'brute', x: 8, y: 3, hp: 34, mov: 3, rng: 1, atk: 10, def: 2, spd: 3, blurb: 'Slow mountain of ice.' },
];

export const HEAL_AMOUNT = 10;
export const BASE_HIT_CHANCE = 92;

// Clickable rectangles, shared by the renderer (which paints them) and the
// input handler (which hit-tests them), so the two can never drift apart.
export const BUTTONS = {
  startBattle: { x: 440, y: 512, w: 400, h: 68, label: '▶  DEFEND THE VILLAGE' },
  endTurn: { x: 888, y: 548, w: 232, h: 56, label: 'END TURN  »' },
  undoMove: { x: 1132, y: 548, w: 116, h: 56, label: 'UNDO' },
  waitUnit: { x: 888, y: 488, w: 116, h: 48, label: 'WAIT' },
  pauseGame: { x: 1016, y: 488, w: 116, h: 48, label: 'PAUSE' },
  muteSound: { x: 1144, y: 488, w: 104, h: 48, label: 'SOUND' },
  confirmAttack: { x: 888, y: 428, w: 176, h: 46, label: '⚔ STRIKE!' },
  cancelAttack: { x: 1076, y: 428, w: 172, h: 46, label: 'CANCEL' },
  playAgain: { x: 440, y: 548, w: 400, h: 64, label: '↻  PLAY AGAIN' },
  resumeGame: { x: 490, y: 400, w: 300, h: 60, label: 'RESUME' },
};

export const COLORS = {
  ink: '#0d1526',
  panel: 'rgba(13,22,42,0.92)',
  panelEdge: '#c9963c',
  gold: '#f2b64f',
  parchment: '#f5e6c8',
  mutedText: '#a9bcd8',
  moveBlue: 'rgba(28,104,255,0.52)',
  moveBlueEdge: '#1e6eff',
  attackRed: 'rgba(255,56,48,0.50)',
  attackRedEdge: '#e82e24',
  healGreen: 'rgba(80,230,150,0.40)',
  healGreenEdge: '#7df0b0',
  playerRing: '#ffb84d',
  enemyRing: '#6fd8ff',
};
