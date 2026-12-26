import {
  ANIMAL_SPECS,
  BUILDING_SPECS,
  ENEMY_SPECS,
  MAMMOTH_SPEC,
  RESOURCE_NODE_SPECS,
  SPELL_SPECS,
  TRAP_SPECS,
  UNIT_SPECS,
} from '../config/constants.js';
import { getLevelConfig } from '../config/levels.js';
import { createEnemy, createMammoth, createRng, createWildlife, isWalkable, nextEntityId, pushEvent } from './world.js';
import { depositResource } from './economy.js';
import { clearRomance, gainSkill, getChiefAuraMult, getSkillMult, moveTowards } from './villagers.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function getEffectiveStats(unit, world = null) {
  if (!unit) return { maxHp: 1, atk: 0, range: 20, speed: 50, attackCooldown: 1 };
  if (unit.type && ENEMY_SPECS[unit.type]) {
    const s = ENEMY_SPECS[unit.type];
    const slowMult = (unit.slowTimer || 0) > 0 ? 0.55 : 1;
    return {
      maxHp: s.maxHp,
      atk: s.atk,
      range: s.range,
      speed: s.speed * slowMult,
      attackCooldown: s.attackCooldown,
      ranged: Boolean(s.ranged),
      radius: s.radius,
    };
  }
  const spec = UNIT_SPECS[unit.role] || UNIT_SPECS.worker;
  const lvl = unit.gymLevel || 0;
  const rLvl = unit.rangeLevel || 0;
  const isRanged = Boolean(spec.ranged);
  const aura = world ? getChiefAuraMult(world, unit) : 1;
  const skillMult = getSkillMult(unit, isRanged ? 'ranged' : 'melee');
  const atkScale = 1 + 0.25 * lvl + (isRanged ? 0.2 * rLvl : 0);
  return {
    maxHp: Math.round(spec.maxHp * (1 + 0.2 * lvl)),
    atk: Math.round(spec.atk * atkScale * skillMult * aura),
    range: spec.range + (isRanged ? rLvl * 14 : 0),
    speed: spec.speed,
    attackCooldown: spec.attackCooldown,
    ranged: isRanged,
    radius: spec.radius,
  };
}

function findCombatTarget(world, targetId) {
  if (!targetId) return null;
  for (const list of [
    world.enemies,
    world.enemyBuildings,
    world.mammoths,
    world.wildlife || [],
    world.villagers,
    world.buildings,
  ]) {
    const found = list.find(e => e.id === targetId && e.hp > 0);
    if (found) return found;
  }
  return null;
}

function findHostileTarget(world, targetId) {
  if (!targetId) return null;
  for (const list of [world.enemies, world.enemyBuildings, world.mammoths, world.wildlife || []]) {
    const found = list.find(e => e.id === targetId && e.hp > 0);
    if (found) return found;
  }
  return null;
}

export function castShamanSpell(world, spellId, x, y) {
  const spec = SPELL_SPECS[spellId];
  if (!spec || !world) return { ok: false, reason: 'invalid_type' };

  const maxSanctuaryLv = world.buildings
    .filter(b => b.type === 'sanctuary' && b.completed && b.hp > 0)
    .reduce((m, b) => Math.max(m, b.level || 1), 0);
  if (maxSanctuaryLv < spec.minLevel) {
    return { ok: false, reason: 'locked_level' };
  }
  if (!world.spellCooldowns) {
    world.spellCooldowns = { healing: 0, defence: 0, love_potion: 0, disease: 0 };
  }
  if ((world.spellCooldowns[spellId] || 0) > 0) {
    return { ok: false, reason: 'cooldown' };
  }

  world.spellCooldowns[spellId] = spec.cooldown;
  if (!Array.isArray(world.spellEffects)) world.spellEffects = [];

  if (spellId === 'healing') {
    let healed = 0;
    for (const v of world.villagers) {
      if (v.hp > 0 && dist(v.x, v.y, x, y) <= spec.radius) {
        v.hp = Math.min(v.maxHp, v.hp + 45);
        v.diseaseTimer = 0;
        healed += 1;
      }
    }
    world.spellEffects.push({ id: nextEntityId(world, 'sp'), kind: 'healing', x, y, radius: spec.radius, ttl: 1.4, maxTtl: 1.4 });
    pushEvent(world, 'spell_cast', { spellId, x, y, count: healed });
    return { ok: true, count: healed };
  }

  if (spellId === 'defence') {
    let buffed = 0;
    for (const v of world.villagers) {
      if (v.hp > 0 && dist(v.x, v.y, x, y) <= spec.radius) {
        v.defenceBuffTimer = Math.max(v.defenceBuffTimer || 0, spec.duration);
        buffed += 1;
      }
    }
    world.spellEffects.push({ id: nextEntityId(world, 'sp'), kind: 'defence', x, y, radius: spec.radius, ttl: 1.6, maxTtl: 1.6 });
    pushEvent(world, 'spell_cast', { spellId, x, y, count: buffed });
    return { ok: true, count: buffed };
  }

  if (spellId === 'love_potion') {
    let charmed = 0;
    for (const v of world.villagers) {
      if (v.hp > 0 && v.ageStage === 'adult' && dist(v.x, v.y, x, y) <= spec.radius) {
        v.mood = 100;
        v.breedCooldown = 0;
        charmed += 1;
      }
    }
    world.spellEffects.push({ id: nextEntityId(world, 'sp'), kind: 'love_potion', x, y, radius: spec.radius, ttl: 2.0, maxTtl: 2.0 });
    pushEvent(world, 'spell_cast', { spellId, x, y, count: charmed });
    return { ok: true, count: charmed };
  }

  if (spellId === 'disease') {
    world.spellEffects.push({
      id: nextEntityId(world, 'sp'),
      kind: 'disease',
      x,
      y,
      radius: spec.radius,
      ttl: spec.duration,
      maxTtl: spec.duration,
    });
    pushEvent(world, 'spell_cast', { spellId, x, y });
    return { ok: true };
  }

  return { ok: false, reason: 'invalid_type' };
}

export function dealDamage(world, target, amount, attackerId = null) {
  if (!target || target.hp <= 0 || amount <= 0) return { killed: false };
  const mitigated = (target.defenceBuffTimer || 0) > 0 ? Math.max(1, amount * 0.55) : amount;
  target.hp = Math.max(0, target.hp - mitigated);
  target.hitFlash = 0.22;
  if (world.buildings.includes(target) || world.enemyBuildings.includes(target)) {
    target.shakeTimer = 0.24;
  }
  pushEvent(world, 'damage', {
    targetId: target.id,
    amount: Math.round(mitigated),
    x: target.x,
    y: target.y,
  });

  // Provoke mammoth or wildlife if hit
  if (world.mammoths.includes(target) && attackerId && target.hp > 0) {
    target.aggroTargetId = attackerId;
  }
  if (Array.isArray(world.wildlife) && world.wildlife.includes(target) && attackerId && target.hp > 0) {
    const spec = ANIMAL_SPECS[target.type];
    if (spec?.temperament === 'timid') {
      target.fleeTimer = 5.5;
      target.aggroTargetId = attackerId;
    } else {
      target.aggroTargetId = attackerId;
    }
  }

  if (target.hp > 0) return { killed: false };

  // Handle death by faction/collection
  const eIdx = world.enemies.indexOf(target);
  if (eIdx !== -1) {
    world.enemies.splice(eIdx, 1);
    world.stats.enemiesDefeated += 1;
    pushEvent(world, 'enemy_died', {
      enemyId: target.id,
      enemyType: target.type,
      facing: target.facing,
      x: target.x,
      y: target.y,
    });
    return { killed: true };
  }

  const ebIdx = world.enemyBuildings.indexOf(target);
  if (ebIdx !== -1) {
    world.enemyBuildings.splice(ebIdx, 1);
    pushEvent(world, 'building_destroyed', {
      buildingId: target.id,
      buildingType: target.type,
      isEnemy: true,
      x: target.x,
      y: target.y,
    });
    return { killed: true };
  }

  const bIdx = world.buildings.indexOf(target);
  if (bIdx !== -1) {
    world.buildings.splice(bIdx, 1);
    pushEvent(world, 'building_destroyed', {
      buildingId: target.id,
      buildingType: target.type,
      isEnemy: false,
      x: target.x,
      y: target.y,
    });
    return { killed: true };
  }

  const mIdx = world.mammoths.indexOf(target);
  if (mIdx !== -1) {
    world.mammoths.splice(mIdx, 1);
    world.stats.mammothsHunted += 1;
    depositResource(world, 'rawFood', 10);
    const bonesGain = depositResource(world, 'bones', MAMMOTH_SPEC.bonesDrop || 5);
    world.resourcesNodes.push({
      id: nextEntityId(world, 'res'),
      type: 'meat',
      resource: 'rawFood',
      x: target.x,
      y: target.y,
      amount: MAMMOTH_SPEC.meatDrop - 10,
      maxAmount: MAMMOTH_SPEC.meatDrop - 10,
      radius: RESOURCE_NODE_SPECS.meat.radius,
      infinite: false,
    });
    pushEvent(world, 'mammoth_hunted', {
      mammothId: target.id,
      bones: bonesGain,
      label: `+10 Thịt, +${bonesGain} Xương!`,
      x: target.x,
      y: target.y,
    });
    return { killed: true };
  }

  if (Array.isArray(world.wildlife)) {
    const wIdx = world.wildlife.indexOf(target);
    if (wIdx !== -1) {
      const spec = ANIMAL_SPECS[target.type] || ANIMAL_SPECS.deer;
      world.wildlife.splice(wIdx, 1);
      if (target.type === 'tiger' || target.type === 'boar') {
        world.stats.mammothsHunted = (world.stats.mammothsHunted || 0) + 1;
      }
      depositResource(world, 'rawFood', Math.round(spec.meatDrop * 0.4));
      const bonesGain = depositResource(world, 'bones', spec.bonesDrop || 2);
      world.resourcesNodes.push({
        id: nextEntityId(world, 'res'),
        type: 'meat',
        resource: 'rawFood',
        x: target.x,
        y: target.y,
        amount: Math.max(6, Math.round(spec.meatDrop * 0.6)),
        maxAmount: Math.max(6, Math.round(spec.meatDrop * 0.6)),
        radius: RESOURCE_NODE_SPECS.meat.radius,
        infinite: false,
      });
      pushEvent(world, 'mammoth_hunted', {
        wildlifeType: target.type,
        bones: bonesGain,
        label: `+${Math.round(spec.meatDrop * 0.4)} Thịt, +${bonesGain} Xương!`,
        x: target.x,
        y: target.y,
      });
      return { killed: true };
    }
  }

  const vIdx = world.villagers.indexOf(target);
  if (vIdx !== -1) {
    clearRomance(world, target);
    const wasChief = Boolean(target.isChief);
    world.villagers.splice(vIdx, 1);
    pushEvent(world, 'villager_died', {
      villagerId: target.id,
      name: target.name,
      role: target.role,
      gender: target.gender,
      facing: target.facing,
      wasChief,
      x: target.x,
      y: target.y,
    });
    if (wasChief) {
      for (const other of world.villagers) other.mood = Math.max(0, other.mood - 20);
      pushEvent(world, 'chief_died', { name: target.name, x: target.x, y: target.y });
    }
    return { killed: true };
  }

  return { killed: true };
}

function spawnProjectile(world, attacker, target, dmg, fromEnemy = false, kind = 'spear') {
  world.projectiles.push({
    id: nextEntityId(world, 'proj'),
    kind,
    x: attacker.x,
    y: attacker.y - 6,
    tx: target.x,
    ty: target.y,
    targetId: target.id,
    attackerId: attacker.id,
    dmg,
    speed: kind === 'stone_throw' ? 300 : 350,
    fromEnemy,
    ttl: 1.6,
  });
  pushEvent(world, 'spear_throw', { x: attacker.x, y: attacker.y });
}

export function tickWildlife(world, dt) {
  if (dt <= 0) return;

  // Respawn mammoths up to maxMammoths
  if (world.mammoths.length < world.maxMammoths && world.mammothZones.length > 0) {
    world.mammothRespawnTimer += dt;
    if (world.mammothRespawnTimer >= MAMMOTH_SPEC.respawnSeconds) {
      world.mammothRespawnTimer = 0;
      const zone = world.mammothZones[world.stats.mammothsHunted % world.mammothZones.length];
      const rng = createRng(world.seed + world.nextId * 31 + Math.floor(world.elapsed));
      world.mammoths.push(createMammoth(world, zone, rng));
    }
  }

  for (const m of [...world.mammoths]) {
    if (m.hp <= 0) continue;
    if (m.attackTimer > 0) m.attackTimer = Math.max(0, m.attackTimer - dt);
    if (m.attackAnim > 0) m.attackAnim = Math.max(0, m.attackAnim - dt);
    if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt);

    if (m.aggroTargetId) {
      const target = world.villagers.find(v => v.id === m.aggroTargetId && v.hp > 0);
      if (!target || dist(m.x, m.y, target.x, target.y) > 240) {
        m.aggroTargetId = null;
      } else {
        const d = dist(m.x, m.y, target.x, target.y);
        if (d > MAMMOTH_SPEC.range + 12) {
          m.animAction = 'walk';
          moveTowards(world, m, target.x, target.y, MAMMOTH_SPEC.speed * 1.15, dt);
        } else if (m.attackTimer <= 0) {
          m.facing = target.x >= m.x ? 1 : -1;
          m.attackTimer = MAMMOTH_SPEC.attackCooldown;
          m.attackAnim = 0.45;
          m.animAction = 'attack';
          dealDamage(world, target, MAMMOTH_SPEC.atk, m.id);
          pushEvent(world, 'melee_hit', { x: target.x, y: target.y });
          pushEvent(world, 'melee_swing', { x: m.x, y: m.y, tx: target.x, ty: target.y, facing: m.facing, isEnemy: true, heavy: true });
        } else {
          m.animAction = m.attackAnim > 0 ? 'attack' : 'idle';
        }
        continue;
      }
    }

    m.wanderTimer -= dt;
    if (m.wanderTimer <= 0) {
      m.wanderTimer = 3.5;
      const angle = ((world.elapsed * 0.7 + m.id.length * 2.1) % (Math.PI * 2));
      m.wanderX = Math.max(55, Math.min(world.width - 55, m.homeX + Math.cos(angle) * m.zoneRadius * 0.7));
      m.wanderY = Math.max(55, Math.min(world.height - 55, m.homeY + Math.sin(angle) * m.zoneRadius * 0.7));
    }
    const arrived = moveTowards(world, m, m.wanderX, m.wanderY, MAMMOTH_SPEC.speed * 0.5, dt);
    m.animAction = arrived ? 'idle' : 'walk';
  }

  // Drive diverse 2008 wildlife: Deer (timid), Boar (defensive), Sabre-tooth Tiger (predator!)
  if (!Array.isArray(world.wildlife)) return;
  if (world.tigerWarningCooldown > 0) {
    world.tigerWarningCooldown = Math.max(0, world.tigerWarningCooldown - dt);
  }
  const spawnTemplates = world.wildlifeSpawns || [];
  if (spawnTemplates.length > 0 && world.wildlife.length < spawnTemplates.length) {
    world.wildlifeRespawnTimer = (world.wildlifeRespawnTimer || 0) + dt;
    if (world.wildlifeRespawnTimer >= 95) {
      world.wildlifeRespawnTimer = 0;
      const tpl = spawnTemplates[(world.nextId + world.wildlife.length) % spawnTemplates.length];
      world.wildlife.push(createWildlife(world, tpl.type, tpl.x, tpl.y));
    }
  }
  const chiefAnchor = world.buildings.find(b => b.type === 'chief_hut' && b.hp > 0) || world.playerSpawn;
  const hasNursery = world.buildings.some(b => b.type === 'nursery' && b.completed && b.hp > 0);
  for (const a of [...world.wildlife]) {
    if (a.hp <= 0) continue;
    const spec = ANIMAL_SPECS[a.type] || ANIMAL_SPECS.deer;
    if (a.attackTimer > 0) a.attackTimer = Math.max(0, a.attackTimer - dt);
    if (a.attackAnim > 0) a.attackAnim = Math.max(0, a.attackAnim - dt);
    if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - dt);
    if (a.fleeTimer > 0) a.fleeTimer = Math.max(0, a.fleeTimer - dt);

    if (a.type === 'tiger' && chiefAnchor && (world.tigerWarningCooldown || 0) <= 0) {
      if (dist(a.x, a.y, chiefAnchor.x, chiefAnchor.y) <= 260) {
        world.tigerWarningCooldown = 60;
        pushEvent(world, 'tiger_warning', { x: a.x, y: a.y });
      }
    }

    // Deer flees away from hunter
    if (spec.temperament === 'timid' && a.fleeTimer > 0) {
      const threat = world.villagers.find(v => v.id === a.aggroTargetId && v.hp > 0);
      if (threat) {
        const ang = Math.atan2(a.y - threat.y, a.x - threat.x);
        const fx = Math.max(40, Math.min(world.width - 40, a.x + Math.cos(ang) * 90));
        const fy = Math.max(40, Math.min(world.height - 40, a.y + Math.sin(ang) * 90));
        a.animAction = 'walk';
        moveTowards(world, a, fx, fy, spec.speed * 1.25, dt);
        continue;
      }
    }

    // Sabre-tooth Tiger stalks unstealthed villagers or unprotected babies within 165px
    if (spec.temperament === 'predator' && !a.aggroTargetId) {
      let prey = null;
      let bestD = 165;
      for (const v of world.villagers) {
        if (v.hp <= 0 || v.inBuildingId || v.stealthed) continue;
        if (v.ageStage === 'baby' && hasNursery) continue;
        const d = dist(a.x, a.y, v.x, v.y);
        if (d < bestD) {
          bestD = d;
          prey = v;
        }
      }
      if (prey) a.aggroTargetId = prey.id;
    }

    if (a.aggroTargetId && spec.atk > 0) {
      const target = world.villagers.find(v => v.id === a.aggroTargetId && v.hp > 0 && !v.inBuildingId && !v.stealthed);
      if (!target || dist(a.x, a.y, target.x, target.y) > 250) {
        a.aggroTargetId = null;
      } else {
        const d = dist(a.x, a.y, target.x, target.y);
        if (d > spec.range + 10) {
          a.animAction = 'walk';
          moveTowards(world, a, target.x, target.y, spec.speed * 1.15, dt);
        } else if (a.attackTimer <= 0) {
          a.facing = target.x >= a.x ? 1 : -1;
          a.attackTimer = spec.attackCooldown;
          a.attackAnim = 0.4;
          a.animAction = 'attack';
          dealDamage(world, target, spec.atk, a.id);
          pushEvent(world, 'melee_hit', { x: target.x, y: target.y });
          pushEvent(world, 'melee_swing', { x: a.x, y: a.y, tx: target.x, ty: target.y, facing: a.facing, isEnemy: true });
        } else {
          a.animAction = a.attackAnim > 0 ? 'attack' : 'idle';
        }
        continue;
      }
    }

    a.wanderTimer -= dt;
    if (a.wanderTimer <= 0) {
      a.wanderTimer = 3.2;
      const angle = ((world.elapsed * 0.8 + a.id.length * 1.7) % (Math.PI * 2));
      a.wanderX = Math.max(50, Math.min(world.width - 50, a.homeX + Math.cos(angle) * 80));
      a.wanderY = Math.max(50, Math.min(world.height - 50, a.homeY + Math.sin(angle) * 80));
    }
    const arrived = moveTowards(world, a, a.wanderX, a.wanderY, spec.speed * 0.45, dt);
    a.animAction = arrived ? 'idle' : 'walk';
  }
}

export function tickCombat(world, dt) {
  if (dt <= 0) return;

  // Update flying projectiles
  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const p = world.projectiles[i];
    p.ttl -= dt;
    const liveTarget = findCombatTarget(world, p.targetId);
    if (liveTarget) {
      p.tx = liveTarget.x;
      p.ty = liveTarget.y;
    }

    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const d = Math.hypot(dx, dy);
    const step = p.speed * dt;
    if (d <= step + 10 || p.ttl <= 0) {
      if (liveTarget) {
        dealDamage(world, liveTarget, p.dmg, p.attackerId);
      }
      world.projectiles.splice(i, 1);
    } else {
      p.x += (dx / d) * step;
      p.y += (dy / d) * step;
    }
  }

  // Tick active Shaman spell effects (disease clouds infect & damage nearby units!)
  if (Array.isArray(world.spellEffects)) {
    for (let i = world.spellEffects.length - 1; i >= 0; i--) {
      const fx = world.spellEffects[i];
      fx.ttl -= dt;
      if (fx.kind === 'disease') {
        for (const en of [...world.enemies]) {
          if (en.hp > 0 && dist(en.x, en.y, fx.x, fx.y) <= fx.radius) {
            en.diseaseTimer = Math.max(en.diseaseTimer || 0, 5);
          }
        }
        for (const v of world.villagers) {
          if (v.hp > 0 && !v.inBuildingId && (v.defenceBuffTimer || 0) <= 0 && dist(v.x, v.y, fx.x, fx.y) <= fx.radius) {
            v.diseaseTimer = Math.max(v.diseaseTimer || 0, 4);
          }
        }
      }
      if (fx.ttl <= 0) world.spellEffects.splice(i, 1);
    }
  }

  // Watch Towers auto-fire at hostile enemies AND stalking Sabre-tooth Tigers in range!
  for (const b of world.buildings) {
    if (b.type !== 'tower' || !b.completed || b.hp <= 0) continue;
    if (b.fireTimer > 0) b.fireTimer = Math.max(0, b.fireTimer - dt);
    if (b.fireTimer > 0) continue;

    const spec = BUILDING_SPECS.tower;
    const range = (b.level || 1) >= 2 ? spec.attackRange + 45 : spec.attackRange;
    const hostiles = [
      ...world.enemies.filter(e => e.hp > 0),
      ...(world.wildlife || []).filter(a => a.type === 'tiger' && a.hp > 0),
    ];
    const target = hostiles
      .filter(e => dist(b.x, b.y, e.x, e.y) <= range)
      .sort((a, c) => dist(b.x, b.y, a.x, a.y) - dist(b.x, b.y, c.x, c.y))[0];
    if (target) {
      const staffedBoost = b.staffCount > 0 ? 1.5 : 1;
      const lvBoost = (b.level || 1) >= 2 ? 1.35 : 1;
      b.fireTimer = spec.fireCooldown / staffedBoost;
      spawnProjectile(world, { id: b.id, x: b.x, y: b.y - 24 }, target, Math.round(spec.atk * staffedBoost * lvBoost), false, 'spear');
    }
  }

  // Traps trigger when hostile enemies walk over them!
  if (Array.isArray(world.traps)) {
    for (let i = world.traps.length - 1; i >= 0; i--) {
      const trap = world.traps[i];
      const spec = TRAP_SPECS[trap.type];
      if (!spec) continue;
      const victim = world.enemies.find(e => e.hp > 0 && dist(e.x, e.y, trap.x, trap.y) <= spec.triggerRadius);
      if (!victim) continue;

      if (trap.type === 'net_trap') {
        for (const e of [...world.enemies]) {
          if (e.hp > 0 && dist(e.x, e.y, trap.x, trap.y) <= spec.triggerRadius + 16) {
            e.rootTimer = Math.max(e.rootTimer || 0, spec.rootDuration);
            dealDamage(world, e, spec.damage, trap.id);
          }
        }
      } else if (trap.type === 'spring_trap') {
        const ang = Math.atan2(victim.y - trap.y, victim.x - trap.x);
        const kx = Math.max(32, Math.min(world.width - 32, victim.x + Math.cos(ang) * spec.knockback));
        const ky = Math.max(32, Math.min(world.height - 32, victim.y + Math.sin(ang) * spec.knockback));
        if (isWalkable(world, kx, ky)) {
          victim.x = kx;
          victim.y = ky;
        }
        dealDamage(world, victim, spec.damage, trap.id);
      } else if (trap.type === 'pit_trap') {
        for (const e of [...world.enemies]) {
          if (e.hp > 0 && dist(e.x, e.y, trap.x, trap.y) <= spec.triggerRadius + 12) {
            e.slowTimer = Math.max(e.slowTimer || 0, spec.slowDuration);
            dealDamage(world, e, spec.damage, trap.id);
          }
        }
      }
      pushEvent(world, 'trap_triggered', { trapType: trap.type, x: trap.x, y: trap.y });
      world.traps.splice(i, 1);
    }
  }

  // Player villager & warrior combat
  for (const v of [...world.villagers]) {
    if (v.hp <= 0 || v.ageStage !== 'adult') continue;
    if (v.attackTimer > 0) v.attackTimer = Math.max(0, v.attackTimer - dt);

    // Auto-defend if idle near hostile enemy (scouts stay hidden unless ordered)
    if (v.state === 'idle' && v.role !== 'scout' && world.enemies.length > 0) {
      const aggroR = v.role === 'worker' ? 70 : 195;
      let nearest = null;
      let bestD = aggroR;
      for (const en of world.enemies) {
        if (en.hp <= 0) continue;
        const d = dist(v.x, v.y, en.x, en.y);
        if (d < bestD) {
          bestD = d;
          nearest = en;
        }
      }
      if (nearest) {
        clearRomance(world, v);
        v.state = 'fighting';
        v.targetId = nearest.id;
      }
    }

    if (v.state !== 'fighting') continue;

    let target = findHostileTarget(world, v.targetId);
    if (!target) {
      v.targetId = null;
      v.bubble = null;
      v.state = 'idle';
      v.animAction = 'idle';
      continue;
    }

    v.bubble = 'fight';
    const stats = getEffectiveStats(v, world);
    const targetRadius = target.radius || 14;
    const effectiveRange = stats.range + targetRadius;
    const d = dist(v.x, v.y, target.x, target.y);

    if (d > effectiveRange) {
      v.animAction = 'walk';
      moveTowards(world, v, target.x, target.y, stats.speed, dt);
    } else if (v.attackTimer <= 0) {
      v.facing = target.x >= v.x ? 1 : -1;
      v.attackTimer = stats.attackCooldown;
      v.attackAnim = 0.42;
      v.animAction = 'attack';
      if (stats.ranged) {
        gainSkill(v, 'ranged', 0.12);
        spawnProjectile(world, v, target, stats.atk, false, v.role);
      } else {
        gainSkill(v, 'melee', 0.12);
        dealDamage(world, target, stats.atk, v.id);
        pushEvent(world, 'melee_hit', { x: target.x, y: target.y });
        pushEvent(world, 'melee_swing', {
          x: v.x,
          y: v.y,
          tx: target.x,
          ty: target.y,
          facing: v.facing,
          role: v.role,
          isEnemy: false,
        });
      }
    } else {
      v.facing = target.x >= v.x ? 1 : -1;
      v.animAction = v.attackAnim > 0 ? 'attack' : 'combat_ready';
    }
  }
}

function pickRaidEnemyType(waveNumber, cfg, index) {
  if (waveNumber >= cfg.allowBrutesFromWave && index === 0) {
    return 'cannibal_brute';
  }
  if (waveNumber >= cfg.allowSpearsFromWave && index % 2 === 1) {
    return 'cannibal_spear';
  }
  return 'cannibal_club';
}

export function tickEnemyAI(world, dt) {
  if (dt <= 0) return;

  // Wave timer ticks if any enemy building lives OR Sandbox endless mode
  const canSpawnWave = world.enemyBuildings.length > 0 || world.isSandbox;
  if (canSpawnWave) {
    world.waveTimer -= dt;
    if (world.waveTimer <= 8 && !world.waveWarningSent) {
      world.waveWarningSent = true;
      pushEvent(world, 'raid_warning', { waveNumber: world.waveNumber + 1 });
    }
    if (world.waveTimer <= 0) {
      world.waveNumber += 1;
      world.waveWarningSent = false;
      world.waveTimer = Math.max(105, world.waveConfig.intervalSeconds - world.waveNumber * 5);

      const count = Math.min(
        world.waveConfig.maxSize,
        world.waveConfig.baseSize + Math.floor((world.waveNumber - 1) * 0.8)
      );
      const spawner =
        world.enemyBuildings[world.waveNumber % Math.max(1, world.enemyBuildings.length)] ||
        getLevelConfig(world.levelId).enemyCamp.chiefHut;

      for (let i = 0; i < count; i++) {
        const type = pickRaidEnemyType(world.waveNumber, world.waveConfig, i);
        const angle = (i / Math.max(1, count)) * Math.PI * 2;
        const sx = Math.max(45, Math.min(world.width - 45, spawner.x + Math.cos(angle) * 44));
        const sy = Math.max(45, Math.min(world.height - 45, spawner.y + Math.sin(angle) * 44));
        world.enemies.push(createEnemy(world, type, sx, sy, 'raid'));
      }
      pushEvent(world, 'raid_started', { waveNumber: world.waveNumber, count, x: spawner.x, y: spawner.y });
    }
  }

  // Drive living enemies
  const hasNursery = world.buildings.some(b => b.type === 'nursery' && b.completed && b.hp > 0);
  for (const en of [...world.enemies]) {
    if (en.hp <= 0) continue;
    if (en.attackTimer > 0) en.attackTimer = Math.max(0, en.attackTimer - dt);
    if (en.attackAnim > 0) en.attackAnim = Math.max(0, en.attackAnim - dt);
    if (en.hitFlash > 0) en.hitFlash = Math.max(0, en.hitFlash - dt);
    if (en.rootTimer > 0) en.rootTimer = Math.max(0, en.rootTimer - dt);
    if (en.slowTimer > 0) en.slowTimer = Math.max(0, en.slowTimer - dt);
    if (en.diseaseTimer > 0) {
      en.diseaseTimer = Math.max(0, en.diseaseTimer - dt);
      en.diseaseDmgAccum = (en.diseaseDmgAccum || 0) + 5 * dt;
      if (en.diseaseDmgAccum >= 2 || en.diseaseDmgAccum >= en.hp) {
        const tickDmg = Math.max(1, Math.floor(en.diseaseDmgAccum));
        en.diseaseDmgAccum = Math.max(0, en.diseaseDmgAccum - tickDmg);
        dealDamage(world, en, tickDmg);
        if (en.hp <= 0) continue;
      }
      en.diseaseSpreadTimer = (en.diseaseSpreadTimer || 0) + dt;
      if (en.diseaseSpreadTimer >= 0.8) {
        en.diseaseSpreadTimer = 0;
        for (const other of world.enemies) {
          if (other.id !== en.id && other.hp > 0 && dist(en.x, en.y, other.x, other.y) <= 48) {
            other.diseaseTimer = Math.max(other.diseaseTimer || 0, 4);
          }
        }
        for (const v of world.villagers) {
          if (v.hp > 0 && !v.inBuildingId && (v.defenceBuffTimer || 0) <= 0 && dist(en.x, en.y, v.x, v.y) <= 48) {
            v.diseaseTimer = Math.max(v.diseaseTimer || 0, 3.5);
          }
        }
      }
    }

    const stats = getEffectiveStats(en);

    // Find best visible, reachable player target (skip sheltered villagers, Nursery babies, and hidden PIA scouts!)
    let target = null;
    const aggroRange = en.mode === 'raid' ? 240 : 210;
    let bestD = aggroRange;
    for (const v of world.villagers) {
      if (v.hp <= 0 || v.inBuildingId) continue;
      if (v.ageStage === 'baby' && hasNursery) continue;
      const d = dist(en.x, en.y, v.x, v.y);
      if (v.stealthed && d > 38) continue;
      if (d < bestD) {
        bestD = d;
        target = v;
      }
    }

    if (!target && en.mode === 'raid') {
      let bestB = null;
      let bestBD = Infinity;
      for (const b of world.buildings) {
        if (b.hp <= 0) continue;
        const d = dist(en.x, en.y, b.x, b.y);
        if (d < bestBD) {
          bestBD = d;
          bestB = b;
        }
      }
      target = bestB;
    }

    if (!target) {
      if (en.rootTimer <= 0 && dist(en.x, en.y, en.homeX, en.homeY) > 26) {
        en.state = 'moving';
        en.animAction = 'walk';
        moveTowards(world, en, en.homeX, en.homeY, stats.speed * 0.75, dt);
      } else {
        en.state = 'idle';
        en.animAction = 'idle';
      }
      continue;
    }

    const targetRadius = target.radius || 12;
    const effectiveRange = stats.range + targetRadius;
    const d = dist(en.x, en.y, target.x, target.y);

    if (d > effectiveRange) {
      if (en.rootTimer > 0) {
        en.state = 'idle';
        en.animAction = 'idle';
      } else {
        en.state = 'moving';
        en.animAction = 'walk';
        moveTowards(world, en, target.x, target.y, stats.speed, dt);
      }
    } else if (en.attackTimer <= 0) {
      en.state = 'fighting';
      en.facing = target.x >= en.x ? 1 : -1;
      en.attackTimer = stats.attackCooldown;
      en.attackAnim = 0.42;
      en.animAction = 'attack';
      if (stats.ranged) {
        spawnProjectile(world, en, target, stats.atk, true, 'spear');
      } else {
        dealDamage(world, target, stats.atk, en.id);
        pushEvent(world, 'melee_hit', { x: target.x, y: target.y });
        pushEvent(world, 'melee_swing', {
          x: en.x,
          y: en.y,
          tx: target.x,
          ty: target.y,
          facing: en.facing,
          isEnemy: true,
          heavy: en.type === 'cannibal_brute',
        });
      }
    } else {
      en.state = 'fighting';
      en.facing = target.x >= en.x ? 1 : -1;
      en.animAction = en.attackAnim > 0 ? 'attack' : 'combat_ready';
    }
  }
}
