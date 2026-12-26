import test from 'node:test';
import assert from 'node:assert/strict';
import { cellCenter, getTileMap } from '../src/engine/tilemap.js';
import { createWorld } from '../src/engine/world.js';
import {
  getStorageCaps,
  getPopulationStats,
  depositResource,
  canPlaceBuilding,
  placeBuilding,
  advanceConstruction,
  setArmouryQueue,
  tickEconomy,
} from '../src/engine/economy.js';

test('storage caps scale with completed Store buildings and deposits clamp cleanly', () => {
  const w = createWorld('level_1');
  assert.deepEqual(getStorageCaps(w), { wood: 80, stone: 60, rawFood: 40, cookedFood: 40 });
  w.resources.wood = 75;
  const added = depositResource(w, 'wood', 20);
  assert.equal(added, 5);
  assert.equal(w.resources.wood, 80);
  assert.equal(depositResource(w, 'wood', -10), 0);

  const res = placeBuilding(w, 'store', w.playerSpawn.x + 120, w.playerSpawn.y);
  assert.equal(res.ok, true);
  // Incomplete store must not raise caps yet
  assert.equal(getStorageCaps(w).wood, 80);
  advanceConstruction(w, res.building, 20);
  assert.equal(res.building.completed, true);
  assert.equal(getStorageCaps(w).wood, 160);
});

test('[Review Focus #1] rejects invalid placement on water, overlap, bounds, or low resources without deducting resources', () => {
  const w = createWorld('level_2');
  const startWood = w.resources.wood;
  const startStone = w.resources.stone;

  // On a lake
  const map = getTileMap('level_2');
  const lake = cellCenter(map, map.tiles.indexOf('~~~~~', map.cols * 34) + 2);
  const waterFail = placeBuilding(w, 'hut', lake.x, lake.y);
  assert.equal(waterFail.ok, false);
  assert.equal(waterFail.reason, 'water');
  assert.equal(w.resources.wood, startWood);

  // Overlapping Chief's Hut
  const chief = w.buildings.find(b => b.type === 'chief_hut');
  const overlapFail = placeBuilding(w, 'hut', chief.x, chief.y);
  assert.equal(overlapFail.ok, false);

  // Out of bounds
  assert.equal(canPlaceBuilding(w, 'hut', 5, 5).ok, false);

  // Insufficient resources
  w.resources.wood = 5;
  const poorFail = placeBuilding(w, 'hut', chief.x + 140, chief.y);
  assert.equal(poorFail.ok, false);
  assert.equal(w.resources.wood, 5);
  assert.equal(w.resources.stone, startStone);
});

test('completed Hut raises population cap by 4 and Kitchen converts 1 rawFood into 2 cookedFood', () => {
  const w = createWorld('level_1');
  assert.equal(getPopulationStats(w).cap, 6);
  w.resources.wood = 80;
  w.resources.stone = 60;

  const hutRes = placeBuilding(w, 'hut', w.playerSpawn.x + 110, w.playerSpawn.y + 80);
  assert.equal(hutRes.ok, true);
  advanceConstruction(w, hutRes.building, 18);
  assert.equal(getPopulationStats(w).cap, 10);

  const kitRes = placeBuilding(w, 'kitchen', w.playerSpawn.x + 110, w.playerSpawn.y - 90);
  assert.equal(kitRes.ok, true);
  advanceConstruction(w, kitRes.building, 18);

  w.resources.rawFood = 5;
  w.resources.cookedFood = 0;
  // Unstaffed kitchen simmers at half speed: 1 raw -> 2 cooked in 14s (cookTime = 7s)
  tickEconomy(w, 14.2);
  assert.equal(w.resources.rawFood, 4);
  assert.equal(w.resources.cookedFood, 2);
});

test('Armoury crafts queued Club and Spear when staffed or auto-worked', () => {
  const w = createWorld('level_1');
  w.resources.wood = 80;
  w.resources.stone = 60;
  const armRes = placeBuilding(w, 'armoury', w.playerSpawn.x - 110, w.playerSpawn.y + 80);
  assert.equal(armRes.ok, true);
  advanceConstruction(w, armRes.building, 22);

  assert.equal(setArmouryQueue(w, armRes.building.id, 'club'), true);
  armRes.building.staffCount = 1;
  const beforeWood = w.resources.wood;
  tickEconomy(w, 9.2);
  assert.equal(w.weapons.club, 1);
  assert.equal(w.resources.wood, beforeWood - 10);

  assert.equal(setArmouryQueue(w, armRes.building.id, 'spear'), true);
  tickEconomy(w, 11.2);
  assert.equal(w.weapons.spear, 1);
});

test('[Final Fix #5] Armoury can be paused with null queue so it stops draining Wood', () => {
  const w = createWorld('level_1');
  w.resources.wood = 80;
  w.resources.stone = 60;
  const armRes = placeBuilding(w, 'armoury', w.playerSpawn.x - 110, w.playerSpawn.y + 80);
  assert.equal(armRes.ok, true);
  advanceConstruction(w, armRes.building, 15);

  assert.equal(setArmouryQueue(w, armRes.building.id, null), true);
  const woodBefore = w.resources.wood;
  const clubsBefore = w.weapons.club;
  tickEconomy(w, 30);
  assert.equal(w.resources.wood, woodBefore);
  assert.equal(w.weapons.club, clubsBefore);
});
