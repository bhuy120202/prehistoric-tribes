import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/engine/world.js';
import { equipWeapon, issueOrder } from '../src/engine/villagers.js';
import { getEffectiveStats, tickWildlife, tickCombat, tickEnemyAI } from '../src/engine/combat.js';

test('Gym level scales warrior maxHp (+20%/lvl) and atk (+25%/lvl)', () => {
  const base = getEffectiveStats({ role: 'club', gymLevel: 0 });
  const lv2 = getEffectiveStats({ role: 'club', gymLevel: 2 });
  assert.equal(base.maxHp, 115);
  assert.equal(base.atk, 14);
  assert.equal(lv2.maxHp, Math.round(115 * 1.4));
  assert.equal(lv2.atk, Math.round(14 * 1.5));
});

test('spear warrior fires projectile at enemy and kills enemy cannibal', () => {
  const w = createWorld('level_1');
  w.weapons.spear = 1;
  const v = w.villagers[0];
  equipWeapon(w, v.id, 'spear');
  const enemy = w.enemies[0];
  v.x = 500; v.y = 500;
  enemy.x = 610; enemy.y = 500; // within 150px spear range
  enemy.hp = 20;

  issueOrder(w, [v.id], { kind: 'attack', targetId: enemy.id });
  let sawProjectile = false;
  for (let i = 0; i < 40; i++) {
    tickCombat(w, 0.1);
    if (w.projectiles.length > 0) sawProjectile = true;
  }
  assert.equal(sawProjectile, true);
  assert.equal(w.enemies.some(e => e.id === enemy.id), false);
});

test('[Review Focus #5b] villager clears stale target cleanly when enemy disappears mid-chase', () => {
  const w = createWorld('level_1');
  const v = w.villagers[0];
  const enemy = w.enemies[0];
  issueOrder(w, [v.id], { kind: 'attack', targetId: enemy.id });
  w.enemies = []; // target removed externally
  tickCombat(w, 0.1);
  assert.equal(v.targetId, null);
  assert.equal(v.state, 'idle');
});

test('hunting a mammoth kills it and yields 25 rawFood (or meat carcass)', () => {
  const w = createWorld('level_2');
  const mammoth = w.mammoths[0];
  assert.ok(mammoth, 'level_2 must have mammoths');
  const v = w.villagers[0];
  w.weapons.club = 1;
  equipWeapon(w, v.id, 'club');
  v.x = mammoth.x - 18;
  v.y = mammoth.y;
  mammoth.hp = 14;
  const startRaw = w.resources.rawFood;

  issueOrder(w, [v.id], { kind: 'attack', targetId: mammoth.id });
  for (let i = 0; i < 25; i++) {
    tickCombat(w, 0.1);
    tickWildlife(w, 0.1);
  }
  assert.equal(w.mammoths.some(m => m.id === mammoth.id), false);
  assert.ok(w.resources.rawFood > startRaw || w.resourcesNodes.some(n => n.type === 'meat'));
});

test('enemy raid wave triggers warning horn 8s before spawning raiders that march toward player village', () => {
  const w = createWorld('level_1');
  const initialEnemies = w.enemies.length;
  w.waveTimer = 7.5; // inside 8s warning window
  tickEnemyAI(w, 0.2);
  assert.ok(w.events.some(e => e.type === 'raid_warning'));

  for (let i = 0; i < 85; i++) tickEnemyAI(w, 0.1);
  assert.ok(w.enemies.length > initialEnemies, 'raiders should spawn when wave timer hits 0');
  assert.ok(w.events.some(e => e.type === 'raid_started'));
});
