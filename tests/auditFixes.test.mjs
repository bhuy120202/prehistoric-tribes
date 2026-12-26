import test from 'node:test';
import assert from 'node:assert/strict';

import { BUILDING_SPECS, NEED_RATES, UNIT_SPECS } from '../src/config/constants.js';
import { LEVELS } from '../src/config/levels.js';
import { createMammoth, createRng, createWorld, isWalkable } from '../src/engine/world.js';
import { steer } from '../src/engine/tilemap.js';
import {
  advanceConstruction,
  canPlaceTrap,
  demolishBuilding,
  depositResource,
  placeBuilding,
  placeTrap,
  setArmouryQueue,
  tickEconomy,
} from '../src/engine/economy.js';
import {
  callToArms,
  issueOrder,
  tickVillagers,
} from '../src/engine/villagers.js';
import {
  castShamanSpell,
  dealDamage,
  getEffectiveStats,
  tickCombat,
  tickEnemyAI,
  tickWildlife,
} from '../src/engine/combat.js';

test('[Audit #1] Disease on enemies does not spam -0 damage events every frame and spreads to nearby enemies', () => {
  const w = createWorld('level_1');
  const e1 = w.enemies[0];
  const e2 = w.enemies[1];
  e1.x = 500;
  e1.y = 500;
  e2.x = 520;
  e2.y = 500;
  e1.diseaseTimer = 6;
  e2.diseaseTimer = 0;
  w.events = [];

  // Single 16ms frame must NOT emit a -0 damage event
  tickEnemyAI(w, 0.016);
  const zeroEvents = w.events.filter(e => e.type === 'damage' && e.amount === 0);
  assert.equal(zeroEvents.length, 0, 'must never emit -0 damage floater events');

  // After 1.2s, e1 takes real integer damage >= 1 and infects adjacent e2
  const hpBefore = e1.hp;
  for (let i = 0; i < 12; i++) tickEnemyAI(w, 0.1);
  assert.ok(e1.hp <= hpBefore - 4, 'diseased enemy should lose HP cleanly');
  const validDmg = w.events.filter(e => e.type === 'damage' && e.amount >= 1);
  assert.ok(validDmg.length >= 1, 'should emit integer damage events at reasonable cadence');
  assert.ok(e2.diseaseTimer > 0, 'disease should spread to adjacent enemy');
});

test('[Audit #2] Enemies do not attack villagers sheltered inside buildings or babies protected by Nursery', () => {
  const w = createWorld('level_1');
  w.resources.wood = 200;
  w.resources.stone = 200;
  const nursery = placeBuilding(w, 'nursery', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, nursery, 99);

  // Make all other villagers far away
  for (const v of w.villagers) {
    v.x = 1800;
    v.y = 1800;
  }

  const sleeper = w.villagers[0];
  sleeper.x = nursery.x;
  sleeper.y = nursery.y;
  sleeper.inBuildingId = nursery.id;
  const sleeperHp = sleeper.hp;

  const baby = w.villagers[1];
  baby.ageStage = 'baby';
  baby.state = 'baby';
  baby.x = nursery.x + 10;
  baby.y = nursery.y;
  baby.inBuildingId = null;
  const babyHp = baby.hp;

  const en = w.enemies[0];
  en.mode = 'guard';
  en.x = nursery.x + 12;
  en.y = nursery.y + 5;
  en.attackTimer = 0;

  tickEnemyAI(w, 0.1);
  assert.equal(sleeper.hp, sleeperHp, 'enemy must not hit villager inside a building');
  assert.equal(baby.hp, babyHp, 'enemy must not hit baby protected by Nursery');
});

test('[Audit #3] Net trap hits and roots ALL enemies in radius even when the first enemy dies', () => {
  const w = createWorld('level_1');
  w.resources.wood = 200;
  w.resources.stone = 200;
  w.resources.bones = 20;
  const arm = placeBuilding(w, 'armoury', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, arm, 99);
  const trap = placeTrap(w, 'net_trap', w.playerSpawn.x + 180, w.playerSpawn.y).trap;

  w.enemies = [
    { id: 'e1', type: 'cannibal_club', x: trap.x, y: trap.y, hp: 5, maxHp: 85, facing: 1, rootTimer: 0, slowTimer: 0 },
    { id: 'e2', type: 'cannibal_club', x: trap.x + 8, y: trap.y, hp: 50, maxHp: 85, facing: 1, rootTimer: 0, slowTimer: 0 },
  ];
  tickCombat(w, 0.1);
  assert.equal(w.enemies.length, 1);
  assert.equal(w.enemies[0].id, 'e2');
  assert.equal(w.enemies[0].hp, 40, 'second enemy must take trap damage');
  assert.ok(w.enemies[0].rootTimer >= 5.5, 'second enemy must be rooted by net trap');
});

test('[Audit #4] Personal melee, ranged, and craft skills genuinely scale attack damage and crafting speed', () => {
  const w = createWorld('level_1');
  const meleeLow = { role: 'club', gymLevel: 0, rangeLevel: 0, skills: { melee: 1, ranged: 1, craft: 1 }, x: 0, y: 0 };
  const meleeHigh = { role: 'club', gymLevel: 0, rangeLevel: 0, skills: { melee: 5, ranged: 1, craft: 1 }, x: 0, y: 0 };
  assert.ok(getEffectiveStats(meleeHigh).atk > getEffectiveStats(meleeLow).atk, 'melee skill Lv.5 must increase melee atk');

  const rangedLow = { role: 'spear', gymLevel: 0, rangeLevel: 0, skills: { melee: 1, ranged: 1, craft: 1 }, x: 0, y: 0 };
  const rangedHigh = { role: 'spear', gymLevel: 0, rangeLevel: 0, skills: { melee: 1, ranged: 5, craft: 1 }, x: 0, y: 0 };
  assert.ok(getEffectiveStats(rangedHigh).atk > getEffectiveStats(rangedLow).atk, 'ranged skill Lv.5 must increase ranged atk');

  // Craft skill accelerates Kitchen/Armoury production
  w.resources.wood = 200;
  w.resources.stone = 200;
  const arm = placeBuilding(w, 'armoury', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, arm, 99);
  setArmouryQueue(w, arm.id, 'club'); // craftTime = 9s
  const crafter = w.villagers[0];
  crafter.x = arm.x;
  crafter.y = arm.y;
  crafter.state = 'working';
  crafter.targetId = arm.id;
  crafter.skills.craft = 5; // 1.56x multiplier -> should finish in ~6s instead of 9s
  for (let i = 0; i < 65; i++) {
    tickVillagers(w, 0.1);
    tickEconomy(w, 0.1);
  }
  assert.ok(w.weapons.club >= 1, 'Lv.5 craft villager should craft faster than base 9s');
});

test('[Audit #5] depositResource for bones preserves over-cap cheated bones instead of dropping to 999', () => {
  const w = createWorld('level_1');
  w.resources.bones = 2500;
  const added = depositResource(w, 'bones', 5);
  assert.equal(added, 0);
  assert.equal(w.resources.bones, 2500, 'cheated bones > 999 must never drop back down to 999');
});

test('[Audit #6 & #7] Interrupting returning villager clears carry state, and Disco DJ buffs dancers regardless of array order', () => {
  const w = createWorld('level_1');
  w.resources.wood = 200;
  w.resources.stone = 200;
  const v = w.villagers[0];
  v.state = 'returning';
  v.carryType = 'wood';
  v.carryAmount = 5;
  issueOrder(w, [v.id], { kind: 'move', x: v.x + 40, y: v.y });
  assert.equal(v.carryType, null, 'interrupted returning villager must clear stale carry sign');
  assert.equal(v.carryAmount, 0);

  // Disco DJ order independence: dancer at index 0, DJ at index 1
  const disco = placeBuilding(w, 'disco', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, disco, 99);
  const dancer = w.villagers[0];
  const dj = w.villagers[1];
  dancer.x = disco.x;
  dancer.y = disco.y;
  dancer.mood = 30;
  dancer.state = 'dancing';
  dancer.targetId = disco.id;
  dj.x = disco.x;
  dj.y = disco.y;
  dj.state = 'working';
  dj.targetId = disco.id;

  const moodBefore = dancer.mood;
  tickVillagers(w, 1.0);
  const gainDancerFirst = dancer.mood - moodBefore;
  // With DJ staffCount=1: mult=1.45 -> ~9.425/sec; without DJ: ~5.525/sec
  assert.ok(gainDancerFirst > 8.0, `Expected DJ-buffed mood gain > 8.0, got ${gainDancerFirst}`);
});

test('[Audit #8 & #9] canPlaceTrap prevents overlap; createMammoth & steer never spawn unwalkable or NaN', () => {
  const w = createWorld('level_2');
  w.resources.wood = 300;
  w.resources.stone = 300;
  w.resources.bones = 30;
  const arm = placeBuilding(w, 'armoury', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, arm, 99);

  // Cannot place trap on top of existing building
  assert.equal(canPlaceTrap(w, 'net_trap', arm.x, arm.y).ok, false);
  const t1 = placeTrap(w, 'net_trap', w.playerSpawn.x + 170, w.playerSpawn.y);
  assert.equal(t1.ok, true);
  // Cannot stack another trap on the same spot
  assert.equal(canPlaceTrap(w, 'net_trap', t1.trap.x + 4, t1.trap.y).ok, false);

  // Mammoth spawns across 200 draws per zone are ALWAYS walkable
  for (const lvl of LEVELS) {
    const lw = createWorld(lvl.id);
    const rng = createRng(12345);
    for (const z of lw.mammothZones) {
      for (let i = 0; i < 80; i++) {
        const m = createMammoth(lw, z, rng);
        assert.equal(isWalkable(lw, m.x, m.y), true, `Mammoth on ${lvl.id} must spawn walkable`);
      }
    }
  }

  // steer() never returns NaN even if given an unwalkable border/cliff point
  const s = steer(w, w.villagers[0], 5, 5);
  assert.equal(Number.isFinite(s.x) && Number.isFinite(s.y), true, 'steer must never return NaN');
});

test('[Audit #10] Starving villager at 0 HP cannot resurrect by eating; spamming rest at high energy gives no free mood', () => {
  const w = createWorld('level_1');
  const chiefHut = w.buildings.find(b => b.type === 'chief_hut');
  const v = w.villagers[0];
  v.x = chiefHut.x;
  v.y = chiefHut.y;
  v.hunger = 100;
  v.hp = 0.05;
  v.state = 'eating';
  v.eatTimer = 1.75;
  w.elapsed = 200; // past grace period
  tickVillagers(w, 0.1);
  assert.ok(v.hp <= 0, 'villager who starved to 0 HP must not resurrect in the same tick');

  const v2 = w.villagers[1];
  v2.x = chiefHut.x;
  v2.y = chiefHut.y;
  v2.energy = 95;
  v2.mood = 30;
  for (let i = 0; i < 5; i++) {
    issueOrder(w, [v2.id], { kind: 'rest' });
    tickVillagers(w, 0.1);
  }
  assert.ok(v2.mood < 35, `Spamming rest at 95 energy must not grant free +40 mood (got ${v2.mood})`);
});

test('[Audit #11] Classic 2008: Depressed state, Watch Tower shoots Tigers, Tiger Warning & Wildlife Respawn', () => {
  const w = createWorld('level_2');
  w.resources.wood = 300;
  w.resources.stone = 300;
  w.elapsed = 200;

  // Depressed state when mood <= depressedThreshold (14)
  const v = w.villagers[0];
  v.mood = 10;
  v.hunger = 20;
  v.energy = 80;
  v.state = 'idle';
  tickVillagers(w, 0.1);
  assert.equal(v.state, 'depressed', 'very low mood villager must enter depressed state');
  // Depressed villager refuses normal gather order until cheered up
  const tree = w.resourcesNodes.find(n => n.type === 'tree');
  issueOrder(w, [v.id], { kind: 'gather', targetId: tree.id });
  assert.equal(v.state, 'depressed', 'depressed villager refuses work orders');

  // Watch Tower fires at stalking Sabre-tooth Tiger!
  const tower = placeBuilding(w, 'tower', w.playerSpawn.x + 100, w.playerSpawn.y).building;
  advanceConstruction(w, tower, 99);
  const tiger = w.wildlife.find(a => a.type === 'tiger');
  assert.ok(tiger);
  w.enemies = [];
  w.projectiles = [];
  tiger.x = tower.x + 110;
  tiger.y = tower.y;
  tickCombat(w, 0.1);
  assert.ok(w.projectiles.length >= 1, 'Watch Tower should fire at Sabre-tooth Tiger near village');

  // Tiger stalking near village triggers tiger_warning event
  w.events = [];
  tiger.x = w.playerSpawn.x + 90;
  tiger.y = w.playerSpawn.y;
  tickWildlife(w, 0.1);
  assert.ok(
    w.events.some(e => e.type === 'tiger_warning'),
    'Tiger approaching player village must emit tiger_warning'
  );

  // Killing all wildlife allows wildlife to respawn over time
  w.wildlife = [];
  w.wildlifeRespawnTimer = 999;
  tickWildlife(w, 0.2);
  assert.ok(w.wildlife.length >= 1, 'hunted wildlife should eventually respawn');
});
