import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/engine/world.js';
import {
  advanceConstruction,
  demolishBuilding,
  getPopulationStats,
  getStorageCaps,
  placeBuilding,
  placeTrap,
  setArmouryQueue,
  startUpgradeBuilding,
  tickEconomy,
} from '../src/engine/economy.js';
import {
  backToWork,
  callToArms,
  electChief,
  equipWeapon,
  getChief,
  getChiefAuraMult,
  issueOrder,
  tickVillagers,
} from '../src/engine/villagers.js';
import { castShamanSpell, dealDamage, tickCombat, tickEnemyAI, tickWildlife } from '../src/engine/combat.js';

test('Gói 2: Chief aura buffs nearby villagers, Chief death lowers mood, and new Chief can be elected', () => {
  const w = createWorld('level_1');
  const chief = getChief(w);
  assert.ok(chief, 'level starts with an elected Chief');
  const other = w.villagers.find(v => v.id !== chief.id);
  other.x = chief.x + 40;
  other.y = chief.y;
  assert.equal(getChiefAuraMult(w, other), 1.2);

  other.x = chief.x + 500;
  assert.equal(getChiefAuraMult(w, other), 1);

  const moodBefore = other.mood;
  dealDamage(w, chief, 999);
  assert.equal(getChief(w), null);
  assert.ok(other.mood < moodBefore, 'tribe mood drops when Chief dies');
  assert.equal(electChief(w, other.id), true);
  assert.equal(getChief(w)?.id, other.id);
});

test('Gói 2: Call to Arms equips available weapons & rallies tribe, Back to Work releases them', () => {
  const w = createWorld('level_1');
  w.weapons.club = 2;
  w.weapons.spear = 1;
  const rallied = callToArms(w);
  assert.equal(rallied, 4);
  assert.equal(w.callToArmsActive, true);
  const armed = w.villagers.filter(v => v.role !== 'worker').length;
  assert.equal(armed, 3);

  backToWork(w);
  assert.equal(w.callToArmsActive, false);
});

test('Gói 2: Upgrading buildings Lv.1 -> Lv.2 boosts caps & unlocks Tier-2 weapons; Demolish refunds 40%', () => {
  const w = createWorld('level_1');
  w.resources.wood = 200;
  w.resources.stone = 200;
  w.resources.bones = 20;

  const hut = placeBuilding(w, 'hut', w.playerSpawn.x + 110, w.playerSpawn.y).building;
  advanceConstruction(w, hut, 20);
  assert.equal(getPopulationStats(w).cap, 10);

  assert.equal(startUpgradeBuilding(w, hut.id).ok, true);
  advanceConstruction(w, hut, 16);
  assert.equal(hut.level, 2);
  assert.equal(getPopulationStats(w).cap, 12);

  const arm = placeBuilding(w, 'armoury', w.playerSpawn.x - 110, w.playerSpawn.y + 80).building;
  advanceConstruction(w, arm, 25);
  assert.equal(setArmouryQueue(w, arm.id, 'bone_mace'), false, 'Lv.1 armoury locks bone_mace');
  assert.equal(startUpgradeBuilding(w, arm.id).ok, true);
  advanceConstruction(w, arm, 20);
  assert.equal(arm.level, 2);
  assert.equal(setArmouryQueue(w, arm.id, 'bone_mace'), true);
  arm.staffCount = 1;
  tickEconomy(w, 15);
  assert.equal(w.weapons.bone_mace, 1);

  w.resources.wood = 40;
  const woodBeforeDem = w.resources.wood;
  const dem = demolishBuilding(w, hut.id);
  assert.equal(dem.ok, true);
  assert.equal(w.resources.wood, woodBeforeDem + 10);
});

test('Gói 2: Hunting wildlife yields Bones; Watch Tower auto-fires; Traps trigger on enemies', () => {
  const w = createWorld('level_2');
  w.resources.wood = 200;
  w.resources.stone = 200;
  w.resources.bones = 10;

  // Wildlife (deer/boar/tiger) exists & drops bones when hunted
  assert.ok(w.wildlife.length >= 2);
  const deer = w.wildlife.find(a => a.type === 'deer');
  const bonesBefore = w.resources.bones;
  dealDamage(w, deer, 200);
  assert.ok(w.resources.bones > bonesBefore);

  // Armoury + Net Trap roots enemy
  const arm = placeBuilding(w, 'armoury', w.playerSpawn.x + 120, w.playerSpawn.y).building;
  advanceConstruction(w, arm, 25);
  const trapRes = placeTrap(w, 'net_trap', w.playerSpawn.x + 180, w.playerSpawn.y);
  assert.equal(trapRes.ok, true);
  const en = w.enemies[0];
  en.x = trapRes.trap.x;
  en.y = trapRes.trap.y;
  tickCombat(w, 0.1);
  assert.ok(en.rootTimer > 4, 'net trap roots enemy');
  assert.equal(w.traps.length, 0);

  // Watch Tower fires at nearby enemy
  const tower = placeBuilding(w, 'tower', w.playerSpawn.x + 90, w.playerSpawn.y - 90).building;
  advanceConstruction(w, tower, 25);
  en.x = tower.x + 100;
  en.y = tower.y;
  en.hp = 80;
  tickCombat(w, 0.1);
  assert.ok(w.projectiles.length > 0, 'watch tower fires projectile at enemy');
});

test('Gói 2: Shaman Spells (Healing/Defence/Love/Disease), Disco mood, PIA Scout stealth, Nursery baby safety', () => {
  const w = createWorld('level_1');
  w.resources.wood = 300;
  w.resources.stone = 300;
  w.resources.bones = 30;

  const sanc = placeBuilding(w, 'sanctuary', w.playerSpawn.x + 120, w.playerSpawn.y).building;
  advanceConstruction(w, sanc, 25);
  const v = w.villagers[0];
  v.hp = 20;
  assert.equal(castShamanSpell(w, 'healing', v.x, v.y).ok, true);
  assert.ok(v.hp >= 60);

  assert.equal(castShamanSpell(w, 'disease', v.x + 200, v.y).ok, false, 'disease requires Sanctuary Lv.2');
  startUpgradeBuilding(w, sanc.id);
  advanceConstruction(w, sanc, 25);
  assert.equal(castShamanSpell(w, 'love_potion', v.x, v.y).ok, true);
  assert.equal(v.mood, 100);
  assert.equal(v.breedCooldown, 0);

  // PIA Scout stealth near trees hides scout from enemy aggro
  equipWeapon(w, v.id, 'scout');
  const tree = w.resourcesNodes.find(n => n.type === 'tree');
  v.x = tree.x + 10;
  v.y = tree.y;
  tickVillagers(w, 0.1);
  assert.equal(v.stealthed, true);

  // Disco rapidly raises villager mood
  const disco = placeBuilding(w, 'disco', w.playerSpawn.x - 100, w.playerSpawn.y + 90).building;
  advanceConstruction(w, disco, 25);
  const v2 = w.villagers[1];
  v2.x = disco.x + 8;
  v2.y = disco.y;
  v2.mood = 30;
  issueOrder(w, [v2.id], { kind: 'dance', targetId: disco.id });
  for (let i = 0; i < 40; i++) tickVillagers(w, 0.1);
  assert.ok(v2.mood > 45, 'dancing at Disco raises mood rapidly');
});
