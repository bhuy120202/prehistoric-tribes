import { BUILDING_SPECS, TRAP_SPECS, WEAPON_SPECS } from '../config/constants.js';
import { isWalkable, nextEntityId, pushEvent } from './world.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function getStorageCaps(world) {
  const caps = { wood: 0, stone: 0, rawFood: 0, cookedFood: 0 };
  for (const b of world.buildings) {
    if (!b.completed || b.hp <= 0) continue;
    const spec = BUILDING_SPECS[b.type];
    if (spec?.storageCap) {
      const mult = b.type === 'store' && (b.level || 1) >= 2 ? 2 : 1;
      caps.wood += spec.storageCap.wood * mult;
      caps.stone += spec.storageCap.stone * mult;
      caps.rawFood += spec.storageCap.rawFood * mult;
      caps.cookedFood += spec.storageCap.cookedFood * mult;
    }
  }
  return caps;
}

export function getPopulationStats(world) {
  let cap = 0;
  for (const b of world.buildings) {
    if (!b.completed || b.hp <= 0) continue;
    const spec = BUILDING_SPECS[b.type];
    if (spec?.popCap) {
      cap += (b.level || 1) >= 2 && spec.popCapLv2 ? spec.popCapLv2 : spec.popCap;
    }
  }
  const adults = world.villagers.filter(v => v.ageStage === 'adult').length;
  const babies = world.villagers.filter(v => v.ageStage === 'baby').length;
  return { current: adults + babies, adults, babies, cap };
}

export function depositResource(world, type, amount) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (!(type in world.resources)) {
    if (type === 'bones') world.resources.bones = 0;
    else return 0;
  }
  if (type === 'bones') {
    const before = world.resources.bones || 0;
    const next = before >= 999 ? before : Math.min(999, before + amount);
    world.resources.bones = next;
    return Math.max(0, next - before);
  }
  const caps = getStorageCaps(world);
  const cap = caps[type] ?? Infinity;
  const before = world.resources[type];
  const next = before >= cap ? before : Math.min(cap, before + amount);
  world.resources[type] = next;
  return Math.max(0, next - before);
}

export function canPlaceBuilding(world, type, x, y) {
  const spec = BUILDING_SPECS[type];
  if (!spec || !spec.constructible) {
    return { ok: false, reason: 'invalid_type' };
  }
  const margin = Math.max(45, spec.radius + 12);
  if (x < margin || y < margin || x > world.width - margin || y > world.height - margin) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  // Check center and perimeter points for walkability
  const r = spec.radius;
  const samplePoints = [
    [x, y],
    [x - r, y],
    [x + r, y],
    [x, y - r],
    [x, y + r],
    [x - r * 0.7, y - r * 0.7],
    [x + r * 0.7, y - r * 0.7],
    [x - r * 0.7, y + r * 0.7],
    [x + r * 0.7, y + r * 0.7],
  ];
  for (const [px, py] of samplePoints) {
    if (!isWalkable(world, px, py)) {
      return { ok: false, reason: 'water' };
    }
  }

  for (const b of world.buildings) {
    if (dist(x, y, b.x, b.y) < r + b.radius + 10) {
      return { ok: false, reason: 'overlap' };
    }
  }
  for (const eb of world.enemyBuildings) {
    if (dist(x, y, eb.x, eb.y) < r + eb.radius + 16) {
      return { ok: false, reason: 'overlap' };
    }
  }
  for (const node of world.resourcesNodes) {
    if (dist(x, y, node.x, node.y) < r + node.radius + 6) {
      return { ok: false, reason: 'overlap' };
    }
  }

  const bonesNeed = spec.cost.bones || 0;
  if (
    world.resources.wood < spec.cost.wood ||
    world.resources.stone < spec.cost.stone ||
    (world.resources.bones || 0) < bonesNeed
  ) {
    return { ok: false, reason: 'no_resources' };
  }

  return { ok: true };
}

export function placeBuilding(world, type, x, y) {
  const check = canPlaceBuilding(world, type, x, y);
  if (!check.ok) return check;

  const spec = BUILDING_SPECS[type];
  world.resources.wood -= spec.cost.wood;
  world.resources.stone -= spec.cost.stone;
  if (spec.cost.bones) world.resources.bones = Math.max(0, (world.resources.bones || 0) - spec.cost.bones);

  const building = {
    id: nextEntityId(world, 'b'),
    type: spec.type,
    x: Math.round(x),
    y: Math.round(y),
    hp: Math.round(spec.maxHp * 0.25),
    maxHp: spec.maxHp,
    radius: spec.radius,
    level: 1,
    completed: false,
    buildProgress: 0,
    upgrading: false,
    upgradeProgress: 0,
    staffCount: 0,
    workTimer: 0,
    fireTimer: 0,
    queueWeapon: 'club',
  };
  world.buildings.push(building);
  pushEvent(world, 'building_placed', { buildingId: building.id, buildingType: building.type, x: building.x, y: building.y });
  return { ok: true, building };
}

export function canPlaceTrap(world, trapType, x, y) {
  const spec = TRAP_SPECS[trapType];
  if (!spec) return { ok: false, reason: 'invalid_type' };
  if (x < 36 || y < 36 || x > world.width - 36 || y > world.height - 36) {
    return { ok: false, reason: 'out_of_bounds' };
  }
  if (!isWalkable(world, x, y)) return { ok: false, reason: 'water' };
  const r = spec.radius || 24;
  for (const b of world.buildings) {
    if (b.hp > 0 && dist(x, y, b.x, b.y) < b.radius + r * 0.65) {
      return { ok: false, reason: 'overlap' };
    }
  }
  for (const eb of world.enemyBuildings || []) {
    if (eb.hp > 0 && dist(x, y, eb.x, eb.y) < eb.radius + r * 0.75) {
      return { ok: false, reason: 'overlap' };
    }
  }
  for (const node of world.resourcesNodes || []) {
    if (dist(x, y, node.x, node.y) < node.radius + r * 0.45) {
      return { ok: false, reason: 'overlap' };
    }
  }
  for (const existing of world.traps || []) {
    if (dist(x, y, existing.x, existing.y) < Math.max(28, r * 1.1)) {
      return { ok: false, reason: 'overlap' };
    }
  }
  const maxArmouryLv = world.buildings
    .filter(b => b.type === 'armoury' && b.completed && b.hp > 0)
    .reduce((m, b) => Math.max(m, b.level || 1), 0);
  if (maxArmouryLv < (spec.minArmouryLevel || 1)) {
    return { ok: false, reason: 'locked_level' };
  }
  if (
    world.resources.wood < (spec.cost.wood || 0) ||
    world.resources.stone < (spec.cost.stone || 0) ||
    (world.resources.bones || 0) < (spec.cost.bones || 0)
  ) {
    return { ok: false, reason: 'no_resources' };
  }
  return { ok: true };
}

export function placeTrap(world, trapType, x, y) {
  const check = canPlaceTrap(world, trapType, x, y);
  if (!check.ok) return check;
  const spec = TRAP_SPECS[trapType];
  world.resources.wood -= spec.cost.wood || 0;
  world.resources.stone -= spec.cost.stone || 0;
  world.resources.bones = Math.max(0, (world.resources.bones || 0) - (spec.cost.bones || 0));
  if (!Array.isArray(world.traps)) world.traps = [];
  const trap = {
    id: nextEntityId(world, 'trap'),
    type: trapType,
    x: Math.round(x),
    y: Math.round(y),
    radius: spec.radius,
    armed: true,
  };
  world.traps.push(trap);
  pushEvent(world, 'trap_placed', { trapId: trap.id, trapType, x: trap.x, y: trap.y });
  return { ok: true, trap };
}

export function canUpgradeBuilding(world, buildingId) {
  const b = world.buildings.find(item => item.id === buildingId && item.hp > 0);
  if (!b) return { ok: false, reason: 'invalid_type' };
  const spec = BUILDING_SPECS[b.type];
  if (!spec?.upgradeCost) return { ok: false, reason: 'already_max' };
  if (!b.completed) return { ok: false, reason: 'not_completed' };
  if ((b.level || 1) >= 2 || b.upgrading) return { ok: false, reason: 'already_max' };

  const c = spec.upgradeCost;
  if (
    world.resources.wood < (c.wood || 0) ||
    world.resources.stone < (c.stone || 0) ||
    (world.resources.bones || 0) < (c.bones || 0)
  ) {
    return { ok: false, reason: 'no_resources' };
  }
  return { ok: true, building: b, cost: c };
}

export function startUpgradeBuilding(world, buildingId) {
  const check = canUpgradeBuilding(world, buildingId);
  if (!check.ok) return check;
  const { building: b, cost } = check;
  world.resources.wood -= cost.wood || 0;
  world.resources.stone -= cost.stone || 0;
  world.resources.bones = Math.max(0, (world.resources.bones || 0) - (cost.bones || 0));
  b.upgrading = true;
  b.upgradeProgress = 0;
  pushEvent(world, 'building_upgrade_started', { buildingId: b.id, buildingType: b.type, x: b.x, y: b.y });
  return { ok: true, building: b };
}

export function demolishBuilding(world, buildingId) {
  const idx = world.buildings.findIndex(item => item.id === buildingId);
  if (idx === -1) return { ok: false, reason: 'invalid_type' };
  const b = world.buildings[idx];
  if (b.type === 'chief_hut') return { ok: false, reason: 'invalid_type' };
  const spec = BUILDING_SPECS[b.type];
  const refundWood = Math.round((spec?.cost?.wood || 0) * 0.4);
  const refundStone = Math.round((spec?.cost?.stone || 0) * 0.4);
  depositResource(world, 'wood', refundWood);
  depositResource(world, 'stone', refundStone);
  world.buildings.splice(idx, 1);
  // Release any villagers tucked inside or targeting the demolished building immediately
  for (const v of world.villagers || []) {
    if (v.inBuildingId === b.id) {
      v.inBuildingId = null;
      v.state = 'idle';
      v.animAction = 'idle';
      v.bubble = null;
    }
    if (v.romanceHutId === b.id) {
      v.romanceHutId = null;
      v.partnerId = null;
      v.romanceTimer = 0;
      if (v.state === 'romancing') {
        v.state = 'idle';
        v.animAction = 'idle';
        v.bubble = null;
      }
    }
    if (v.targetId === b.id && ['building', 'working', 'training', 'dancing'].includes(v.state)) {
      v.targetId = null;
      v.state = 'idle';
      v.animAction = 'idle';
      v.bubble = null;
    }
  }
  pushEvent(world, 'building_destroyed', {
    buildingId: b.id,
    buildingType: b.type,
    isEnemy: false,
    demolished: true,
    x: b.x,
    y: b.y,
  });
  return { ok: true, refundWood, refundStone };
}

export function advanceConstruction(world, building, dt) {
  if (!building || building.hp <= 0 || dt <= 0) return false;
  const spec = BUILDING_SPECS[building.type];
  if (!spec) return false;

  if (building.completed && building.upgrading) {
    const upTime = Math.max(1, spec.upgradeTime || 14);
    building.upgradeProgress = Math.min(upTime, (building.upgradeProgress || 0) + dt);
    if (building.upgradeProgress >= upTime) {
      building.upgrading = false;
      building.upgradeProgress = 0;
      building.level = 2;
      building.maxHp = Math.round(spec.maxHp * 1.35);
      building.hp = building.maxHp;
      pushEvent(world, 'building_upgraded', {
        buildingId: building.id,
        buildingType: building.type,
        nameVi: spec.nameVi,
        x: building.x,
        y: building.y,
      });
      return true;
    }
    return false;
  }

  if (building.completed) {
    // Repair damaged completed building
    if (building.hp < building.maxHp) {
      building.hp = Math.min(building.maxHp, building.hp + (building.maxHp / Math.max(1, spec.buildTime || 8)) * dt);
    }
    return false;
  }

  const buildTime = Math.max(0.1, spec.buildTime);
  building.buildProgress = Math.min(buildTime, building.buildProgress + dt);
  const ratio = building.buildProgress / buildTime;
  building.hp = Math.min(building.maxHp, Math.round(building.maxHp * (0.25 + 0.75 * ratio)));

  if (building.buildProgress >= buildTime) {
    building.completed = true;
    building.hp = building.maxHp;
    pushEvent(world, 'building_completed', {
      buildingId: building.id,
      buildingType: building.type,
      nameVi: spec.nameVi,
      x: building.x,
      y: building.y,
    });
    return true;
  }
  return false;
}

export function setArmouryQueue(world, buildingId, weaponType) {
  if (weaponType !== null && !WEAPON_SPECS[weaponType]) return false;
  const b = world.buildings.find(item => item.id === buildingId && item.type === 'armoury');
  if (!b) return false;
  if (weaponType !== null) {
    const spec = WEAPON_SPECS[weaponType];
    if ((b.level || 1) < (spec.minArmouryLevel || 1)) return false;
  }
  if (b.queueWeapon !== weaponType) {
    b.queueWeapon = weaponType;
    b.workTimer = 0;
  }
  return true;
}

export function tickEconomy(world, dt) {
  if (dt <= 0) return;
  const caps = getStorageCaps(world);

  // Tick down Shaman spell cooldowns
  if (world.spellCooldowns) {
    for (const k of Object.keys(world.spellCooldowns)) {
      if (world.spellCooldowns[k] > 0) {
        world.spellCooldowns[k] = Math.max(0, world.spellCooldowns[k] - dt);
      }
    }
  }

  for (const b of world.buildings) {
    if (!b.completed || b.hp <= 0) continue;

    if (b.type === 'kitchen') {
      const hasRaw = world.resources.rawFood >= 1;
      const hasSpace = world.resources.cookedFood < caps.cookedFood;
      if (hasRaw && hasSpace) {
        const lvBoost = (b.level || 1) >= 2 ? 1.45 : 1;
        const skillMult = b.staffCount > 0 ? Math.max(1, b.staffSkillMult || 1) : 1;
        const rate = (b.staffCount > 0 ? (1 + (b.staffCount - 1) * 0.35) * skillMult : 0.5) * lvBoost;
        b.workTimer += dt * rate;
        const cookTime = BUILDING_SPECS.kitchen.cookTime;
        while (b.workTimer >= cookTime && world.resources.rawFood >= 1 && world.resources.cookedFood < caps.cookedFood) {
          b.workTimer -= cookTime;
          world.resources.rawFood -= 1;
          const added = depositResource(world, 'cookedFood', 2);
          pushEvent(world, 'food_cooked', { buildingId: b.id, amount: added, x: b.x, y: b.y });
        }
      } else {
        b.workTimer = 0;
      }
    } else if (b.type === 'armoury') {
      const weaponType = b.queueWeapon;
      if (!weaponType) continue;
      const wSpec = WEAPON_SPECS[weaponType];
      if (!wSpec || (b.level || 1) < (wSpec.minArmouryLevel || 1)) continue;
      const canAfford =
        world.resources.wood >= (wSpec.cost.wood || 0) &&
        world.resources.stone >= (wSpec.cost.stone || 0) &&
        (world.resources.bones || 0) >= (wSpec.cost.bones || 0);
      if (canAfford) {
        const lvBoost = (b.level || 1) >= 2 ? 1.25 : 1;
        const skillMult = b.staffCount > 0 ? Math.max(1, b.staffSkillMult || 1) : 1;
        const rate = (b.staffCount > 0 ? (1 + (b.staffCount - 1) * 0.35) * skillMult : 0.35) * lvBoost;
        b.workTimer += dt * rate;
        if (b.workTimer >= wSpec.craftTime) {
          b.workTimer -= wSpec.craftTime;
          world.resources.wood -= wSpec.cost.wood || 0;
          world.resources.stone -= wSpec.cost.stone || 0;
          if (wSpec.cost.bones) {
            world.resources.bones = Math.max(0, (world.resources.bones || 0) - wSpec.cost.bones);
          }
          world.weapons[weaponType] = (world.weapons[weaponType] || 0) + 1;
          pushEvent(world, 'weapon_crafted', {
            buildingId: b.id,
            weaponType,
            weaponNameVi: wSpec.nameVi,
            x: b.x,
            y: b.y,
          });
        }
      } else {
        b.workTimer = Math.min(b.workTimer, wSpec.craftTime * 0.99);
      }
    }
  }
}
