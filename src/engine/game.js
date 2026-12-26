import { BUILDING_SPECS, DAY_LENGTH_SECONDS, RESOURCE_NODE_SPECS } from '../config/constants.js';
import { getLevelConfig } from '../config/levels.js';
import { createFogGrid, isWalkable, nextEntityId, pushEvent, updateFog } from './world.js';
import { depositResource, tickEconomy } from './economy.js';
import { tickVillagers } from './villagers.js';
import { tickCombat, tickEnemyAI, tickWildlife } from './combat.js';

export const SAVE_KEY = 'prehistoric_tribes_save_v1';
export const SAVE_VERSION = 2;

export function checkWinLose(world) {
  const hasChiefHut = world.buildings.some(b => b.type === 'chief_hut' && b.hp > 0);
  if (!hasChiefHut || world.villagers.length === 0) {
    return 'defeat';
  }

  if (world.isSandbox) {
    return 'playing';
  }

  const enemyChiefAlive = world.enemyBuildings.some(b => b.type === 'enemy_chief_hut' && b.hp > 0);

  if (world.levelId === 'level_1') {
    const hasHut = world.buildings.some(b => b.type === 'hut' && b.completed && b.hp > 0);
    const hasKitchen = world.buildings.some(b => b.type === 'kitchen' && b.completed && b.hp > 0);
    if (hasHut && hasKitchen && world.villagers.length >= 6 && !enemyChiefAlive) {
      return 'victory';
    }
    return 'playing';
  }

  if (world.levelId === 'level_2') {
    return enemyChiefAlive ? 'playing' : 'victory';
  }

  if (world.levelId === 'level_3') {
    return world.enemyBuildings.length === 0 ? 'victory' : 'playing';
  }

  if (world.levelId === 'level_4') {
    const hasUpgraded = world.buildings.some(b => b.completed && (b.level || 1) >= 2 && b.hp > 0);
    return hasUpgraded && world.enemyBuildings.length === 0 ? 'victory' : 'playing';
  }

  if (world.levelId === 'level_5') {
    return world.villagers.length >= 8 && world.enemyBuildings.length === 0 ? 'victory' : 'playing';
  }

  return enemyChiefAlive ? 'playing' : 'victory';
}

function maybeRegrowSandboxResources(world) {
  if (!world.isSandbox) return;
  const trees = world.resourcesNodes.filter(n => n.type === 'tree').length;
  const rocks = world.resourcesNodes.filter(n => n.type === 'rock').length;
  if (trees < 8) {
    const x = 140 + ((world.nextId * 173) % (world.width - 280));
    const y = 140 + ((world.nextId * 251) % (world.height - 280));
    if (isWalkable(world, x, y)) {
      world.resourcesNodes.push({
        id: nextEntityId(world, 'res'),
        type: 'tree',
        resource: 'wood',
        x,
        y,
        amount: RESOURCE_NODE_SPECS.tree.amount,
        maxAmount: RESOURCE_NODE_SPECS.tree.amount,
        radius: RESOURCE_NODE_SPECS.tree.radius,
        infinite: false,
      });
    }
  }
  if (rocks < 4) {
    const x = 160 + ((world.nextId * 211) % (world.width - 320));
    const y = 160 + ((world.nextId * 197) % (world.height - 320));
    if (isWalkable(world, x, y)) {
      world.resourcesNodes.push({
        id: nextEntityId(world, 'res'),
        type: 'rock',
        resource: 'stone',
        x,
        y,
        amount: RESOURCE_NODE_SPECS.rock.amount,
        maxAmount: RESOURCE_NODE_SPECS.rock.amount,
        radius: RESOURCE_NODE_SPECS.rock.radius,
        infinite: false,
      });
    }
  }
}

export function stepWorld(world, rawDt) {
  if (!world || world.status !== 'playing' || world.paused) return;
  if (!Number.isFinite(rawDt) || rawDt <= 0) return;

  // Clamp dt to protect against background-tab frame spikes (Review Focus #5a)
  const dt = Math.min(rawDt, 0.1);

  world.elapsed += dt;
  world.day = Math.floor(world.elapsed / DAY_LENGTH_SECONDS) + 1;

  tickEconomy(world, dt);
  tickVillagers(world, dt);
  tickWildlife(world, dt);
  tickCombat(world, dt);
  tickEnemyAI(world, dt);
  updateFog(world);

  if (world.villagers.length > world.stats.peakPop) {
    world.stats.peakPop = world.villagers.length;
  }

  if (world.isSandbox) {
    maybeRegrowSandboxResources(world);
    if (!world.sandboxCampBonusGiven && world.enemyBuildings.length === 0) {
      world.sandboxCampBonusGiven = true;
      depositResource(world, 'wood', 30);
      depositResource(world, 'stone', 25);
      depositResource(world, 'cookedFood', 15);
      pushEvent(world, 'camp_cleared_bonus', {});
    }
  }

  const nextStatus = checkWinLose(world);
  if (nextStatus !== world.status) {
    world.status = nextStatus;
    pushEvent(world, nextStatus, { day: world.day, stats: { ...world.stats } });
  }
}

function isValidWorldShape(w) {
  if (!w || typeof w !== 'object') return false;
  if (typeof w.levelId !== 'string') return false;
  try {
    getLevelConfig(w.levelId);
  } catch {
    return false;
  }
  if (!Number.isFinite(w.width) || w.width <= 0 || !Number.isFinite(w.height) || w.height <= 0) {
    return false;
  }
  if (!Number.isFinite(w.elapsed) || !Number.isFinite(w.day) || !Number.isFinite(w.nextId) || !Number.isFinite(w.waveTimer)) {
    return false;
  }
  if (!['playing', 'victory', 'defeat'].includes(w.status)) return false;
  if (
    !Array.isArray(w.villagers) ||
    !Array.isArray(w.buildings) ||
    !Array.isArray(w.resourcesNodes) ||
    !Array.isArray(w.mammothZones)
  ) {
    return false;
  }
  if (
    !w.resources ||
    !['wood', 'stone', 'rawFood', 'cookedFood'].every(k => Number.isFinite(w.resources[k]))
  ) {
    return false;
  }
  if (
    !w.weapons ||
    typeof w.weapons !== 'object' ||
    !Number.isFinite(w.weapons.club) ||
    !Number.isFinite(w.weapons.spear)
  ) {
    return false;
  }
  if (!w.stats || typeof w.stats !== 'object' || !Number.isFinite(w.stats.peakPop)) {
    return false;
  }
  if (!w.playerSpawn || !Number.isFinite(w.playerSpawn.x) || !Number.isFinite(w.playerSpawn.y)) {
    return false;
  }
  if (!w.nameCursor || typeof w.nameCursor !== 'object') return false;
  if (!w.waveConfig || typeof w.waveConfig !== 'object' || !Number.isFinite(w.waveConfig.intervalSeconds)) {
    return false;
  }
  if (w.buildings.some(b => !b || !BUILDING_SPECS[b.type])) return false;
  return true;
}

export function getSafeStorage(
  getter = () => (typeof window !== 'undefined' ? window.localStorage : null)
) {
  try {
    const s = getter();
    return s && typeof s.getItem === 'function' && typeof s.setItem === 'function' ? s : null;
  } catch {
    return null;
  }
}

export function prepareLoadedWorld(loaded) {
  if (!loaded || !loaded.world) return null;
  const world = loaded.world;
  if (world.status === 'playing') {
    world.paused = false;
    return {
      world,
      progress: loaded.progress,
      resumable: true,
      shouldShowEndModal: false,
    };
  }
  return {
    world,
    progress: loaded.progress,
    resumable: false,
    shouldShowEndModal: true,
  };
}

export function serializeWorld(world) {
  const snapshot = { ...world, events: [] };
  return JSON.stringify(snapshot);
}

export function deserializeWorld(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isValidWorldShape(parsed)) return null;
    parsed.events = [];
    if (!Array.isArray(parsed.enemyBuildings)) parsed.enemyBuildings = [];
    if (!Array.isArray(parsed.enemies)) parsed.enemies = [];
    if (!Array.isArray(parsed.mammoths)) parsed.mammoths = [];
    if (!Array.isArray(parsed.wildlife)) parsed.wildlife = [];
    if (!Array.isArray(parsed.wildlifeSpawns)) {
      parsed.wildlifeSpawns = structuredClone(getLevelConfig(parsed.levelId).wildlifeSpawns || []);
    }
    if (!Number.isFinite(parsed.wildlifeRespawnTimer)) parsed.wildlifeRespawnTimer = 0;
    if (!Number.isFinite(parsed.tigerWarningCooldown)) parsed.tigerWarningCooldown = 0;
    parsed.callToArmsActive = Boolean(parsed.callToArmsActive);
    if (!Array.isArray(parsed.traps)) parsed.traps = [];
    if (!Array.isArray(parsed.spellEffects)) parsed.spellEffects = [];
    if (!parsed.spellCooldowns || typeof parsed.spellCooldowns !== 'object') {
      parsed.spellCooldowns = { healing: 0, defence: 0, love_potion: 0, disease: 0 };
    }
    if (!Number.isFinite(parsed.resources.bones)) parsed.resources.bones = 0;
    for (const k of ['club', 'stone_throw', 'spear', 'stone_axe', 'bone_mace', 'tomahawk']) {
      if (!Number.isFinite(parsed.weapons[k])) parsed.weapons[k] = 0;
    }
    if (!Array.isArray(parsed.projectiles)) parsed.projectiles = [];
    if (!Array.isArray(parsed.flowers)) parsed.flowers = [];
    if (!parsed.fog || !Array.isArray(parsed.fog.explored)) {
      parsed.fog = createFogGrid(parsed.width, parsed.height, 32);
      updateFog(parsed);
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveGameState(storage, world, progress = { unlockedLevels: ['level_1'] }) {
  if (!storage || typeof storage.setItem !== 'function' || !world) return false;
  try {
    const payload = {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      world: JSON.parse(serializeWorld(world)),
      progress: {
        unlockedLevels: Array.isArray(progress?.unlockedLevels)
          ? [...new Set(progress.unlockedLevels)]
          : ['level_1'],
        bestSandboxDay: Number(progress?.bestSandboxDay || 0),
      },
    };
    storage.setItem(SAVE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadGameState(storage) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    if (!payload || ![1, SAVE_VERSION].includes(payload.version)) return null;
    const progress = {
      unlockedLevels: Array.isArray(payload.progress?.unlockedLevels)
        ? payload.progress.unlockedLevels
        : ['level_1'],
      bestSandboxDay: Number(payload.progress?.bestSandboxDay || 0),
    };
    // Version 1 games were played on different maps: keep the unlocked levels, drop the game in progress
    if (payload.version === 1) return { world: null, progress };
    if (!isValidWorldShape(payload.world)) return null;
    const world = deserializeWorld(JSON.stringify(payload.world));
    if (!world) return null;
    return { world, progress };
  } catch {
    return null;
  }
}
