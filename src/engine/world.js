import {
  ANIMAL_SPECS,
  BUILDING_SPECS,
  ENEMY_BUILDING_SPECS,
  ENEMY_SPECS,
  INITIAL_BREED_COOLDOWN_SECONDS,
  MAMMOTH_SPEC,
  RESOURCE_NODE_SPECS,
  UNIT_SPECS,
  VILLAGER_NAMES,
} from '../config/constants.js';
import { getScenery, isWalkable, reachablePoint } from './tilemap.js';

import { getLevelConfig } from '../config/levels.js';

export { isWalkable };

export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function nextEntityId(world, prefix = 'e') {
  world.nextId += 1;
  return `${prefix}_${world.nextId}`;
}

export function pushEvent(world, type, payload = {}) {
  world.events.push({ type, time: world.elapsed, ...payload });
  if (world.events.length > 200) {
    world.events.splice(0, world.events.length - 200);
  }
}

export function getEntityById(world, id) {
  if (!id) return null;
  for (const list of [
    world.villagers,
    world.buildings,
    world.enemyBuildings,
    world.enemies,
    world.mammoths,
    world.wildlife || [],
    world.resourcesNodes,
  ]) {
    const found = list.find(item => item.id === id);
    if (found) return found;
  }
  return null;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function pickName(world, gender) {
  const pool = VILLAGER_NAMES[gender] || VILLAGER_NAMES.M;
  const idx = world.nameCursor[gender] % pool.length;
  world.nameCursor[gender] += 1;
  return pool[idx];
}

export function createVillager(
  world,
  { x, y, gender, ageStage = 'adult', role = 'worker', breedCooldown = 0, isChief = false }
) {
  const spec = UNIT_SPECS[role] || UNIT_SPECS.worker;
  return {
    id: nextEntityId(world, 'v'),
    name: pickName(world, gender),
    gender,
    ageStage,
    role,
    isChief: Boolean(isChief),
    x,
    y,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    hunger: 15,
    energy: 92,
    mood: 76,
    gymLevel: 0,
    gymProgress: 0,
    rangeLevel: 0,
    rangeProgress: 0,
    skills: { harvest: 1, build: 1, melee: 1, ranged: 1, craft: 1 },
    age: ageStage === 'baby' ? 0 : 40,
    breedCooldown,
    state: ageStage === 'baby' ? 'baby' : 'idle',
    targetId: null,
    targetX: null,
    targetY: null,
    lastNodeType: null,
    carryType: null,
    carryAmount: 0,
    workTimer: 0,
    attackTimer: 0,
    idleTimer: 3.5,
    partnerId: null,
    romanceHutId: null,
    romanceTimer: 0,
    facing: 1,
    bubble: null,
    animAction: ageStage === 'baby' ? 'walk' : 'idle',
    attackAnim: 0,
    hitFlash: 0,
    eatTimer: 0,
    inBuildingId: null,
    actionFxTimer: 0,
    defenceBuffTimer: 0,
    diseaseTimer: 0,
    stealthed: false,
  };
}

export function createEnemy(world, type, x, y, mode = 'guard') {
  const spec = ENEMY_SPECS[type] || ENEMY_SPECS.cannibal_club;
  return {
    id: nextEntityId(world, 'en'),
    type: spec.type,
    nameVi: spec.nameVi,
    x,
    y,
    homeX: x,
    homeY: y,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    mode, // 'guard' | 'raid'
    state: mode === 'raid' ? 'moving' : 'idle',
    animAction: mode === 'raid' ? 'walk' : 'idle',
    targetId: null,
    attackTimer: 0,
    attackAnim: 0,
    hitFlash: 0,
    rootTimer: 0,
    slowTimer: 0,
    diseaseTimer: 0,
    facing: -1,
  };
}

export function createWildlife(world, type, x, y) {
  const spec = ANIMAL_SPECS[type] || ANIMAL_SPECS.deer;
  const pt = reachablePoint(world, x, y);
  return {
    id: nextEntityId(world, 'wild'),
    type: spec.type,
    nameVi: spec.nameVi,
    x: pt.x,
    y: pt.y,
    homeX: pt.x,
    homeY: pt.y,
    zoneRadius: 120,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    radius: spec.radius,
    wanderX: pt.x,
    wanderY: pt.y,
    wanderTimer: 2.5,
    aggroTargetId: null,
    fleeTimer: 0,
    attackTimer: 0,
    attackAnim: 0,
    hitFlash: 0,
    animAction: 'idle',
    facing: 1,
  };
}

export function createMammoth(world, zone, rng) {
  const angle = rng() * Math.PI * 2;
  const r = rng() * zone.radius * 0.7;
  const rawX = Math.max(60, Math.min(world.width - 60, zone.x + Math.cos(angle) * r));
  const rawY = Math.max(60, Math.min(world.height - 60, zone.y + Math.sin(angle) * r));
  const pt = reachablePoint(world, rawX, rawY);
  const x = Math.round(pt.x);
  const y = Math.round(pt.y);
  return {
    id: nextEntityId(world, 'mam'),
    nameVi: MAMMOTH_SPEC.nameVi,
    x,
    y,
    homeX: zone.x,
    homeY: zone.y,
    zoneRadius: zone.radius,
    hp: MAMMOTH_SPEC.maxHp,
    maxHp: MAMMOTH_SPEC.maxHp,
    wanderX: x,
    wanderY: y,
    wanderTimer: 2 + rng() * 3,
    aggroTargetId: null,
    attackTimer: 0,
    attackAnim: 0,
    hitFlash: 0,
    animAction: 'idle',
    facing: rng() > 0.5 ? 1 : -1,
  };
}

export function createFogGrid(width, height, cellSize = 32) {
  const cols = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  return {
    cellSize,
    cols,
    rows,
    explored: new Array(cols * rows).fill(0),
  };
}

export function revealFogAround(world, x, y, radius = 260) {
  const fog = world?.fog;
  if (!fog || !Array.isArray(fog.explored)) return;
  const { cellSize, cols, rows, explored } = fog;
  const minC = Math.max(0, Math.floor((x - radius) / cellSize));
  const maxC = Math.min(cols - 1, Math.floor((x + radius) / cellSize));
  const minR = Math.max(0, Math.floor((y - radius) / cellSize));
  const maxR = Math.min(rows - 1, Math.floor((y + radius) / cellSize));
  const r2 = radius * radius;
  for (let r = minR; r <= maxR; r++) {
    const cy = (r + 0.5) * cellSize;
    for (let c = minC; c <= maxC; c++) {
      const cx = (c + 0.5) * cellSize;
      const dx = cx - x;
      const dy = cy - y;
      if (dx * dx + dy * dy <= r2) {
        explored[r * cols + c] = 1;
      }
    }
  }
}

export function updateFog(world) {
  if (!world?.fog) return;
  for (const b of world.buildings) {
    if (b.hp <= 0) continue;
    let vis = 260;
    if (b.type === 'chief_hut') vis = 390;
    else if (b.type === 'tower' && b.completed) vis = b.level >= 2 ? 520 : 440;
    revealFogAround(world, b.x, b.y, vis);
  }
  for (const v of world.villagers) {
    if (v.hp > 0) {
      const vis = v.role === 'scout' ? 380 : 240;
      revealFogAround(world, v.x, v.y, vis);
    }
  }
}

export function isPointExplored(world, x, y) {
  const fog = world?.fog;
  if (!fog || !Array.isArray(fog.explored)) return true;
  const c = Math.max(0, Math.min(fog.cols - 1, Math.floor(x / fog.cellSize)));
  const r = Math.max(0, Math.min(fog.rows - 1, Math.floor(y / fog.cellSize)));
  return fog.explored[r * fog.cols + c] === 1;
}

export function createWorld(levelId) {
  const level = getLevelConfig(levelId);
  const rng = createRng(level.seed);

  const world = {
    levelId: level.id,
    levelNameVi: level.nameVi,
    objectiveVi: level.objectiveVi,
    isSandbox: Boolean(level.isSandbox),
    seed: level.seed,
    rngState: level.seed,
    width: level.width,
    height: level.height,
    playerSpawn: { ...level.playerSpawn },
    nextId: 0,
    nameCursor: { M: 0, F: 0 },
    elapsed: 0,
    day: 1,
    status: 'playing', // 'playing' | 'victory' | 'defeat'
    paused: false,
    speed: 1,
    resources: { bones: 0, ...level.startResources },
    weapons: {
      club: 0,
      stone_throw: 0,
      spear: 0,
      stone_axe: 0,
      bone_mace: 0,
      tomahawk: 0,
      ...level.startWeapons,
    },
    buildings: [],
    enemyBuildings: [],
    villagers: [],
    enemies: [],
    mammoths: [],
    wildlife: [],
    traps: [],
    spellEffects: [],
    spellCooldowns: { healing: 0, defence: 0, love_potion: 0, disease: 0 },
    callToArmsActive: false,
    mammothZones: structuredClone(level.mammothZones),
    maxMammoths: level.maxMammoths,
    mammothRespawnTimer: 0,
    wildlifeSpawns: structuredClone(level.wildlifeSpawns || []),
    wildlifeRespawnTimer: 0,
    tigerWarningCooldown: 0,
    resourcesNodes: [],
    flowers: [],
    fog: createFogGrid(level.width, level.height, 32),
    projectiles: [],
    events: [],
    waveConfig: { ...level.waveConfig },
    needGraceSeconds: level.needGraceSeconds || 0,
    waveNumber: 0,
    waveTimer: level.waveConfig.firstWaveSeconds,
    waveWarningSent: false,
    sandboxCampBonusGiven: false,
    stats: {
      peakPop: level.startVillagers.male + level.startVillagers.female,
      enemiesDefeated: 0,
      babiesBorn: 0,
      mammothsHunted: 0,
    },
  };

  // Player Chief's Hut
  const chiefSpec = BUILDING_SPECS.chief_hut;
  world.buildings.push({
    id: nextEntityId(world, 'b'),
    type: 'chief_hut',
    x: level.playerSpawn.x,
    y: level.playerSpawn.y,
    hp: chiefSpec.maxHp,
    maxHp: chiefSpec.maxHp,
    radius: chiefSpec.radius,
    level: 1,
    completed: true,
    buildProgress: 0,
    upgrading: false,
    upgradeProgress: 0,
    staffCount: 0,
    workTimer: 0,
    fireTimer: 0,
    queueWeapon: 'club',
  });

  // Enemy Camp Buildings
  const eChief = level.enemyCamp.chiefHut;
  world.enemyBuildings.push({
    id: nextEntityId(world, 'eb'),
    type: 'enemy_chief_hut',
    x: eChief.x,
    y: eChief.y,
    hp: eChief.maxHp || ENEMY_BUILDING_SPECS.enemy_chief_hut.maxHp,
    maxHp: eChief.maxHp || ENEMY_BUILDING_SPECS.enemy_chief_hut.maxHp,
    radius: ENEMY_BUILDING_SPECS.enemy_chief_hut.radius,
    completed: true,
  });

  for (const wh of level.enemyCamp.warHuts || []) {
    world.enemyBuildings.push({
      id: nextEntityId(world, 'eb'),
      type: 'enemy_war_hut',
      x: wh.x,
      y: wh.y,
      hp: wh.maxHp || ENEMY_BUILDING_SPECS.enemy_war_hut.maxHp,
      maxHp: wh.maxHp || ENEMY_BUILDING_SPECS.enemy_war_hut.maxHp,
      radius: ENEMY_BUILDING_SPECS.enemy_war_hut.radius,
      completed: true,
    });
  }

  // Starting villagers around Chief's Hut (with settle-in cooldown so they don't immediately breed at t=6s)
  const totalStart = level.startVillagers.male + level.startVillagers.female;
  let vIdx = 0;
  for (let i = 0; i < level.startVillagers.male; i++) {
    const angle = (vIdx / totalStart) * Math.PI * 2;
    vIdx += 1;
    world.villagers.push(
      createVillager(world, {
        x: Math.round(level.playerSpawn.x + Math.cos(angle) * 65),
        y: Math.round(level.playerSpawn.y + Math.sin(angle) * 65),
        gender: 'M',
        isChief: i === 0,
        breedCooldown: INITIAL_BREED_COOLDOWN_SECONDS,
      })
    );
  }
  for (let i = 0; i < level.startVillagers.female; i++) {
    const angle = (vIdx / totalStart) * Math.PI * 2;
    vIdx += 1;
    world.villagers.push(
      createVillager(world, {
        x: Math.round(level.playerSpawn.x + Math.cos(angle) * 65),
        y: Math.round(level.playerSpawn.y + Math.sin(angle) * 65),
        gender: 'F',
        breedCooldown: INITIAL_BREED_COOLDOWN_SECONDS,
      })
    );
  }

  // Enemy camp guards
  const guards = level.enemyCamp.guards || [];
  for (let i = 0; i < guards.length; i++) {
    const angle = (i / Math.max(1, guards.length)) * Math.PI * 2 + 0.5;
    world.enemies.push(
      createEnemy(
        world,
        guards[i],
        Math.round(eChief.x + Math.cos(angle) * 78),
        Math.round(eChief.y + Math.sin(angle) * 78),
        'guard'
      )
    );
  }

  // Resources where the original map has them, nearest to the village first
  const scenery = getScenery(levelId);
  const fromSpawn = p => dist(p.x, p.y, level.playerSpawn.x, level.playerSpawn.y);
  for (const [type, spots] of [
    ['tree', scenery.trees],
    ['rock', scenery.rocks],
    ['berry', scenery.berries],
    ['fish', scenery.fishing],
  ]) {
    const spec = RESOURCE_NODE_SPECS[type];
    for (const spot of [...spots].sort((a, b) => fromSpawn(a) - fromSpawn(b))) {
      world.resourcesNodes.push({
        id: nextEntityId(world, 'res'),
        type,
        resource: spec.resource,
        x: spot.x,
        y: spot.y,
        amount: spec.amount,
        maxAmount: spec.amount,
        radius: spec.radius,
        infinite: Boolean(spec.infinite),
      });
    }
  }

  scenery.flowers.forEach((spot, i) => {
    world.flowers.push({
      id: nextEntityId(world, 'flw'),
      x: spot.x,
      y: spot.y,
      color: ['#ffee38', '#ff5ce0', '#ffffff', '#ff9f1c'][i % 4],
    });
  });

  // Mammoths & diverse 2008 wildlife (Deer, Wild Boar, Sabre-tooth Tiger)
  for (let i = 0; i < level.maxMammoths; i++) {
    const zone = level.mammothZones[i % level.mammothZones.length];
    world.mammoths.push(createMammoth(world, zone, rng));
  }
  for (const ws of level.wildlifeSpawns || []) {
    world.wildlife.push(createWildlife(world, ws.type, ws.x, ws.y));
  }

  // Reveal initial fog-of-war around player village
  updateFog(world);

  return world;
}
