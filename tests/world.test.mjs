import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_SPECS, UNIT_SPECS, WEAPON_SPECS, VI_STRINGS } from '../src/config/constants.js';
import { LEVELS, getLevelConfig } from '../src/config/levels.js';
import { MAPS, TILE_H, TILE_W } from '../src/config/maps.js';
import { cellCenter, getScenery, getTileMap, reachablePoint, steer } from '../src/engine/tilemap.js';
import { createWorld, isWalkable, getEntityById, pushEvent } from '../src/engine/world.js';

test('constants define all 12 buildings, roles, weapons, and Vietnamese labels', () => {
  for (const key of [
    'chief_hut',
    'hut',
    'store',
    'kitchen',
    'armoury',
    'gym',
    'range',
    'disco',
    'sanctuary',
    'tower',
    'pia',
    'nursery',
  ]) {
    assert.ok(BUILDING_SPECS[key], `missing building ${key}`);
    assert.ok(BUILDING_SPECS[key].nameVi.length > 0);
  }
  assert.equal(BUILDING_SPECS.chief_hut.maxHp, 500);
  assert.equal(BUILDING_SPECS.hut.cost.wood, 25);
  assert.equal(BUILDING_SPECS.hut.cost.stone, 10);
  assert.equal(UNIT_SPECS.club.maxHp, 115);
  assert.equal(UNIT_SPECS.spear.range, 150);
  assert.equal(WEAPON_SPECS.club.cost.wood, 10);
  assert.equal(WEAPON_SPECS.spear.cost.stone, 8);
  assert.ok(VI_STRINGS.gameTitle.includes('Bộ Lạc'));
});

test('levels expose 5 campaign levels and 1 sandbox mode', () => {
  assert.equal(LEVELS.length, 6);
  assert.deepEqual(
    LEVELS.map(l => l.id),
    ['level_1', 'level_2', 'level_3', 'level_4', 'level_5', 'sandbox']
  );
  assert.throws(() => getLevelConfig('unknown_level'));
});

test('createWorld spawns deterministic level state with chief hut, balanced M/F villagers, resources, and enemy camp', () => {
  const w1 = createWorld('level_1');
  const w2 = createWorld('level_1');
  assert.equal(w1.villagers.length, 4);
  assert.equal(w1.villagers.filter(v => v.gender === 'M').length, 2);
  assert.equal(w1.villagers.filter(v => v.gender === 'F').length, 2);
  assert.ok(w1.buildings.some(b => b.type === 'chief_hut' && b.completed));
  assert.ok(w1.enemyBuildings.some(b => b.type === 'enemy_chief_hut'));
  assert.ok(w1.resourcesNodes.length >= 15);
  assert.equal(w1.resourcesNodes[0].x, w2.resourcesNodes[0].x);
  assert.equal(getEntityById(w1, w1.villagers[0].id), w1.villagers[0]);
});

test('levels use the original J2ME maps at their original size in tiles', () => {
  const sizes = {
    level_1: [64, 48],
    level_2: [64, 80],
    level_3: [96, 64],
    level_4: [80, 80],
    level_5: [64, 80],
    sandbox: [80, 80],
  };
  for (const [id, [cols, rows]] of Object.entries(sizes)) {
    const level = getLevelConfig(id);
    assert.equal(MAPS[level.map].length, rows, id);
    assert.ok(MAPS[level.map].every(line => line.length === cols && /^[.f,~#BTRFP]+$/.test(line)), id);
    assert.equal(level.width, cols * TILE_W);
    assert.equal(level.height, rows * TILE_H);
  }
});

test('water, cliffs, thickets and the map edge block movement; open ground does not', () => {
  const w = createWorld('level_1');
  const map = getTileMap('level_1');
  for (const tile of '~#B') {
    const p = cellCenter(map, map.tiles.indexOf(tile, map.cols * 10));
    assert.equal(isWalkable(w, p.x, p.y), false, tile);
  }
  assert.equal(isWalkable(w, w.playerSpawn.x, w.playerSpawn.y), true);
  assert.equal(isWalkable(w, -10, 50), false);
  assert.equal(isWalkable(w, w.width - 5, 500), false);
  pushEvent(w, 'test_evt', { ok: true });
  assert.equal(w.events.length, 1);
});

test('every camp, resource and mammoth zone can be walked to from the village', () => {
  for (const { id } of LEVELS) {
    const w = createWorld(id);
    const targets = [...w.enemyBuildings, ...w.resourcesNodes, ...w.mammothZones, ...w.enemies];
    for (const t of targets) {
      const goal = reachablePoint(w, t.x, t.y);
      const gap = Math.hypot(goal.x - t.x, goal.y - t.y);
      assert.ok(gap <= 36, `${id}: ${t.type || 'zone'} at ${t.x},${t.y} is ${gap}px from walkable ground`);
      const unit = { ...w.playerSpawn };
      let hops = 0;
      while (Math.hypot(goal.x - unit.x, goal.y - unit.y) > 1 && hops < 200) {
        Object.assign(unit, steer(w, { ...unit }, goal.x, goal.y));
        hops += 1;
      }
      assert.ok(hops < 200, `${id}: no route to ${t.type || 'zone'} at ${t.x},${t.y}`);
    }
  }
});

test('world initializes fog-of-war grid revealing around player spawn', () => {
  const w = createWorld('level_1');
  assert.ok(w.fog && w.fog.cols > 0 && w.fog.rows > 0, 'world should have fog grid');
  const cx = Math.floor(w.playerSpawn.x / w.fog.cellSize);
  const cy = Math.floor(w.playerSpawn.y / w.fog.cellSize);
  assert.equal(w.fog.explored[cy * w.fog.cols + cx], 1, 'player spawn must start explored');
  // Distant enemy camp should start unexplored in fog
  const eChief = w.enemyBuildings[0];
  const ex = Math.floor(eChief.x / w.fog.cellSize);
  const ey = Math.floor(eChief.y / w.fog.cellSize);
  assert.equal(w.fog.explored[ey * w.fog.cols + ex], 0, 'distant enemy camp should start unexplored');
});

test('scenery comes from the map tiles and stays out of the saved world', () => {
  for (const { id } of LEVELS) {
    const scenery = getScenery(id);
    for (const key of ['trees', 'rocks', 'berries', 'fishing', 'flowers', 'thickets', 'lilies', 'cliffs']) {
      assert.ok(scenery[key].length > 0, `${id} has no ${key}`);
    }
    const w = createWorld(id);
    assert.equal(w.resourcesNodes.filter(n => n.type === 'tree').length, scenery.trees.length);
    assert.equal(w.cliffs ?? w.thickets, undefined);
  }
});
