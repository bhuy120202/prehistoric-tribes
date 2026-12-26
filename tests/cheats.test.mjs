import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEVELS } from '../src/config/levels.js';
import { createWorld, isWalkable } from '../src/engine/world.js';
import { placeBuilding, startUpgradeBuilding } from '../src/engine/economy.js';
import {
  applyCheatResources,
  applyCheatWeapons,
  cheatClearEnemies,
  cheatFinishAllBuildings,
  cheatFullRestoreTribe,
  cheatResetSpellCooldowns,
  cheatRevealMap,
  cheatUnlockAllLevels,
  sanitizeCheatNumber,
  spawnCheatVillagers,
} from '../src/engine/cheats.js';

test('sanitizeCheatNumber handles blank, NaN, negative, decimal, and upper bounds safely', () => {
  assert.equal(sanitizeCheatNumber(''), null);
  assert.equal(sanitizeCheatNumber('   '), null);
  assert.equal(sanitizeCheatNumber(null), null);
  assert.equal(sanitizeCheatNumber('abc'), null);
  assert.equal(sanitizeCheatNumber(-50, { min: 0, max: 99999 }), 0);
  assert.equal(sanitizeCheatNumber(12.9, { min: 0, max: 99999 }), 12);
  assert.equal(sanitizeCheatNumber(9999999, { min: 0, max: 99999 }), 99999);
});

test('applyCheatResources adds beyond storageCap and sets exact counts while ignoring blanks', () => {
  const world = createWorld('level_1');
  const startWood = world.resources.wood;
  const startStone = world.resources.stone;

  // Add mode bypasses normal storage cap (e.g. 80 wood)
  const addRes = applyCheatResources(
    world,
    { wood: 500, stone: '', cookedFood: 250, rawFood: 100, bones: 80 },
    'add'
  );
  assert.equal(addRes.changed, 4);
  assert.equal(world.resources.wood, startWood + 500);
  assert.equal(world.resources.stone, startStone);
  assert.equal(world.resources.cookedFood, 14 + 250);
  assert.equal(world.resources.rawFood, 16 + 100);
  assert.equal(world.resources.bones, 80);

  // Set mode sets exact values and clamps negatives to 0
  const setRes = applyCheatResources(
    world,
    { wood: 999, stone: -10, bones: 42 },
    'set'
  );
  assert.equal(setRes.changed, 3);
  assert.equal(world.resources.wood, 999);
  assert.equal(world.resources.stone, 0);
  assert.equal(world.resources.bones, 42);
  // Untouched fields stay intact
  assert.equal(world.resources.cookedFood, 14 + 250);
});

test('applyCheatWeapons adds and sets all 6 weapon types safely', () => {
  const world = createWorld('level_1');

  const addRes = applyCheatWeapons(
    world,
    { club: 5, stone_throw: 4, spear: 3, stone_axe: 2, bone_mace: 6, tomahawk: 7 },
    'add'
  );
  assert.equal(addRes.changed, 6);
  assert.equal(world.weapons.club, 5);
  assert.equal(world.weapons.stone_throw, 4);
  assert.equal(world.weapons.spear, 3);
  assert.equal(world.weapons.stone_axe, 2);
  assert.equal(world.weapons.bone_mace, 6);
  assert.equal(world.weapons.tomahawk, 7);

  const setRes = applyCheatWeapons(world, { club: 12, tomahawk: 999999 }, 'set');
  assert.equal(setRes.changed, 2);
  assert.equal(world.weapons.club, 12);
  assert.equal(world.weapons.tomahawk, 9999);
  assert.equal(world.weapons.spear, 3);
});

test('spawnCheatVillagers spawns balanced villagers & trained warriors bypassing popCap on walkable ground', () => {
  const world = createWorld('level_1');
  const before = world.villagers.length;

  // Spawn 8 tomahawk ranged warriors at 4★ (exceeds starter popCap of 6!)
  const res = spawnCheatVillagers(world, {
    count: 8,
    role: 'tomahawk',
    starLevel: 4,
    gender: 'auto',
  });
  assert.equal(res.spawned, 8);
  assert.equal(world.villagers.length, before + 8);
  assert.equal(world.stats.peakPop, before + 8);

  const males = res.villagers.filter(v => v.gender === 'M').length;
  const females = res.villagers.filter(v => v.gender === 'F').length;
  assert.equal(males, 4);
  assert.equal(females, 4);

  for (const v of res.villagers) {
    assert.equal(v.role, 'tomahawk');
    assert.equal(v.ageStage, 'adult');
    assert.equal(v.gymLevel, 4);
    assert.equal(v.rangeLevel, 4);
    assert.ok(v.maxHp > 96, '4★ warrior should have boosted maxHp');
    assert.equal(v.hp, v.maxHp);
    assert.equal(isWalkable(world, v.x, v.y), true, 'spawned unit must stand on walkable terrain');
  }

  // Baby spawn forces worker role and 0 stars
  const babyRes = spawnCheatVillagers(world, {
    count: 2,
    role: 'bone_mace',
    ageStage: 'baby',
    starLevel: 5,
  });
  assert.equal(babyRes.spawned, 2);
  for (const b of babyRes.villagers) {
    assert.equal(b.ageStage, 'baby');
    assert.equal(b.role, 'worker');
    assert.equal(b.gymLevel, 0);
    assert.equal(b.state, 'baby');
  }

  // Invalid/zero counts spawn nothing; oversized count clamps to 50
  assert.equal(spawnCheatVillagers(world, { count: 0 }).spawned, 0);
  assert.equal(spawnCheatVillagers(world, { count: -3 }).spawned, 0);
  assert.equal(spawnCheatVillagers(world, { count: 200 }).spawned, 50);
});

test('quick utility cheats reveal map, complete & upgrade buildings, restore tribe, reset cooldowns, clear enemies, unlock levels', () => {
  const world = createWorld('level_1');

  // Reveal fog
  assert.ok(world.fog.explored.includes(0));
  cheatRevealMap(world);
  assert.ok(world.fog.explored.every(cell => cell === 1));

  // Finish blueprint, upgrade, and repair
  world.resources.wood = 200;
  world.resources.stone = 200;
  world.resources.bones = 50;
  const placed = placeBuilding(world, 'hut', world.playerSpawn.x + 110, world.playerSpawn.y);
  assert.equal(placed.ok, true);
  const hut = placed.building;
  assert.equal(hut.completed, false);

  const chiefHut = world.buildings.find(b => b.type === 'chief_hut');
  chiefHut.hp = 120;

  const finishedCount = cheatFinishAllBuildings(world);
  assert.ok(finishedCount >= 2);
  assert.equal(hut.completed, true);
  assert.equal(hut.hp, hut.maxHp);
  assert.equal(chiefHut.hp, chiefHut.maxHp);

  // Now start upgrading hut and finish via cheat
  const up = startUpgradeBuilding(world, hut.id);
  assert.equal(up.ok, true);
  assert.equal(hut.upgrading, true);
  cheatFinishAllBuildings(world);
  assert.equal(hut.upgrading, false);
  assert.equal(hut.level, 2);
  assert.ok(hut.maxHp > 180);

  // Full restore tribe
  const v = world.villagers[0];
  v.hp = 10;
  v.hunger = 88;
  v.energy = 12;
  v.mood = 20;
  v.diseaseTimer = 15;
  cheatFullRestoreTribe(world);
  assert.equal(v.hp, v.maxHp);
  assert.equal(v.hunger, 0);
  assert.equal(v.energy, 100);
  assert.equal(v.mood, 100);
  assert.equal(v.diseaseTimer, 0);

  // Reset Shaman spell cooldowns
  world.spellCooldowns.healing = 30;
  world.spellCooldowns.disease = 45;
  cheatResetSpellCooldowns(world);
  assert.equal(world.spellCooldowns.healing, 0);
  assert.equal(world.spellCooldowns.disease, 0);

  // Clear active enemies without touching enemy buildings
  assert.ok(world.enemies.length > 0);
  const enemyBuildingsBefore = world.enemyBuildings.length;
  const cleared = cheatClearEnemies(world);
  assert.ok(cleared > 0);
  assert.equal(world.enemies.length, 0);
  assert.equal(world.enemyBuildings.length, enemyBuildingsBefore);

  // Unlock all campaign levels
  const progress = { unlockedLevels: ['level_1'], bestSandboxDay: 3 };
  const unlocked = cheatUnlockAllLevels(progress);
  for (const lvl of LEVELS) {
    assert.ok(unlocked.unlockedLevels.includes(lvl.id), `Expected ${lvl.id} to be unlocked`);
  }
  assert.equal(unlocked.bestSandboxDay, 3);
});

test('cheat entry button is hidden inside menu overlay (not in gameplay top bar) with full cheat controls', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const html = fs.readFileSync(path.join(dir, '..', 'index.html'), 'utf8');

  const topBarSlice = html.slice(html.indexOf('<header id="top-bar">'), html.indexOf('</header>'));
  assert.equal(topBarSlice.includes('btn-open-cheat'), false, 'top bar must stay clean without cheat button');

  const menuStart = html.indexOf('<div id="menu-overlay"');
  const helpStart = html.indexOf('<div id="help-modal"');
  const menuSlice = html.slice(menuStart, helpStart);
  assert.equal(menuSlice.includes('id="btn-open-cheat"'), true, 'cheat button must live inside menu overlay');

  for (const id of [
    'cheat-modal',
    'cheat-res-wood',
    'cheat-res-stone',
    'cheat-res-cookedFood',
    'cheat-res-rawFood',
    'cheat-res-bones',
    'cheat-pop-count',
    'cheat-pop-role',
    'cheat-pop-stars',
    'cheat-pop-gender',
    'cheat-wpn-club',
    'cheat-wpn-stone_throw',
    'cheat-wpn-spear',
    'cheat-wpn-stone_axe',
    'cheat-wpn-bone_mace',
    'cheat-wpn-tomahawk',
    'btn-cheat-reveal',
    'btn-cheat-finish-bld',
    'btn-cheat-restore',
    'btn-cheat-spells',
    'btn-cheat-unlock-levels',
    'btn-cheat-clear-enemies',
  ]) {
    assert.equal(html.includes(`id="${id}"`), true, `Expected #${id} in index.html`);
  }
});
