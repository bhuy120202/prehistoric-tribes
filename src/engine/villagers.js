import {
  BABY_GROWTH_SECONDS,
  BREED_COOLDOWN_SECONDS,
  BUILDING_SPECS,
  NEED_RATES,
  RESOURCE_NODE_SPECS,
  ROMANCE_DURATION_SECONDS,
  UNIT_SPECS,
  WEAPON_SPECS,
} from '../config/constants.js';
import { createVillager, isWalkable, pushEvent } from './world.js';
import { reachablePoint, steer } from './tilemap.js';
import { advanceConstruction, depositResource, getPopulationStats } from './economy.js';

const WEAPON_PRIORITY = ['bone_mace', 'stone_axe', 'tomahawk', 'spear', 'club', 'stone_throw'];

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function ensureSkills(v) {
  if (!v.skills || typeof v.skills !== 'object') {
    v.skills = { harvest: 1, build: 1, melee: 1, ranged: 1, craft: 1 };
  }
  return v.skills;
}

export function gainSkill(v, key, amount) {
  const s = ensureSkills(v);
  if (!(key in s)) return;
  s[key] = Math.min(5, (s[key] || 1) + amount);
}

export function getSkillMult(v, key) {
  const s = ensureSkills(v);
  const lvl = Math.max(1, Math.floor(s[key] || 1));
  return 1 + (lvl - 1) * 0.14;
}

export function getBestSkill(v) {
  const s = ensureSkills(v);
  let bestKey = 'harvest';
  let bestVal = 1;
  for (const [k, val] of Object.entries(s)) {
    if (val > bestVal) {
      bestVal = val;
      bestKey = k;
    }
  }
  return { key: bestKey, level: Math.floor(bestVal) };
}

export function getChief(world) {
  if (!world?.villagers) return null;
  return world.villagers.find(v => v.isChief && v.ageStage === 'adult' && v.hp > 0) || null;
}

export function electChief(world, villagerId) {
  if (!world?.villagers) return false;
  const target = world.villagers.find(v => v.id === villagerId && v.ageStage === 'adult' && v.hp > 0);
  if (!target) return false;
  for (const v of world.villagers) v.isChief = false;
  target.isChief = true;
  target.mood = Math.min(100, target.mood + 15);
  pushEvent(world, 'chief_elected', { villagerId: target.id, name: target.name, x: target.x, y: target.y });
  return true;
}

export function getChiefAuraMult(world, villager) {
  const chief = getChief(world);
  if (!chief || !villager) return 1;
  if (chief.id === villager.id || dist(chief.x, chief.y, villager.x, villager.y) <= 155) {
    return 1.2;
  }
  return 1;
}

export function calcVillagerMaxHp(role, gymLevel = 0) {
  const base = (UNIT_SPECS[role] || UNIT_SPECS.worker).maxHp;
  return Math.round(base * (1 + 0.2 * gymLevel));
}

export function moveTowards(world, entity, tx, ty, speed, dt) {
  const dest = reachablePoint(world, tx, ty);
  const goal = steer(world, entity, dest.x, dest.y);
  const dx = goal.x - entity.x;
  const dy = goal.y - entity.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-4) return true;

  entity.facing = dx >= 0 ? 1 : -1;
  const step = Math.min(d, speed * dt);
  const baseAngle = Math.atan2(dy, dx);
  const tryAngles = [0, 0.55, -0.55, 1.05, -1.05, 1.5, -1.5];
  // A unit pushed or spawned onto blocked ground must be able to walk back off it
  const stranded = !isWalkable(world, entity.x, entity.y);
  let moved = false;
  for (const delta of tryAngles) {
    const a = baseAngle + delta;
    const nx = Math.max(24, Math.min(world.width - 24, entity.x + Math.cos(a) * step));
    const ny = Math.max(24, Math.min(world.height - 24, entity.y + Math.sin(a) * step));
    if (stranded || isWalkable(world, nx, ny)) {
      entity.x = nx;
      entity.y = ny;
      moved = true;
      break;
    }
  }
  if (!moved) {
    const nx = Math.max(24, Math.min(world.width - 24, entity.x + (dx / d) * step));
    const ny = Math.max(24, Math.min(world.height - 24, entity.y + (dy / d) * step));
    if (isWalkable(world, entity.x, ny)) entity.y = ny;
    else if (isWalkable(world, nx, entity.y)) entity.x = nx;
  }

  return dist(entity.x, entity.y, dest.x, dest.y) <= 8;
}

export function findNearestBuilding(world, x, y, types, completedOnly = true) {
  let best = null;
  let bestDist = Infinity;
  for (const b of world.buildings) {
    if (b.hp <= 0) continue;
    if (completedOnly && !b.completed) continue;
    if (types && !types.includes(b.type)) continue;
    const d = dist(x, y, b.x, b.y);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

export function clearRomance(world, v) {
  if (!v) return;
  const partnerId = v.partnerId;
  v.partnerId = null;
  v.romanceHutId = null;
  v.romanceTimer = 0;
  if (v.state === 'romancing') {
    v.state = 'idle';
    v.animAction = 'idle';
    v.inBuildingId = null;
    v.bubble = null;
  }
  if (partnerId) {
    const partner = world.villagers.find(p => p.id === partnerId);
    if (partner) {
      partner.partnerId = null;
      partner.romanceHutId = null;
      partner.romanceTimer = 0;
      if (partner.state === 'romancing') {
        partner.state = 'idle';
        partner.animAction = 'idle';
        partner.inBuildingId = null;
        partner.bubble = null;
      }
    }
  }
}

export function equipWeapon(world, villagerId, weaponType) {
  const validRoles = ['worker', 'scout', ...Object.keys(WEAPON_SPECS)];
  if (!validRoles.includes(weaponType)) return false;
  const v = world.villagers.find(item => item.id === villagerId);
  if (!v || v.ageStage !== 'adult' || v.hp <= 0) return false;
  if (v.role === weaponType) return true;

  if (weaponType !== 'worker' && weaponType !== 'scout') {
    if ((world.weapons[weaponType] || 0) < 1) return false;
    world.weapons[weaponType] -= 1;
  }

  // Refund previous weapon back to Armoury stockpile
  if (WEAPON_SPECS[v.role]) {
    world.weapons[v.role] = (world.weapons[v.role] || 0) + 1;
  }

  const ratio = v.maxHp > 0 ? v.hp / v.maxHp : 1;
  v.role = weaponType;
  v.stealthed = false;
  v.maxHp = calcVillagerMaxHp(v.role, v.gymLevel);
  v.hp = Math.max(1, Math.min(v.maxHp, Math.round(v.maxHp * ratio)));
  pushEvent(world, 'weapon_equipped', { villagerId: v.id, role: v.role, x: v.x, y: v.y });
  return true;
}

export function callToArms(world, rallyX = null, rallyY = null) {
  if (!world) return 0;
  const chiefHut = world.buildings.find(b => b.type === 'chief_hut') || world.playerSpawn;
  const rx = rallyX ?? chiefHut.x;
  const ry = rallyY ?? chiefHut.y;
  const adults = world.villagers.filter(
    v => v.ageStage === 'adult' && v.hp > 0 && !(v.role === 'scout' && v.stealthed)
  );
  world.callToArmsActive = true;

  let armed = 0;
  for (const v of adults) {
    if (v.role === 'worker') {
      for (const wKey of WEAPON_PRIORITY) {
        if ((world.weapons[wKey] || 0) > 0) {
          if (equipWeapon(world, v.id, wKey)) {
            armed += 1;
            break;
          }
        }
      }
    }
  }

  // Engage nearest enemy near village or rally around Chief Hut / target point
  const threat = world.enemies.find(e => e.hp > 0 && dist(e.x, e.y, rx, ry) <= 360);
  if (threat) {
    issueOrder(world, adults.map(v => v.id), { kind: 'attack', targetId: threat.id, x: threat.x, y: threat.y });
  } else {
    issueOrder(world, adults.map(v => v.id), { kind: 'move', x: rx, y: ry });
  }
  pushEvent(world, 'call_to_arms', { count: adults.length, armed, x: rx, y: ry });
  return adults.length;
}

export function backToWork(world) {
  if (!world) return 0;
  world.callToArmsActive = false;
  let released = 0;
  for (const v of world.villagers) {
    if (v.ageStage !== 'adult' || v.hp <= 0) continue;
    if (v.state === 'fighting' || v.state === 'moving') {
      v.state = 'idle';
      v.animAction = 'idle';
      v.targetId = null;
      v.targetX = null;
      v.targetY = null;
      v.bubble = null;
      released += 1;
    }
  }
  pushEvent(world, 'back_to_work', { count: released });
  return released;
}

export function issueOrder(world, unitIds, target) {
  if (!Array.isArray(unitIds) || !target) return;
  const adults = unitIds
    .map(id => world.villagers.find(v => v.id === id))
    .filter(v => v && v.ageStage === 'adult' && v.hp > 0);

  adults.forEach((v, idx) => {
    // Depressed villagers refuse ordinary work orders until cheered up (rest/disco allowed!)
    if (v.state === 'depressed' && !['rest', 'dance'].includes(target.kind)) {
      return;
    }
    clearRomance(world, v);
    v.bubble = null;
    v.workTimer = 0;
    v.eatTimer = 0;
    v.sleepTimer = 0;
    v.carryType = null;
    v.carryAmount = 0;
    v.inBuildingId = null;
    v.actionFxTimer = 0;

    if (target.kind === 'move') {
      const spreadAngle = (idx / Math.max(1, adults.length)) * Math.PI * 2;
      const spreadR = adults.length > 1 ? 18 + Math.floor(idx / 6) * 14 : 0;
      v.state = 'moving';
      v.targetId = null;
      v.targetX = Math.max(24, Math.min(world.width - 24, target.x + Math.cos(spreadAngle) * spreadR));
      v.targetY = Math.max(24, Math.min(world.height - 24, target.y + Math.sin(spreadAngle) * spreadR));
    } else if (target.kind === 'gather') {
      const node = world.resourcesNodes.find(n => n.id === target.targetId);
      if (!node) return;
      v.state = 'gathering';
      v.targetId = node.id;
      v.lastNodeType = node.type;
      v.targetX = node.x;
      v.targetY = node.y;
    } else if (target.kind === 'build') {
      const b = world.buildings.find(item => item.id === target.targetId);
      if (!b) return;
      v.state = 'building';
      v.targetId = b.id;
      v.targetX = b.x;
      v.targetY = b.y;
    } else if (target.kind === 'work') {
      const b = world.buildings.find(item => item.id === target.targetId);
      if (!b) return;
      if (!b.completed || b.upgrading) {
        v.state = 'building';
      } else if (['gym', 'range', 'pia'].includes(b.type)) {
        v.state = 'training';
      } else {
        v.state = 'working';
      }
      v.targetId = b.id;
      v.targetX = b.x;
      v.targetY = b.y;
    } else if (target.kind === 'attack') {
      v.state = 'fighting';
      v.targetId = target.targetId || null;
      v.targetX = target.x ?? null;
      v.targetY = target.y ?? null;
    } else if (target.kind === 'rest') {
      v.state = 'sleeping';
      v.targetId = null;
      v.bubble = 'sleep';
    } else if (target.kind === 'dance') {
      const disco =
        world.buildings.find(b => b.id === target.targetId && b.type === 'disco' && b.completed) ||
        findNearestBuilding(world, v.x, v.y, ['disco'], true);
      if (!disco) return;
      v.state = 'dancing';
      v.targetId = disco.id;
      v.targetX = disco.x;
      v.targetY = disco.y;
    }
  });
}

function findNearestResourceNode(world, x, y, type, maxDist = 280) {
  let best = null;
  let bestDist = maxDist;
  for (const node of world.resourcesNodes) {
    if (node.type !== type) continue;
    if (!node.infinite && node.amount <= 0) continue;
    const d = dist(x, y, node.x, node.y);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

function tryStartRomance(world, male) {
  if (male.gender !== 'M' || male.state !== 'idle') return false;
  if (
    male.mood < NEED_RATES.romanceMinMood ||
    male.hunger >= NEED_RATES.romanceMaxHunger ||
    male.energy <= NEED_RATES.romanceMinEnergy ||
    male.breedCooldown > 0
  ) {
    return false;
  }

  const pop = getPopulationStats(world);
  if (pop.current >= pop.cap) return false;

  const hut =
    findNearestBuilding(world, male.x, male.y, ['hut'], true) ||
    findNearestBuilding(world, male.x, male.y, ['chief_hut'], true);
  if (!hut) return false;

  const hutBusy = world.villagers.some(v => v.state === 'romancing' && v.romanceHutId === hut.id);
  if (hutBusy) return false;

  let bestFemale = null;
  let bestDist = 280;
  for (const cand of world.villagers) {
    if (cand.ageStage !== 'adult' || cand.gender !== 'F' || cand.state !== 'idle') continue;
    if (cand.partnerId || cand.breedCooldown > 0) continue;
    if (
      cand.mood < NEED_RATES.romanceMinMood ||
      cand.hunger >= NEED_RATES.romanceMaxHunger ||
      cand.energy <= NEED_RATES.romanceMinEnergy
    ) {
      continue;
    }
    const d = dist(male.x, male.y, cand.x, cand.y);
    if (d < bestDist) {
      bestDist = d;
      bestFemale = cand;
    }
  }

  if (!bestFemale) return false;

  male.state = 'romancing';
  male.partnerId = bestFemale.id;
  male.romanceHutId = hut.id;
  male.romanceTimer = 0;
  male.bubble = 'heart';

  bestFemale.state = 'romancing';
  bestFemale.partnerId = male.id;
  bestFemale.romanceHutId = hut.id;
  bestFemale.romanceTimer = 0;
  bestFemale.bubble = 'heart';

  pushEvent(world, 'romance_started', { hutId: hut.id, x: hut.x, y: hut.y });
  return true;
}

export function tickVillagers(world, dt) {
  if (dt <= 0) return;

  for (const b of world.buildings) {
    b.staffCount = 0;
    b.staffSkillMult = 1;
    b.rattling = false;
    b.sleepers = 0;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    if (b.shakeTimer > 0) b.shakeTimer = Math.max(0, b.shakeTimer - dt);
  }
  for (const eb of world.enemyBuildings) {
    if (eb.hitFlash > 0) eb.hitFlash = Math.max(0, eb.hitFlash - dt);
    if (eb.shakeTimer > 0) eb.shakeTimer = Math.max(0, eb.shakeTimer - dt);
  }

  // Pre-compute active staffCount & best craft skill per building so order of villagers never skews Disco/Kitchen/Armoury
  for (const v of world.villagers) {
    if (v.hp <= 0 || v.ageStage !== 'adult') continue;
    if (v.state !== 'working' && v.state !== 'training') continue;
    const b = world.buildings.find(item => item.id === v.targetId && item.completed && item.hp > 0);
    if (!b) continue;
    if (dist(v.x, v.y, b.x, b.y) <= b.radius + 16) {
      b.staffCount += 1;
      const mult = getSkillMult(v, 'craft');
      if (mult > b.staffSkillMult) b.staffSkillMult = mult;
    }
  }

  // Slowly regenerate berry bushes & decay node hit shakes
  for (const node of world.resourcesNodes) {
    if (node.shakeTimer > 0) node.shakeTimer = Math.max(0, node.shakeTimer - dt);
    if (node.type === 'berry' && node.amount < node.maxAmount) {
      node.amount = Math.min(node.maxAmount, node.amount + RESOURCE_NODE_SPECS.berry.regenRate * dt);
    }
  }

  // Clean up dead villagers (including Chief death penalty!)
  for (let i = world.villagers.length - 1; i >= 0; i--) {
    const v = world.villagers[i];
    if (v.hp <= 0) {
      clearRomance(world, v);
      const wasChief = Boolean(v.isChief);
      pushEvent(world, 'villager_died', {
        villagerId: v.id,
        name: v.name,
        role: v.role,
        gender: v.gender,
        facing: v.facing,
        wasChief,
        x: v.x,
        y: v.y,
      });
      world.villagers.splice(i, 1);
      if (wasChief) {
        for (const other of world.villagers) {
          other.mood = Math.max(0, other.mood - 20);
        }
        pushEvent(world, 'chief_died', { name: v.name, x: v.x, y: v.y });
      }
    }
  }

  for (const v of [...world.villagers]) {
    if (v.hp <= 0) continue;
    ensureSkills(v);
    if (v.attackAnim > 0) v.attackAnim = Math.max(0, v.attackAnim - dt);
    if (v.hitFlash > 0) v.hitFlash = Math.max(0, v.hitFlash - dt);
    if (v.defenceBuffTimer > 0) v.defenceBuffTimer = Math.max(0, v.defenceBuffTimer - dt);
    if (v.diseaseTimer > 0) {
      v.diseaseTimer = Math.max(0, v.diseaseTimer - dt);
      v.hp = Math.max(0, v.hp - 3.5 * dt);
      v.diseaseSpreadTimer = (v.diseaseSpreadTimer || 0) + dt;
      if (v.diseaseSpreadTimer >= 1.0) {
        v.diseaseSpreadTimer = 0;
        for (const other of world.villagers) {
          if (other.id !== v.id && other.hp > 0 && !other.inBuildingId && (other.defenceBuffTimer || 0) <= 0 && dist(v.x, v.y, other.x, other.y) <= 48) {
            other.diseaseTimer = Math.max(other.diseaseTimer || 0, 3.5);
          }
        }
        for (const en of world.enemies || []) {
          if (en.hp > 0 && dist(v.x, v.y, en.x, en.y) <= 48) {
            en.diseaseTimer = Math.max(en.diseaseTimer || 0, 3.5);
          }
        }
      }
      if (v.hp <= 0) continue;
    }
    v.inBuildingId = null;

    // Babies toddle safely inside Nursery (if built!) or near nearest Hut
    if (v.ageStage === 'baby') {
      const nursery = findNearestBuilding(world, v.x, v.y, ['nursery'], true);
      const growthMult = nursery ? ((nursery.level || 1) >= 2 ? 1.4 : 1.25) : 1;
      v.age += dt * growthMult;
      v.state = 'baby';
      v.bubble = null;
      const home =
        nursery ||
        findNearestBuilding(world, v.x, v.y, ['hut'], true) ||
        findNearestBuilding(world, v.x, v.y, ['chief_hut'], true);
      if (home) {
        v.idleTimer -= dt;
        const roamR = nursery ? Math.max(10, nursery.radius - 8) : home.radius + 16;
        if (v.idleTimer <= 0 || v.targetX == null) {
          v.idleTimer = 4.2;
          const angle = ((v.age * 1.1 + v.id.length) % (Math.PI * 2));
          v.targetX = home.x + Math.cos(angle) * roamR;
          v.targetY = home.y + Math.sin(angle) * roamR;
        }
        const arrived = moveTowards(world, v, v.targetX, v.targetY, 18, dt);
        v.animAction = arrived ? 'idle' : 'walk';
      } else {
        v.animAction = 'idle';
      }
      if (v.age >= BABY_GROWTH_SECONDS) {
        v.ageStage = 'adult';
        v.state = 'idle';
        v.animAction = 'idle';
        v.role = 'worker';
        v.maxHp = UNIT_SPECS.worker.maxHp;
        v.hp = v.maxHp;
        v.hunger = 20;
        v.energy = 95;
        v.mood = 80;
        v.targetX = null;
        v.targetY = null;
        pushEvent(world, 'baby_grown', { villagerId: v.id, name: v.name, x: v.x, y: v.y });
      }
      continue;
    }

    // PIA Scout stealth check: stealthed when near trees/berries & not actively fighting
    if (v.role === 'scout' && v.state !== 'fighting') {
      v.stealthed = world.resourcesNodes.some(
        n => (n.type === 'tree' || n.type === 'berry') && dist(v.x, v.y, n.x, n.y) <= 78
      );
    } else {
      v.stealthed = false;
    }

    const unitSpec = UNIT_SPECS[v.role] || UNIT_SPECS.worker;
    const auraMult = getChiefAuraMult(world, v);
    const speed = unitSpec.speed;

    // Tick cooldowns & needs
    if (v.breedCooldown > 0) v.breedCooldown = Math.max(0, v.breedCooldown - dt);

    const inGracePeriod = world.elapsed < (world.needGraceSeconds || 0);
    if (!inGracePeriod) {
      v.hunger = Math.min(100, v.hunger + NEED_RATES.hungerPerSec * dt);
    }
    if (v.hunger >= 100) {
      v.hp = Math.max(0, v.hp - NEED_RATES.starveDamagePerSec * dt);
      v.bubble = 'food';
      if (v.hp <= 0) continue;
    }

    if (!inGracePeriod) {
      if (['gathering', 'building', 'working', 'training', 'fighting'].includes(v.state)) {
        v.energy = Math.max(0, v.energy - NEED_RATES.energyWorkDrainPerSec * dt);
      } else if (['moving', 'returning'].includes(v.state)) {
        v.energy = Math.max(0, v.energy - NEED_RATES.energyMoveDrainPerSec * dt);
      }
    }

    // Gentle mood drift
    if (v.hunger > 75 || v.energy < 25) {
      v.mood = Math.max(0, v.mood - 0.65 * dt);
    } else if (v.mood < 72) {
      v.mood = Math.min(72, v.mood + 0.35 * dt);
    }

    // Automatic needs interruption (skip if already eating/sleeping/dancing/actively fighting)
    if (!['eating', 'sleeping', 'dancing', 'fighting'].includes(v.state)) {
      if (
        v.hunger >= NEED_RATES.hungryThreshold &&
        (world.resources.cookedFood >= 1 || world.resources.rawFood >= 1)
      ) {
        clearRomance(world, v);
        v.carryType = null;
        v.carryAmount = 0;
        v.state = 'eating';
        v.bubble = 'food';
      } else if (v.energy <= NEED_RATES.sleepyThreshold) {
        clearRomance(world, v);
        v.carryType = null;
        v.carryAmount = 0;
        v.sleepTimer = 0;
        v.state = 'sleeping';
        v.bubble = 'sleep';
      } else if (v.mood <= NEED_RATES.depressedThreshold && v.state !== 'depressed') {
        clearRomance(world, v);
        v.carryType = null;
        v.carryAmount = 0;
        v.state = 'depressed';
        v.animAction = 'depressed';
        v.bubble = 'sad';
      } else if (v.state === 'idle' && v.mood < 46) {
        const disco = findNearestBuilding(world, v.x, v.y, ['disco'], true);
        if (disco) {
          v.state = 'dancing';
          v.targetId = disco.id;
        }
      }
    }

    // Execute state machine
    if (v.state === 'eating') {
      v.bubble = 'food';
      const eatery =
        findNearestBuilding(world, v.x, v.y, ['kitchen'], true) ||
        findNearestBuilding(world, v.x, v.y, ['chief_hut'], true);
      if (!eatery || (world.resources.cookedFood < 1 && world.resources.rawFood < 1)) {
        v.state = 'idle';
        v.animAction = 'idle';
        v.eatTimer = 0;
        v.bubble = null;
        continue;
      }
      const d = dist(v.x, v.y, eatery.x, eatery.y);
      if (d > eatery.radius + 14) {
        v.animAction = 'walk';
        v.eatTimer = 0;
        moveTowards(world, v, eatery.x, eatery.y, speed, dt);
      } else {
        v.facing = eatery.x >= v.x ? 1 : -1;
        v.animAction = 'eat';
        v.eatTimer = (v.eatTimer || 0) + dt;
        v.actionFxTimer = (v.actionFxTimer || 0) + dt;
        if (v.actionFxTimer >= 0.75) {
          v.actionFxTimer = 0;
          pushEvent(world, 'work_hit', { kind: 'eat', x: v.x, y: v.y - 16 });
        }
        if (v.eatTimer >= 1.8) {
          v.eatTimer = 0;
          const bonusMood = eatery.type === 'kitchen' && (eatery.level || 1) >= 2 ? 8 : 0;
          if (world.resources.cookedFood >= 1) {
            world.resources.cookedFood -= 1;
            v.hunger = Math.max(0, v.hunger - NEED_RATES.cookedMealHungerDrop);
            v.mood = Math.min(100, v.mood + NEED_RATES.cookedMealMoodGain + bonusMood);
            v.hp = Math.min(v.maxHp, v.hp + 10);
            pushEvent(world, 'villager_ate', { villagerId: v.id, cooked: true, x: v.x, y: v.y });
          } else if (world.resources.rawFood >= 1) {
            world.resources.rawFood -= 1;
            v.hunger = Math.max(0, v.hunger - NEED_RATES.rawMealHungerDrop);
            v.mood = Math.max(0, v.mood - NEED_RATES.rawMealMoodDrop);
            pushEvent(world, 'villager_ate', { villagerId: v.id, cooked: false, x: v.x, y: v.y });
          }
          v.state = 'idle';
          v.animAction = 'idle';
          v.bubble = null;
        }
      }
    } else if (v.state === 'sleeping') {
      v.bubble = 'sleep';
      const shelter =
        findNearestBuilding(world, v.x, v.y, ['hut'], true) ||
        findNearestBuilding(world, v.x, v.y, ['chief_hut'], true);
      if (!shelter) {
        v.state = 'idle';
        v.animAction = 'idle';
        v.bubble = null;
        continue;
      }
      const d = dist(v.x, v.y, shelter.x, shelter.y);
      if (d > shelter.radius + 14) {
        v.animAction = 'walk';
        moveTowards(world, v, shelter.x, shelter.y, speed * 0.9, dt);
      } else {
        v.animAction = 'sleep';
        v.inBuildingId = shelter.id;
        shelter.sleepers = (shelter.sleepers || 0) + 1;
        v.actionFxTimer = (v.actionFxTimer || 0) + dt;
        if (v.actionFxTimer >= 1.35) {
          v.actionFxTimer = 0;
          pushEvent(world, 'sleep_zzz', { x: shelter.x, y: shelter.y - shelter.radius * 0.8 });
        }
        v.sleepTimer = (v.sleepTimer || 0) + dt;
        const lvBoost = shelter.type === 'hut' && (shelter.level || 1) >= 2 ? 1.4 : 1;
        const rate = (shelter.type === 'hut' ? NEED_RATES.sleepEnergyPerSec : NEED_RATES.sleepEnergyPerSec * 0.85) * lvBoost;
        v.energy = Math.min(100, v.energy + rate * dt);
        v.hp = Math.min(v.maxHp, v.hp + 1.5 * lvBoost * dt);
        if (v.energy >= NEED_RATES.wakeThreshold) {
          if (v.sleepTimer >= 1.2) {
            v.mood = Math.min(100, v.mood + NEED_RATES.sleepMoodGain + (lvBoost > 1 ? 6 : 0));
          }
          v.sleepTimer = 0;
          v.state = 'idle';
          v.animAction = 'idle';
          v.inBuildingId = null;
          v.bubble = null;
        }
      }
    } else if (v.state === 'depressed') {
      v.animAction = 'depressed';
      v.bubble = 'sad';
      const disco = findNearestBuilding(world, v.x, v.y, ['disco'], true);
      if (disco) {
        v.state = 'dancing';
        v.targetId = disco.id;
      } else {
        if (v.hunger < 65 && v.energy > 30) {
          v.mood = Math.min(100, v.mood + 0.8 * dt);
        }
        if (v.mood >= 24) {
          v.state = 'idle';
          v.animAction = 'idle';
          v.bubble = null;
        }
      }
    } else if (v.state === 'dancing') {
      const disco =
        world.buildings.find(b => b.id === v.targetId && b.type === 'disco' && b.completed && b.hp > 0) ||
        findNearestBuilding(world, v.x, v.y, ['disco'], true);
      if (!disco) {
        v.state = 'idle';
        v.animAction = 'idle';
        v.bubble = null;
        continue;
      }
      const d = dist(v.x, v.y, disco.x, disco.y);
      if (d > disco.radius + 18) {
        v.animAction = 'walk';
        moveTowards(world, v, disco.x, disco.y, speed, dt);
      } else {
        v.animAction = 'dance';
        v.bubble = 'music';
        const mult = (disco.staffCount > 0 ? 1.45 : 0.85) * ((disco.level || 1) >= 2 ? 1.35 : 1);
        v.mood = Math.min(100, v.mood + NEED_RATES.discoMoodPerSec * mult * dt);
        v.energy = Math.min(100, v.energy + 2.2 * dt);
        v.actionFxTimer = (v.actionFxTimer || 0) + dt;
        if (v.actionFxTimer >= 0.95) {
          v.actionFxTimer = 0;
          pushEvent(world, 'work_hit', { kind: 'dance', x: disco.x, y: disco.y - 16 });
        }
        if (v.mood >= 92) {
          v.state = 'idle';
          v.animAction = 'idle';
          v.targetId = null;
          v.bubble = null;
        }
      }
    } else if (v.state === 'romancing') {
      v.bubble = 'heart';
      const partner = world.villagers.find(p => p.id === v.partnerId);
      const hut = world.buildings.find(b => b.id === v.romanceHutId && b.completed && b.hp > 0);
      const pop = getPopulationStats(world);
      if (
        !partner ||
        partner.hp <= 0 ||
        partner.state !== 'romancing' ||
        partner.partnerId !== v.id ||
        !hut ||
        pop.current >= pop.cap
      ) {
        clearRomance(world, v);
        continue;
      }

      const dSelf = dist(v.x, v.y, hut.x, hut.y);
      const dPartner = dist(partner.x, partner.y, hut.x, hut.y);
      if (dSelf > hut.radius + 12) {
        v.animAction = 'walk';
        moveTowards(world, v, hut.x, hut.y, speed, dt);
      } else if (dPartner <= hut.radius + 16) {
        v.animAction = 'romance';
        v.inBuildingId = hut.id;
        hut.rattling = true;
        const speedUp = (hut.level || 1) >= 2 ? 1.3 : 1;
        v.romanceTimer += dt * speedUp;
        if (v.gender === 'M') {
          v.actionFxTimer = (v.actionFxTimer || 0) + dt;
          if (v.actionFxTimer >= 1.05) {
            v.actionFxTimer = 0;
            pushEvent(world, 'romance_heart', { x: hut.x, y: hut.y - hut.radius * 0.75 });
          }
        }
        if (v.gender === 'M' && v.romanceTimer >= ROMANCE_DURATION_SECONDS) {
          if (getPopulationStats(world).current < pop.cap) {
            const babyGender = world.stats.babiesBorn % 2 === 0 ? 'F' : 'M';
            const babyPt = reachablePoint(world, hut.x + 18, hut.y + 18);
            const baby = createVillager(world, {
              x: Math.round(babyPt.x),
              y: Math.round(babyPt.y),
              gender: babyGender,
              ageStage: 'baby',
            });
            world.villagers.push(baby);
            world.stats.babiesBorn += 1;
            pushEvent(world, 'baby_born', { babyId: baby.id, hutId: hut.id, x: hut.x, y: hut.y });
          }
          v.breedCooldown = BREED_COOLDOWN_SECONDS;
          partner.breedCooldown = BREED_COOLDOWN_SECONDS;
          v.mood = Math.min(100, v.mood + 15);
          partner.mood = Math.min(100, partner.mood + 15);
          clearRomance(world, v);
        }
      } else {
        v.animAction = 'idle';
      }
    } else if (v.state === 'gathering') {
      let node = world.resourcesNodes.find(n => n.id === v.targetId);
      if (!node || (!node.infinite && node.amount <= 0)) {
        node = v.lastNodeType ? findNearestResourceNode(world, v.x, v.y, v.lastNodeType) : null;
        if (!node) {
          v.state = 'idle';
          v.animAction = 'idle';
          v.targetId = null;
          continue;
        }
        v.targetId = node.id;
      }

      const spec = RESOURCE_NODE_SPECS[node.type];
      const d = dist(v.x, v.y, node.x, node.y);
      if (d > node.radius + 14) {
        v.animAction = 'walk';
        moveTowards(world, v, node.x, node.y, speed, dt);
      } else {
        v.facing = node.x >= v.x ? 1 : -1;
        const gatherAction =
          node.type === 'tree'
            ? 'chop'
            : node.type === 'rock'
              ? 'mine'
              : node.type === 'fish'
                ? 'fish'
                : 'forage';
        v.animAction = gatherAction;
        const workRate = getSkillMult(v, 'harvest') * auraMult;
        v.workTimer += dt * workRate;
        v.actionFxTimer = (v.actionFxTimer || 0) + dt;
        if (v.actionFxTimer >= 0.68) {
          v.actionFxTimer = 0;
          node.shakeTimer = 0.24;
          pushEvent(world, 'work_hit', { kind: gatherAction, x: node.x, y: node.y });
        }
        if (v.workTimer >= spec.gatherTime) {
          v.workTimer = 0;
          gainSkill(v, 'harvest', 0.22);
          const amount = node.infinite ? spec.perTrip : Math.min(spec.perTrip, Math.ceil(node.amount));
          if (!node.infinite) {
            node.amount = Math.max(0, node.amount - amount);
            if (node.amount <= 0 && node.type !== 'berry') {
              const idx = world.resourcesNodes.findIndex(n => n.id === node.id);
              if (idx !== -1) world.resourcesNodes.splice(idx, 1);
            }
          }
          v.carryType = spec.resource;
          v.carryAmount = amount;
          v.state = 'returning';
          v.animAction = 'carry';
          pushEvent(world, 'gather_complete', { nodeType: node.type, resource: spec.resource, x: node.x, y: node.y });
        }
      }
    } else if (v.state === 'returning') {
      const dropoff = findNearestBuilding(world, v.x, v.y, ['store', 'chief_hut'], true);
      if (!dropoff) {
        v.state = 'idle';
        v.animAction = 'idle';
        continue;
      }
      const d = dist(v.x, v.y, dropoff.x, dropoff.y);
      if (d > dropoff.radius + 14) {
        v.animAction = 'carry';
        moveTowards(world, v, dropoff.x, dropoff.y, speed, dt);
      } else {
        const added = depositResource(world, v.carryType, v.carryAmount);
        if (added > 0) {
          pushEvent(world, 'resource_deposited', {
            resource: v.carryType,
            amount: added,
            x: dropoff.x,
            y: dropoff.y,
          });
        }
        v.carryType = null;
        v.carryAmount = 0;
        const nextNode =
          world.resourcesNodes.find(n => n.id === v.targetId && (n.infinite || n.amount > 0)) ||
          (v.lastNodeType ? findNearestResourceNode(world, dropoff.x, dropoff.y, v.lastNodeType, 420) : null);
        if (nextNode) {
          v.targetId = nextNode.id;
          v.state = 'gathering';
          v.animAction = 'walk';
        } else {
          v.targetId = null;
          v.state = 'idle';
          v.animAction = 'idle';
        }
      }
    } else if (v.state === 'building') {
      const b = world.buildings.find(item => item.id === v.targetId && item.hp > 0);
      if (!b || (b.completed && !b.upgrading && b.hp >= b.maxHp)) {
        v.targetId = null;
        v.state = 'idle';
        v.animAction = 'idle';
        continue;
      }
      const d = dist(v.x, v.y, b.x, b.y);
      if (d > b.radius + 16) {
        v.animAction = 'walk';
        moveTowards(world, v, b.x, b.y, speed, dt);
      } else {
        v.facing = b.x >= v.x ? 1 : -1;
        v.animAction = 'build';
        v.actionFxTimer = (v.actionFxTimer || 0) + dt;
        if (v.actionFxTimer >= 0.62) {
          v.actionFxTimer = 0;
          b.shakeTimer = 0.16;
          pushEvent(world, 'work_hit', { kind: 'build', x: b.x, y: b.y - 6 });
        }
        const buildRate = getSkillMult(v, 'build') * auraMult;
        gainSkill(v, 'build', 0.05 * dt);
        const finished = advanceConstruction(world, b, dt * buildRate);
        if (finished) {
          v.targetId = null;
          v.state = 'idle';
          v.animAction = 'idle';
        }
      }
    } else if (v.state === 'working') {
      const b = world.buildings.find(item => item.id === v.targetId && item.completed && item.hp > 0);
      if (!b) {
        v.targetId = null;
        v.state = 'idle';
        v.animAction = 'idle';
        continue;
      }
      const d = dist(v.x, v.y, b.x, b.y);
      if (d > b.radius + 16) {
        v.animAction = 'walk';
        moveTowards(world, v, b.x, b.y, speed, dt);
      } else {
        v.facing = b.x >= v.x ? 1 : -1;
        gainSkill(v, 'craft', 0.03 * dt);
        if (b.type === 'kitchen') {
          v.animAction = 'cook';
          v.bubble = 'cook';
        } else if (b.type === 'armoury') {
          v.animAction = 'craft';
          v.bubble = 'craft';
        } else if (b.type === 'disco') {
          v.animAction = 'dance';
          v.bubble = 'music';
        } else if (b.type === 'sanctuary') {
          v.animAction = 'shaman';
          v.bubble = 'shaman';
          // Passive shaman aura heals nearby wounded villagers!
          const healRate = (b.level || 1) >= 2 ? 6.5 : 4.0;
          for (const ally of world.villagers) {
            if (ally.hp > 0 && ally.hp < ally.maxHp && dist(b.x, b.y, ally.x, ally.y) <= 165) {
              ally.hp = Math.min(ally.maxHp, ally.hp + healRate * dt);
              if (ally.diseaseTimer > 0) ally.diseaseTimer = 0;
            }
          }
        } else if (b.type === 'tower') {
          v.animAction = 'combat_ready';
          v.bubble = 'fight';
        } else {
          v.animAction = 'craft';
          v.bubble = 'craft';
        }
        v.actionFxTimer = (v.actionFxTimer || 0) + dt;
        if (v.actionFxTimer >= 0.85) {
          v.actionFxTimer = 0;
          pushEvent(world, 'work_hit', { kind: v.animAction, x: b.x, y: b.y - 4 });
        }
      }
    } else if (v.state === 'training') {
      const b = world.buildings.find(
        item => item.id === v.targetId && ['gym', 'range', 'pia'].includes(item.type) && item.completed && item.hp > 0
      );
      if (!b) {
        v.targetId = null;
        v.state = 'idle';
        v.animAction = 'idle';
        v.bubble = null;
        continue;
      }

      if (b.type === 'gym') {
        const maxLvl = (b.level || 1) >= 2 ? BUILDING_SPECS.gym.maxLevelLv2 : BUILDING_SPECS.gym.maxLevel;
        if (v.gymLevel >= maxLvl) {
          v.targetId = null;
          v.state = 'idle';
          v.animAction = 'idle';
          v.bubble = null;
          continue;
        }
        const d = dist(v.x, v.y, b.x, b.y);
        if (d > b.radius + 16) {
          v.animAction = 'walk';
          moveTowards(world, v, b.x, b.y, speed, dt);
        } else {
          v.facing = b.x >= v.x ? 1 : -1;
          v.animAction = 'train';
          v.bubble = 'gym';
          v.actionFxTimer = (v.actionFxTimer || 0) + dt;
          if (v.actionFxTimer >= 0.9) {
            v.actionFxTimer = 0;
            pushEvent(world, 'work_hit', { kind: 'train', x: v.x, y: v.y - 24 });
          }
          v.gymProgress += dt * auraMult;
          if (v.gymProgress >= BUILDING_SPECS.gym.trainTime) {
            v.gymProgress = 0;
            v.gymLevel = Math.min(maxLvl, v.gymLevel + 1);
            gainSkill(v, 'melee', 0.6);
            const oldMax = v.maxHp;
            v.maxHp = calcVillagerMaxHp(v.role, v.gymLevel);
            v.hp = Math.min(v.maxHp, v.hp + (v.maxHp - oldMax) + 15);
            pushEvent(world, 'villager_trained', {
              villagerId: v.id,
              name: v.name,
              gymLevel: v.gymLevel,
              x: v.x,
              y: v.y,
            });
            if (v.gymLevel >= maxLvl) {
              v.targetId = null;
              v.state = 'idle';
              v.animAction = 'idle';
              v.bubble = null;
            }
          }
        }
      } else if (b.type === 'range') {
        const maxLvl = (b.level || 1) >= 2 ? BUILDING_SPECS.range.maxLevelLv2 : BUILDING_SPECS.range.maxLevel;
        if ((v.rangeLevel || 0) >= maxLvl) {
          v.targetId = null;
          v.state = 'idle';
          v.animAction = 'idle';
          v.bubble = null;
          continue;
        }
        const d = dist(v.x, v.y, b.x, b.y);
        if (d > b.radius + 16) {
          v.animAction = 'walk';
          moveTowards(world, v, b.x, b.y, speed, dt);
        } else {
          v.facing = b.x >= v.x ? 1 : -1;
          v.animAction = 'train';
          v.bubble = 'gym';
          v.rangeProgress = (v.rangeProgress || 0) + dt * auraMult;
          if (v.rangeProgress >= BUILDING_SPECS.range.trainTime) {
            v.rangeProgress = 0;
            v.rangeLevel = Math.min(maxLvl, (v.rangeLevel || 0) + 1);
            gainSkill(v, 'ranged', 0.7);
            pushEvent(world, 'villager_trained', {
              villagerId: v.id,
              name: v.name,
              gymLevel: v.rangeLevel,
              isRange: true,
              x: v.x,
              y: v.y,
            });
            if (v.rangeLevel >= maxLvl) {
              v.targetId = null;
              v.state = 'idle';
              v.animAction = 'idle';
              v.bubble = null;
            }
          }
        }
      } else if (b.type === 'pia') {
        if (v.role === 'scout') {
          v.targetId = null;
          v.state = 'idle';
          v.animAction = 'idle';
          v.bubble = null;
          continue;
        }
        const d = dist(v.x, v.y, b.x, b.y);
        if (d > b.radius + 16) {
          v.animAction = 'walk';
          moveTowards(world, v, b.x, b.y, speed, dt);
        } else {
          v.animAction = 'train';
          v.bubble = 'scout';
          v.workTimer = (v.workTimer || 0) + dt * auraMult;
          if (v.workTimer >= BUILDING_SPECS.pia.trainTime) {
            v.workTimer = 0;
            equipWeapon(world, v.id, 'scout');
            pushEvent(world, 'scout_trained', { villagerId: v.id, name: v.name, x: v.x, y: v.y });
            v.targetId = null;
            v.state = 'idle';
            v.animAction = 'idle';
            v.bubble = null;
          }
        }
      }
    } else if (v.state === 'moving') {
      if (v.targetX == null || v.targetY == null) {
        v.state = 'idle';
        v.animAction = 'idle';
        continue;
      }
      v.animAction = 'walk';
      const arrived = moveTowards(world, v, v.targetX, v.targetY, speed, dt);
      if (arrived) {
        v.state = 'idle';
        v.animAction = 'idle';
        v.targetX = null;
        v.targetY = null;
      }
    } else if (v.state === 'picking_flowers') {
      v.bubble = 'flower';
      if (v.targetX == null || v.targetY == null) {
        v.state = 'idle';
        v.animAction = 'idle';
        v.bubble = null;
        continue;
      }
      const d = dist(v.x, v.y, v.targetX, v.targetY);
      if (d > 14) {
        v.animAction = 'walk';
        moveTowards(world, v, v.targetX, v.targetY, speed * 0.75, dt);
      } else {
        v.animAction = 'flower';
        v.workTimer += dt;
        if (v.workTimer >= 3.2) {
          v.workTimer = 0;
          v.mood = Math.min(100, v.mood + NEED_RATES.flowerMoodGain);
          v.state = 'idle';
          v.animAction = 'idle';
          v.bubble = null;
          v.idleTimer = 6.5;
        }
      }
    } else if (v.state === 'idle') {
      v.bubble = null;
      v.animAction = 'idle';
      if (tryStartRomance(world, v)) continue;

      v.idleTimer -= dt;
      if (v.idleTimer <= 0) {
        v.idleTimer = 6.5;
        if (v.mood < 85 && world.flowers.length > 0) {
          let bestFlower = null;
          let bestD = 260;
          for (const f of world.flowers) {
            const d = dist(v.x, v.y, f.x, f.y);
            if (d < bestD) {
              bestD = d;
              bestFlower = f;
            }
          }
          if (bestFlower) {
            v.state = 'picking_flowers';
            v.targetX = bestFlower.x;
            v.targetY = bestFlower.y;
            v.workTimer = 0;
            continue;
          }
        }
        const chief = findNearestBuilding(world, v.x, v.y, ['chief_hut', 'hut'], true);
        if (chief) {
          const angle = ((world.elapsed * 0.9 + v.id.length * 1.3) % (Math.PI * 2));
          const sx = chief.x + Math.cos(angle) * 78;
          const sy = chief.y + Math.sin(angle) * 78;
          if (isWalkable(world, sx, sy)) {
            v.state = 'moving';
            v.targetX = sx;
            v.targetY = sy;
          }
        }
      }
    }
  }
}
