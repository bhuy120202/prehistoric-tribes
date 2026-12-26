import { MAPS, TILE_H, TILE_W } from '../config/maps.js';
import { getLevelConfig } from '../config/levels.js';

const FAR = 0xffff;
const MAX_FIELDS = 200;
const maps = new Map();
const routes = new WeakMap();

// Repeatable 0..1 value per tile, scrambled enough that neighbouring rows do not line up
export function hash(i) {
  let h = Math.imul(i + 1, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function getTileMap(levelId) {
  let map = maps.get(levelId);
  if (map) return map;

  const level = getLevelConfig(levelId);
  const lines = MAPS[level.map];
  const cols = lines[0].length;
  const rows = lines.length;
  const tiles = lines.join('');
  map = { levelId, cols, rows, tiles, walk: new Uint8Array(tiles.length), fields: new Map(), scenery: null };
  for (let i = 0; i < tiles.length; i++) {
    const c = i % cols;
    const r = (i - c) / cols;
    const border = c === 0 || r === 0 || c === cols - 1 || r === rows - 1;
    map.walk[i] = border || '~#B'.includes(tiles[i]) ? 0 : 1;
  }
  // Close off pockets nobody can walk to, so every walkable tile is connected to every other
  const reach = distanceField(map, cellAt(map, level.playerSpawn.x, level.playerSpawn.y));
  for (let i = 0; i < tiles.length; i++) {
    if (reach[i] === FAR) map.walk[i] = 0;
  }
  maps.set(levelId, map);
  return map;
}

export function cellAt(map, x, y) {
  const c = Math.max(0, Math.min(map.cols - 1, Math.floor(x / TILE_W)));
  const r = Math.max(0, Math.min(map.rows - 1, Math.floor(y / TILE_H)));
  return r * map.cols + c;
}

export function cellCenter(map, cell) {
  const c = cell % map.cols;
  return { x: (c + 0.5) * TILE_W, y: ((cell - c) / map.cols + 0.5) * TILE_H };
}

export function isWalkable(world, x, y) {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return false;
  const map = getTileMap(world.levelId);
  return map.walk[cellAt(map, x, y)] === 1;
}

function distanceField(map, goal) {
  const { cols, walk } = map;
  const field = new Uint16Array(walk.length).fill(FAR);
  const queue = new Int32Array(walk.length);
  let head = 0;
  let tail = 1;
  queue[0] = goal;
  field[goal] = 0;
  while (head < tail) {
    const cell = queue[head++];
    // The border is never walkable, so neighbours of a walkable cell are always in range
    for (const next of [cell + 1, cell - 1, cell + cols, cell - cols]) {
      if (walk[next] === 1 && field[next] === FAR) {
        field[next] = field[cell] + 1;
        queue[tail++] = next;
      }
    }
  }
  return field;
}

// Terrain never changes, so a field stays valid for the whole level and is shared by every unit going there
function fieldTo(map, goal) {
  let field = map.fields.get(goal);
  if (!field) {
    field = distanceField(map, goal);
    if (map.fields.size >= MAX_FIELDS) map.fields.delete(map.fields.keys().next().value);
    map.fields.set(goal, field);
  }
  return field;
}

function clearLine(map, ax, ay, bx, by) {
  const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 8);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (map.walk[cellAt(map, ax + (bx - ax) * t, ay + (by - ay) * t)] !== 1) return false;
  }
  return true;
}

// The point itself when it is on open ground, otherwise the centre of the closest walkable tile
export function reachablePoint(world, x, y) {
  const map = getTileMap(world.levelId);
  const start = cellAt(map, x, y);
  if (map.walk[start] === 1) return { x, y };
  const c0 = start % map.cols;
  const r0 = (start - c0) / map.cols;
  for (let ring = 1; ring < Math.max(map.cols, map.rows); ring++) {
    let best = null;
    let bestD = Infinity;
    for (let r = Math.max(0, r0 - ring); r <= Math.min(map.rows - 1, r0 + ring); r++) {
      for (let c = Math.max(0, c0 - ring); c <= Math.min(map.cols - 1, c0 + ring); c++) {
        if (map.walk[r * map.cols + c] !== 1) continue;
        const p = cellCenter(map, r * map.cols + c);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    if (best) return best;
  }
  return { x, y };
}

// Where to head right now to get to (x, y) around lakes, cliffs and thickets
export function steer(world, entity, x, y) {
  const map = getTileMap(world.levelId);
  const dest = reachablePoint(world, x, y);
  if (clearLine(map, entity.x, entity.y, dest.x, dest.y)) return dest;

  const goal = cellAt(map, dest.x, dest.y);
  const route = routes.get(entity);
  if (
    route?.goal === goal &&
    Math.hypot(route.x - entity.x, route.y - entity.y) > 8 &&
    clearLine(map, entity.x, entity.y, route.x, route.y)
  ) {
    return route;
  }

  const field = fieldTo(map, goal);
  const from = reachablePoint(world, entity.x, entity.y);
  let cell = cellAt(map, from.x, from.y);
  if (field[cell] === FAR) return dest;
  let point = cellCenter(map, cell);
  for (let i = 0; i < 30 && field[cell] > 0; i++) {
    const nextCell = [cell + 1, cell + map.cols, cell - 1, cell - map.cols].find(
      n => n >= 0 && n < field.length && field[n] === field[cell] - 1
    );
    if (nextCell === undefined) break;
    cell = nextCell;
    const next = cellCenter(map, cell);
    if (i > 0 && !clearLine(map, from.x, from.y, next.x, next.y)) break;
    point = next;
  }
  const fresh = { goal, x: point.x, y: point.y };
  routes.set(entity, fresh);
  return fresh;
}

function thin(points, gap) {
  const kept = [];
  for (const p of points) {
    if (kept.every(k => Math.hypot(k.x - p.x, k.y - p.y) >= gap)) kept.push(p);
  }
  return kept;
}

function cellsOf(map, tile) {
  const found = [];
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === tile) found.push({ cell: i, ...cellCenter(map, i) });
  }
  return found;
}

// Everything on the map that never changes during play. Derived from the tiles, so it is not part of a save.
export function getScenery(levelId) {
  const map = getTileMap(levelId);
  if (map.scenery) return map.scenery;

  const { playerSpawn, enemyCamp } = getLevelConfig(levelId);
  const camps = [enemyCamp.chiefHut, ...enemyCamp.warHuts];
  const jitter = p => ({
    ...p,
    x: Math.round(p.x + (hash(p.cell) - 0.5) * 12),
    y: Math.round(p.y + (hash(p.cell + 7919) - 0.5) * 8),
  });
  const reachable = p => map.walk[p.cell] === 1;
  // Leave the villages room to build
  const outsideCamps = p =>
    Math.hypot(p.x - playerSpawn.x, p.y - playerSpawn.y) >= 170 &&
    camps.every(b => Math.hypot(p.x - b.x, p.y - b.y) >= 110);

  const wood = cellsOf(map, 'T').filter(outsideCamps);
  const stone = cellsOf(map, 'R').filter(outsideCamps);
  const trees = thin(wood.filter(reachable), 44);
  const rocks = thin(stone.filter(reachable), 50);
  const taken = new Set([...trees, ...rocks].map(p => p.cell));
  const spare = list => list.filter(p => !taken.has(p.cell)).map(jitter);

  const world = { levelId, width: map.cols * TILE_W, height: map.rows * TILE_H };
  const fishing = [];
  for (const p of cellsOf(map, 'P')) {
    const shore = reachablePoint(world, p.x, p.y);
    const d = Math.hypot(p.x - shore.x, p.y - shore.y);
    if (d > TILE_W * 4) continue;
    const k = Math.min(1, 28 / Math.max(1, d));
    fishing.push({ x: Math.round(shore.x + (p.x - shore.x) * k), y: Math.round(shore.y + (p.y - shore.y) * k) });
  }

  const meadow = cellsOf(map, 'f').filter(p => reachable(p)).map(jitter);
  const inWater = i => map.tiles[i] === '~';
  map.scenery = {
    trees: trees.map(jitter),
    rocks: rocks.map(jitter),
    berries: thin(cellsOf(map, 'F').filter(p => reachable(p) && outsideCamps(p)), 40).map(jitter),
    fishing,
    flowers: meadow.filter(p => hash(p.cell + 1) < 0.14),
    mushrooms: meadow.filter(p => hash(p.cell + 2) < 0.03),
    pebbles: [...meadow.filter(p => hash(p.cell + 3) < 0.08), ...spare(stone)],
    thickets: [...cellsOf(map, 'B').map(jitter), ...spare(wood)],
    lilies: cellsOf(map, '~').filter(
      p => hash(p.cell + 4) < 0.07 && [1, -1, map.cols, -map.cols].every(o => inWater(p.cell + o))
    ),
    cliffs: thin(cellsOf(map, '#'), 40).map((p, i) => ({
      x: p.x,
      y: p.y,
      variant: i % 3 === 0 ? 'outcrop' : 'ridge',
      flipX: i % 2 === 0,
    })),
  };
  return map.scenery;
}
