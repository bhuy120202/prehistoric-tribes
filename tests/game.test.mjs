import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/engine/world.js';
import { placeBuilding, advanceConstruction } from '../src/engine/economy.js';
import {
  SAVE_KEY,
  SAVE_VERSION,
  stepWorld,
  checkWinLose,
  serializeWorld,
  deserializeWorld,
  saveGameState,
  loadGameState,
  prepareLoadedWorld,
  getSafeStorage,
} from '../src/engine/game.js';

test('[Review Focus #5a] stepWorld clamps huge background-tab dt spikes to <= 0.1s', () => {
  const w = createWorld('level_1');
  const startHunger = w.villagers[0].hunger;
  stepWorld(w, 12.0); // simulated background tab sleep
  assert.ok(w.elapsed <= 0.11);
  assert.ok(w.villagers[0].hunger - startHunger < 0.5);
  assert.ok(w.villagers.every(v => v.hp > 0));
});

test('campaign win and defeat conditions evaluate accurately for level 1 and sandbox', () => {
  const w = createWorld('level_1');
  assert.equal(checkWinLose(w), 'playing');

  // Destroying enemy chief hut alone isn't enough in level_1 until hut+kitchen+6 pop built
  w.enemyBuildings = [];
  assert.equal(checkWinLose(w), 'playing');

  // Satisfy level_1 village goals
  w.resources.wood = 80; w.resources.stone = 60;
  const hut = placeBuilding(w, 'hut', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, hut, 20);
  const kit = placeBuilding(w, 'kitchen', w.playerSpawn.x + 110, w.playerSpawn.y - 90).building;
  advanceConstruction(w, kit, 20);
  while (w.villagers.length < 6) {
    w.villagers.push({ ...w.villagers[0], id: `v_extra_${w.villagers.length}` });
  }
  assert.equal(checkWinLose(w), 'victory');

  // Defeat when chief hut destroyed
  const wLose = createWorld('level_2');
  wLose.buildings = wLose.buildings.filter(b => b.type !== 'chief_hut');
  assert.equal(checkWinLose(wLose), 'defeat');

  // Sandbox stays playing even when enemy camp cleared
  const sb = createWorld('sandbox');
  sb.enemyBuildings = [];
  assert.equal(checkWinLose(sb), 'playing');
});

test('[Review Focus #4] serialize/deserialize roundtrips cleanly and rejects corrupted or wrong-version saves', () => {
  const w = createWorld('level_1');
  stepWorld(w, 0.1);
  const store = new Map();
  const mockStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };

  assert.equal(saveGameState(mockStorage, w, { unlockedLevels: ['level_1', 'level_2'] }), true);
  const loaded = loadGameState(mockStorage);
  assert.ok(loaded);
  assert.equal(loaded.world.levelId, 'level_1');
  assert.equal(loaded.progress.unlockedLevels.length, 2);

  // Corrupted JSON
  assert.equal(deserializeWorld('{broken json'), null);
  // Wrong schema version
  mockStorage.setItem(SAVE_KEY, JSON.stringify({ version: 999, world: {} }));
  assert.equal(loadGameState(mockStorage), null);
  // Missing required world fields
  mockStorage.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, world: { levelId: 'level_1' } }));
  assert.equal(loadGameState(mockStorage), null);
});

test('[Final Fix #1 & #2] prepareLoadedWorld unpauses playing saves, flags ended saves, and rejects partial saves + storage SecurityError', () => {
  const w = createWorld('level_1');
  w.paused = true;
  const prepPlay = prepareLoadedWorld({ world: w, progress: { unlockedLevels: ['level_1'] } });
  assert.equal(prepPlay.resumable, true);
  assert.equal(prepPlay.world.paused, false);
  assert.equal(prepPlay.shouldShowEndModal, false);

  const wEnd = createWorld('level_1');
  wEnd.status = 'victory';
  const prepEnd = prepareLoadedWorld({ world: wEnd, progress: { unlockedLevels: ['level_1', 'level_2'] } });
  assert.equal(prepEnd.resumable, false);
  assert.equal(prepEnd.shouldShowEndModal, true);

  // Partial save missing weapons/stats/playerSpawn/waveConfig must be rejected cleanly
  const store = new Map();
  const mockStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  mockStorage.setItem(
    SAVE_KEY,
    JSON.stringify({
      version: SAVE_VERSION,
      world: {
        levelId: 'level_1',
        width: 1600,
        height: 1100,
        villagers: [],
        buildings: [],
        resourcesNodes: [],
        resources: { wood: 10, stone: 10 },
      },
    })
  );
  assert.equal(loadGameState(mockStorage), null);

  // Throwing localStorage getter returns null instead of crashing
  assert.equal(
    getSafeStorage(() => {
      throw new Error('SecurityError');
    }),
    null
  );
});

test('saves from the old maps keep unlocked levels but drop the game in progress', () => {
  const raw = JSON.stringify({ version: 1, world: createWorld('level_2'), progress: { unlockedLevels: ['level_1', 'level_2'], bestSandboxDay: 7 } });
  const loaded = loadGameState({ getItem: () => raw });
  assert.equal(loaded.world, null);
  assert.deepEqual(loaded.progress, { unlockedLevels: ['level_1', 'level_2'], bestSandboxDay: 7 });
  assert.equal(prepareLoadedWorld(loaded), null);
});
