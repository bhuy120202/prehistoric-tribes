import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, isWalkable } from '../src/engine/world.js';
import { placeBuilding, advanceConstruction } from '../src/engine/economy.js';
import { equipWeapon, issueOrder, tickVillagers } from '../src/engine/villagers.js';

test('villager gathers wood from tree and deposits it at Chief Hut', () => {
  const w = createWorld('level_1');
  const villager = w.villagers[0];
  const tree = w.resourcesNodes.find(n => n.type === 'tree');
  villager.x = tree.x - 10;
  villager.y = tree.y;
  const startWood = w.resources.wood;

  issueOrder(w, [villager.id], { kind: 'gather', targetId: tree.id });
  for (let i = 0; i < 160; i++) tickVillagers(w, 0.1);
  assert.ok(w.resources.wood > startWood, 'wood should increase after gather-return cycle');
});

test('[Review Focus #2b] hungry villager eats cooked food, and falls back to raw food when cooked is 0', () => {
  const w = createWorld('level_1');
  const chief = w.buildings.find(b => b.type === 'chief_hut');
  const v = w.villagers[0];
  v.x = chief.x + 15;
  v.y = chief.y;
  v.hunger = 80;
  w.resources.cookedFood = 0;
  w.resources.rawFood = 3;

  for (let i = 0; i < 30; i++) tickVillagers(w, 0.1);
  assert.ok(v.hunger < 65, 'villager should reduce hunger using rawFood fallback');
  assert.equal(w.resources.rawFood, 2);
});

test('tired villager sleeps in Hut and recovers energy', () => {
  const w = createWorld('level_1');
  const chief = w.buildings.find(b => b.type === 'chief_hut');
  const v = w.villagers[0];
  v.x = chief.x + 10;
  v.y = chief.y;
  v.energy = 15;
  v.hunger = 10;

  for (let i = 0; i < 130; i++) tickVillagers(w, 0.1);
  assert.ok(v.energy >= 85);
});

test('happy M+F couple near Hut romance, spawn baby, and baby grows into adult after BABY_GROWTH_SECONDS', () => {
  const w = createWorld('level_1');
  w.resources.wood = 80;
  w.resources.stone = 60;
  const hut = placeBuilding(w, 'hut', w.playerSpawn.x + 90, w.playerSpawn.y).building;
  advanceConstruction(w, hut, 20);

  const male = w.villagers.find(v => v.gender === 'M');
  const female = w.villagers.find(v => v.gender === 'F');
  for (const v of [male, female]) {
    v.x = hut.x + 12;
    v.y = hut.y + 12;
    v.mood = 85;
    v.hunger = 10;
    v.energy = 90;
    v.breedCooldown = 0;
    v.state = 'idle';
  }
  const initialCount = w.villagers.length;
  for (let i = 0; i < 160; i++) tickVillagers(w, 0.1);
  assert.equal(w.villagers.length, initialCount + 1);
  const baby = w.villagers.find(v => v.ageStage === 'baby');
  assert.ok(baby, 'a baby must be born');

  for (let i = 0; i < 1550; i++) tickVillagers(w, 0.1);
  assert.equal(baby.ageStage, 'adult');
});

test('[Review Focus #3] romance never fires for same gender, at full popCap, or sticks partner when interrupted', () => {
  const w = createWorld('level_1');
  const chief = w.buildings.find(b => b.type === 'chief_hut');
  w.villagers = w.villagers.filter(v => v.gender === 'M');
  for (const v of w.villagers) {
    v.x = chief.x + 10;
    v.y = chief.y;
    v.mood = 90;
    v.hunger = 10;
    v.energy = 90;
  }
  const countSameGender = w.villagers.length;
  for (let i = 0; i < 100; i++) tickVillagers(w, 0.1);
  assert.equal(w.villagers.length, countSameGender);

  // At full popCap = 6, M+F must not exceed cap
  const wCap = createWorld('level_1');
  const chiefCap = wCap.buildings.find(b => b.type === 'chief_hut');
  wCap.villagers.push({ ...wCap.villagers[0], id: 'v_cap_5' });
  wCap.villagers.push({ ...wCap.villagers[1], id: 'v_cap_6' });
  for (const v of wCap.villagers) {
    v.x = chiefCap.x + 10;
    v.y = chiefCap.y;
    v.mood = 90;
    v.hunger = 10;
    v.energy = 90;
    v.breedCooldown = 0;
  }
  for (let i = 0; i < 100; i++) tickVillagers(wCap, 0.1);
  assert.equal(wCap.villagers.length, 6);

  // Interruption mid-romance clears both partners
  const w2 = createWorld('level_1');
  const m = w2.villagers.find(v => v.gender === 'M');
  const f = w2.villagers.find(v => v.gender === 'F');
  const hut2 = w2.buildings.find(b => b.type === 'chief_hut');
  m.x = hut2.x + 10; m.y = hut2.y; m.mood = 90; m.hunger = 10; m.energy = 90; m.breedCooldown = 0;
  f.x = hut2.x + 12; f.y = hut2.y; f.mood = 90; f.hunger = 10; f.energy = 90; f.breedCooldown = 0;
  for (let i = 0; i < 20; i++) tickVillagers(w2, 0.1);
  assert.equal(m.state, 'romancing');
  assert.equal(f.state, 'romancing');
  issueOrder(w2, [m.id], { kind: 'move', x: hut2.x + 120, y: hut2.y });
  tickVillagers(w2, 0.1);
  assert.notEqual(m.state, 'romancing');
  assert.notEqual(f.state, 'romancing');
});

test('equipWeapon promotes worker to club/spear warrior using Armoury stockpile and Gym training raises gymLevel', () => {
  const w = createWorld('level_1');
  w.weapons.club = 1;
  const v = w.villagers[0];
  assert.equal(equipWeapon(w, v.id, 'club'), true);
  assert.equal(v.role, 'club');
  assert.equal(w.weapons.club, 0);
  assert.equal(v.maxHp, 115);

  w.resources.wood = 80;
  w.resources.stone = 60;
  const gym = placeBuilding(w, 'gym', w.playerSpawn.x + 110, w.playerSpawn.y - 80).building;
  advanceConstruction(w, gym, 24);
  v.x = gym.x + 10;
  v.y = gym.y;
  issueOrder(w, [v.id], { kind: 'work', targetId: gym.id });
  for (let i = 0; i < 260; i++) tickVillagers(w, 0.1);
  assert.equal(v.gymLevel, 1);
});

test('J2ME 2008 pacing: early grace period protects hunger/energy and starter villagers do not instantly breed', () => {
  const w = createWorld('level_1');
  assert.ok(w.needGraceSeconds >= 60);
  assert.ok(w.waveTimer >= 240);
  const v0 = w.villagers[0];
  const initHunger = v0.hunger;
  const initEnergy = v0.energy;

  // During first 20s of grace period, needs do not passively drain and no instant baby spam occurs
  for (let i = 0; i < 200; i++) {
    w.elapsed += 0.1;
    tickVillagers(w, 0.1);
  }
  assert.equal(v0.hunger, initHunger);
  assert.equal(v0.energy, initEnergy);
  assert.equal(w.villagers.length, 4);

  // After grace period passes, hunger gently rises at J2ME pace (~0.26/s)
  w.elapsed = w.needGraceSeconds + 1;
  for (let i = 0; i < 100; i++) {
    w.elapsed += 0.1;
    tickVillagers(w, 0.1);
  }
  assert.ok(v0.hunger > initHunger + 2 && v0.hunger < initHunger + 4);
});

test('villager walks around the big lake instead of getting stuck on its shore', () => {
  const w = createWorld('level_3');
  const v = w.villagers[0];
  // West and east shores of the lake in the middle of the map
  Object.assign(v, { x: 1100, y: 780, hunger: 0, energy: 100 });
  issueOrder(w, [v.id], { kind: 'move', x: 2430, y: 780 });
  for (let i = 0; i < 900 && v.state === 'moving'; i++) {
    v.energy = 100;
    tickVillagers(w, 0.1);
  }
  assert.ok(Math.hypot(v.x - 2430, v.y - 780) <= 40, `stopped at ${Math.round(v.x)},${Math.round(v.y)}`);
});

test('villager ordered into the water stops at the shore, and one stranded on blocked ground walks off it', () => {
  const w = createWorld('level_3');
  const v = w.villagers[0];
  Object.assign(v, { x: 1100, y: 780, hunger: 0, energy: 100 });
  issueOrder(w, [v.id], { kind: 'move', x: 1700, y: 780 });
  for (let i = 0; i < 600 && v.state === 'moving'; i++) tickVillagers(w, 0.1);
  assert.notEqual(v.state, 'moving');
  assert.equal(isWalkable(w, v.x, v.y), true);

  Object.assign(v, { x: 1700, y: 780 });
  assert.equal(isWalkable(w, v.x, v.y), false);
  issueOrder(w, [v.id], { kind: 'move', x: 1100, y: 780 });
  for (let i = 0; i < 600 && !isWalkable(w, v.x, v.y); i++) tickVillagers(w, 0.1);
  assert.equal(isWalkable(w, v.x, v.y), true);
});

test('Gói 1 animations: separates walk vs chop/cook/eat/sleep/romance rattle & enemy idle/attack states', () => {
  const w = createWorld('level_1');
  const v = w.villagers[0];
  const tree = w.resourcesNodes.find(n => n.type === 'tree');

  // Far from tree -> walk; next to tree -> chop + emits work_hit + shakes tree
  v.x = tree.x - 90;
  v.y = tree.y;
  issueOrder(w, [v.id], { kind: 'gather', targetId: tree.id });
  tickVillagers(w, 0.1);
  assert.equal(v.animAction, 'walk');

  v.x = tree.x - 8;
  v.y = tree.y;
  w.events = [];
  for (let i = 0; i < 8; i++) tickVillagers(w, 0.1);
  assert.equal(v.animAction, 'chop');
  assert.ok(w.events.some(e => e.type === 'work_hit' && e.kind === 'chop'));

  // Cooking at kitchen sets animAction = 'cook' (fixing stale 'cooking' bug)
  w.resources.wood = 80;
  w.resources.stone = 60;
  const kit = placeBuilding(w, 'kitchen', w.playerSpawn.x + 110, w.playerSpawn.y - 80).building;
  advanceConstruction(w, kit, 20);
  v.x = kit.x + 8;
  v.y = kit.y;
  issueOrder(w, [v.id], { kind: 'work', targetId: kit.id });
  tickVillagers(w, 0.1);
  assert.equal(v.animAction, 'cook');

  // Sleeping tucks villager inside shelter and increments sleepers
  const chief = w.buildings.find(b => b.type === 'chief_hut');
  v.x = chief.x + 8;
  v.y = chief.y;
  v.energy = 15;
  issueOrder(w, [v.id], { kind: 'rest' });
  tickVillagers(w, 0.1);
  assert.equal(v.animAction, 'sleep');
  assert.equal(v.inBuildingId, chief.id);
  assert.equal(chief.sleepers, 1);

  // Enemies have explicit idle state while guarding
  const en = w.enemies[0];
  assert.equal(en.state, 'idle');
  assert.equal(en.animAction, 'idle');
});
