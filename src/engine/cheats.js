import { UNIT_SPECS, WEAPON_SPECS } from '../config/constants.js';
import { LEVELS } from '../config/levels.js';
import { advanceConstruction } from './economy.js';
import { reachablePoint } from './tilemap.js';
import { calcVillagerMaxHp } from './villagers.js';
import { createVillager, pushEvent, updateFog } from './world.js';

export const CHEAT_RESOURCE_KEYS = ['wood', 'stone', 'cookedFood', 'rawFood', 'bones'];
export const CHEAT_WEAPON_KEYS = Object.keys(WEAPON_SPECS);

export function sanitizeCheatNumber(value, { min = 0, max = 99999 } = {}) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.floor(num);
  return Math.max(min, Math.min(max, intVal));
}

export function applyCheatResources(world, values = {}, mode = 'add') {
  if (!world?.resources) return { changed: 0, resources: {} };
  let changed = 0;
  for (const key of CHEAT_RESOURCE_KEYS) {
    if (!(key in values)) continue;
    const parsed = sanitizeCheatNumber(values[key], { min: 0, max: 99999 });
    if (parsed === null) continue;
    const before = Number(world.resources[key] || 0);
    const next = mode === 'set' ? parsed : Math.min(99999, before + parsed);
    world.resources[key] = next;
    changed += 1;
  }
  return { changed, resources: { ...world.resources } };
}

export function applyCheatWeapons(world, values = {}, mode = 'add') {
  if (!world) return { changed: 0, weapons: {} };
  if (!world.weapons) world.weapons = {};
  let changed = 0;
  for (const key of CHEAT_WEAPON_KEYS) {
    if (!(key in values)) continue;
    const parsed = sanitizeCheatNumber(values[key], { min: 0, max: 9999 });
    if (parsed === null) continue;
    const before = Number(world.weapons[key] || 0);
    const next = mode === 'set' ? parsed : Math.min(9999, before + parsed);
    world.weapons[key] = next;
    changed += 1;
  }
  return { changed, weapons: { ...world.weapons } };
}

export function spawnCheatVillagers(
  world,
  { count = 1, role = 'worker', ageStage = 'adult', starLevel = 0, gender = 'auto' } = {}
) {
  if (!world) return { spawned: 0, villagers: [] };
  const rawCount = sanitizeCheatNumber(count, { min: -999, max: 50 });
  if (rawCount === null || rawCount <= 0) {
    return { spawned: 0, villagers: [] };
  }
  const safeCount = Math.min(50, rawCount);
  const isBaby = ageStage === 'baby';
  const safeRole = isBaby || !UNIT_SPECS[role] ? 'worker' : role;
  const safeStars = isBaby ? 0 : sanitizeCheatNumber(starLevel, { min: 0, max: 5 }) ?? 0;
  const spec = UNIT_SPECS[safeRole] || UNIT_SPECS.worker;

  const chiefHut = world.buildings?.find(b => b.type === 'chief_hut' && b.hp > 0);
  const anchor = chiefHut || world.playerSpawn || { x: world.width / 2, y: world.height / 2 };

  const spawnedList = [];
  for (let i = 0; i < safeCount; i++) {
    const ring = 1 + Math.floor(i / 10);
    const angle = ((i % 10) / Math.min(10, safeCount)) * Math.PI * 2 + ring * 0.35;
    const radius = 58 + ring * 22;
    const rawX = Math.max(40, Math.min(world.width - 40, Math.round(anchor.x + Math.cos(angle) * radius)));
    const rawY = Math.max(40, Math.min(world.height - 40, Math.round(anchor.y + Math.sin(angle) * radius)));
    const pt = reachablePoint(world, rawX, rawY);

    const g = gender === 'M' || gender === 'F' ? gender : i % 2 === 0 ? 'M' : 'F';
    const v = createVillager(world, {
      x: Math.round(pt.x),
      y: Math.round(pt.y),
      gender: g,
      ageStage: isBaby ? 'baby' : 'adult',
      role: safeRole,
    });

    if (!isBaby && safeStars > 0) {
      v.gymLevel = safeStars;
      if (spec.ranged) {
        v.rangeLevel = safeStars;
        v.skills.ranged = Math.max(v.skills.ranged, safeStars);
      } else {
        v.skills.melee = Math.max(v.skills.melee, safeStars);
      }
      v.maxHp = calcVillagerMaxHp(safeRole, safeStars);
      v.hp = v.maxHp;
    }

    world.villagers.push(v);
    spawnedList.push(v);
  }

  if (world.stats && world.villagers.length > (world.stats.peakPop || 0)) {
    world.stats.peakPop = world.villagers.length;
  }
  updateFog(world);
  pushEvent(world, 'cheat_spawn_villagers', { count: spawnedList.length, role: safeRole });
  return { spawned: spawnedList.length, villagers: spawnedList };
}

export function cheatRevealMap(world) {
  if (!world?.fog?.explored) return false;
  world.fog.explored.fill(1);
  return true;
}

export function cheatFinishAllBuildings(world) {
  if (!world?.buildings) return 0;
  let affected = 0;
  for (const b of world.buildings) {
    if (b.hp <= 0) continue;
    let touched = false;
    if (!b.completed) {
      advanceConstruction(world, b, 99999);
      touched = true;
    }
    if (b.upgrading) {
      advanceConstruction(world, b, 99999);
      touched = true;
    }
    if (b.hp < b.maxHp) {
      b.hp = b.maxHp;
      touched = true;
    }
    if (touched) affected += 1;
  }
  updateFog(world);
  return affected;
}

export function cheatFullRestoreTribe(world) {
  if (!world?.villagers) return 0;
  let count = 0;
  for (const v of world.villagers) {
    if (v.hp <= 0) continue;
    v.hp = v.maxHp;
    v.hunger = 0;
    v.energy = 100;
    v.mood = 100;
    v.diseaseTimer = 0;
    count += 1;
  }
  return count;
}

export function cheatResetSpellCooldowns(world) {
  if (!world) return false;
  if (!world.spellCooldowns) {
    world.spellCooldowns = { healing: 0, defence: 0, love_potion: 0, disease: 0 };
    return true;
  }
  for (const key of Object.keys(world.spellCooldowns)) {
    world.spellCooldowns[key] = 0;
  }
  return true;
}

export function cheatClearEnemies(world) {
  if (!world?.enemies) return 0;
  const count = world.enemies.length;
  world.enemies = [];
  return count;
}

export function cheatUnlockAllLevels(progress = {}) {
  const allIds = LEVELS.map(l => l.id);
  const existing = Array.isArray(progress.unlockedLevels) ? progress.unlockedLevels : [];
  const merged = Array.from(new Set([...existing, ...allIds]));
  return {
    ...progress,
    unlockedLevels: merged,
  };
}
