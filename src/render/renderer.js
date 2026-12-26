import { BUILDING_SPECS, SPELL_SPECS, TRAP_SPECS, VI_STRINGS } from '../config/constants.js';
import { canPlaceBuilding, canPlaceTrap } from '../engine/economy.js';
import { getScenery, getTileMap } from '../engine/tilemap.js';
import { isPointExplored } from '../engine/world.js';
import { getHdImage } from './hdAssets.js';
import { J2ME_PALETTE } from './pixelArt.js';
import {
  drawBuilding,
  drawCliffBlock,
  drawEnemy,
  drawFogOfWar,
  drawHandCursor,
  drawMammoth,
  drawProjectile,
  drawResourceNode,
  drawSpellEffect,
  drawStarburst,
  drawTerrain,
  drawTrap,
  drawVillager,
  drawWildlife,
} from './sprites.js';

export function createCamera(viewWidth, viewHeight, worldWidth, worldHeight) {
  return {
    x: 0,
    y: 0,
    zoom: 1,
    minZoom: 0.65,
    maxZoom: 1.8,
    viewWidth: Math.max(1, viewWidth),
    viewHeight: Math.max(1, viewHeight),
    worldWidth: Math.max(1, worldWidth),
    worldHeight: Math.max(1, worldHeight),
  };
}

export function clampCamera(camera) {
  camera.zoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, camera.zoom));
  const visW = camera.viewWidth / camera.zoom;
  const visH = camera.viewHeight / camera.zoom;
  const maxX = Math.max(0, camera.worldWidth - visW);
  const maxY = Math.max(0, camera.worldHeight - visH);
  camera.x = Math.max(0, Math.min(maxX, camera.x));
  camera.y = Math.max(0, Math.min(maxY, camera.y));
  return camera;
}

export function screenToWorld(camera, sx, sy) {
  return {
    x: camera.x + sx / camera.zoom,
    y: camera.y + sy / camera.zoom,
  };
}

export function worldToScreen(camera, wx, wy) {
  return {
    x: (wx - camera.x) * camera.zoom,
    y: (wy - camera.y) * camera.zoom,
  };
}

export function minimapPointToWorld(mx, my, mmWidth, mmHeight, world) {
  const rx = Math.max(0, Math.min(1, mx / Math.max(1, mmWidth)));
  const ry = Math.max(0, Math.min(1, my / Math.max(1, mmHeight)));
  return {
    x: rx * world.width,
    y: ry * world.height,
  };
}

const MINIMAP_REFRESH_MS = 500;
const minimapLayers = new WeakMap();

// Terrain, resources and fog change slowly, so they are redrawn twice a second instead of every frame
function getMinimapLayer(mmCanvas, world) {
  let layer = minimapLayers.get(mmCanvas);
  if (!layer) {
    layer = { canvas: document.createElement('canvas'), boxW: mmCanvas.width, boxH: mmCanvas.height };
    minimapLayers.set(mmCanvas, layer);
  }
  const now = performance.now();
  if (layer.world === world && now - layer.drawnAt < MINIMAP_REFRESH_MS) return layer.canvas;

  if (layer.world !== world) {
    // Keep the shape of the map: they range from almost square to twice as wide as tall
    const scale = Math.min(layer.boxW / world.width, layer.boxH / world.height);
    mmCanvas.width = layer.canvas.width = Math.round(world.width * scale);
    mmCanvas.height = layer.canvas.height = Math.round(world.height * scale);
  }
  layer.world = world;
  layer.drawnAt = now;

  const ctx = layer.canvas.getContext('2d');
  const map = getTileMap(world.levelId);
  const tw = layer.canvas.width / map.cols;
  const th = layer.canvas.height / map.rows;
  const colors = {
    ',': J2ME_PALETTE.dirtBase,
    '~': J2ME_PALETTE.waterBase,
    P: J2ME_PALETTE.waterBase,
    '#': '#6b7280',
    B: '#2f6b1c',
  };
  ctx.fillStyle = J2ME_PALETTE.grassMid;
  ctx.fillRect(0, 0, layer.canvas.width, layer.canvas.height);
  for (let i = 0; i < map.tiles.length; i++) {
    const color = colors[map.tiles[i]];
    if (!color) continue;
    const c = i % map.cols;
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(c * tw), Math.floor(((i - c) / map.cols) * th), Math.ceil(tw), Math.ceil(th));
  }

  const sx = layer.canvas.width / world.width;
  const sy = layer.canvas.height / world.height;
  for (const n of world.resourcesNodes) {
    ctx.fillStyle = n.type === 'rock' ? '#cbd5e1' : n.type === 'fish' ? '#38bdf8' : '#14532d';
    ctx.fillRect(Math.round(n.x * sx) - 1, Math.round(n.y * sy) - 1, 2, 2);
  }

  if (world.fog && Array.isArray(world.fog.explored)) {
    const { cellSize, cols, rows, explored } = world.fog;
    const cw = Math.ceil(cellSize * sx) + 1;
    const ch = Math.ceil(cellSize * sy) + 1;
    ctx.fillStyle = '#5c4e2a';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (explored[r * cols + c] !== 1) {
          ctx.fillRect(Math.floor(c * cellSize * sx), Math.floor(r * cellSize * sy), cw, ch);
        }
      }
    }
  }
  return layer.canvas;
}

export function drawMinimapToCanvas(mmCanvas, world, camera) {
  if (!mmCanvas || !mmCanvas.getContext || !world) return;
  const mmCtx = mmCanvas.getContext('2d');
  if (!mmCtx) return;

  const layer = getMinimapLayer(mmCanvas, world);
  const sx = mmCanvas.width / world.width;
  const sy = mmCanvas.height / world.height;
  mmCtx.imageSmoothingEnabled = false;
  mmCtx.drawImage(layer, 0, 0);

  mmCtx.fillStyle = '#f59e0b';
  for (const m of world.mammoths) {
    if (!isPointExplored(world, m.x, m.y)) continue;
    mmCtx.fillRect(Math.round(m.x * sx) - 1, Math.round(m.y * sy) - 1, 3, 3);
  }
  for (const a of world.wildlife || []) {
    if (!isPointExplored(world, a.x, a.y)) continue;
    mmCtx.fillStyle = a.type === 'tiger' ? '#fb923c' : '#d97706';
    mmCtx.fillRect(Math.round(a.x * sx) - 1, Math.round(a.y * sy) - 1, 2, 2);
  }
  mmCtx.fillStyle = '#38bdf8';
  for (const tr of world.traps || []) {
    mmCtx.fillRect(Math.round(tr.x * sx) - 1, Math.round(tr.y * sy) - 1, 2, 2);
  }

  mmCtx.fillStyle = '#fde047';
  for (const b of world.buildings) {
    mmCtx.fillRect(Math.round(b.x * sx) - 2, Math.round(b.y * sy) - 2, 5, 5);
  }
  mmCtx.fillStyle = '#ffffff';
  for (const v of world.villagers) {
    mmCtx.fillRect(Math.round(v.x * sx) - 1, Math.round(v.y * sy) - 1, 2, 2);
  }

  mmCtx.fillStyle = '#ef4444';
  for (const eb of world.enemyBuildings) {
    if (!isPointExplored(world, eb.x, eb.y)) continue;
    mmCtx.fillRect(Math.round(eb.x * sx) - 3, Math.round(eb.y * sy) - 3, 6, 6);
  }
  mmCtx.fillStyle = '#ff6b6b';
  for (const en of world.enemies) {
    if (!isPointExplored(world, en.x, en.y)) continue;
    mmCtx.fillRect(Math.round(en.x * sx) - 1, Math.round(en.y * sy) - 1, 3, 3);
  }

  if (camera) {
    mmCtx.strokeStyle = '#ffffff';
    mmCtx.lineWidth = 1.5;
    mmCtx.strokeRect(
      Math.round(camera.x * sx),
      Math.round(camera.y * sy),
      Math.round((camera.viewWidth / camera.zoom) * sx),
      Math.round((camera.viewHeight / camera.zoom) * sy)
    );
  }
}

export function createRenderer(canvas, minimapCanvas, modalMinimapCanvas = null) {
  const ctx = canvas?.getContext ? canvas.getContext('2d') : null;
  const floaters = [];
  const starbursts = [];
  const particles = [];
  const tapMarkers = [];
  const slashArcs = [];
  const deathAnims = [];
  let currentDpr = 1;
  let ambientClock = 0;
  let stepDustClock = 0;

  function pushTapMarker(x, y, kind = 'move') {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    tapMarkers.push({ x, y, kind, age: 0, life: 0.55 });
    if (tapMarkers.length > 20) tapMarkers.shift();
  }

  function spawnFloater(x, y, text, color = '#ffe838') {
    floaters.push({ x, y, text, color, age: 0, life: 1.35 });
    if (floaters.length > 80) floaters.splice(0, floaters.length - 80);
  }

  function spawnParticle(p) {
    particles.push({ age: 0, ...p });
    if (particles.length > 180) particles.splice(0, particles.length - 180);
  }

  function spawnBurst(x, y, count, color, speed = 42, size = 3, gravity = 65) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (i % 3) * 0.4;
      const sp = speed * (0.6 + (i % 4) * 0.22);
      spawnParticle({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 24,
        gravity,
        size,
        color,
        life: 0.45 + (i % 3) * 0.14,
      });
    }
  }

  function pushVisualEvents(events) {
    if (!Array.isArray(events)) return;
    for (const evt of events) {
      if (evt.type === 'work_hit') {
        if (evt.kind === 'chop') {
          spawnBurst(evt.x, evt.y - 10, 4, '#b57b42', 42, 3, 90);
          spawnBurst(evt.x, evt.y - 26, 2, '#4ade80', 26, 3, 28);
        } else if (evt.kind === 'mine') {
          spawnBurst(evt.x, evt.y - 6, 4, '#fef08a', 55, 2.5, 85);
          spawnBurst(evt.x, evt.y - 4, 3, '#cbd5e1', 38, 3, 95);
        } else if (evt.kind === 'build') {
          spawnBurst(evt.x, evt.y - 8, 4, '#fde047', 46, 2.5, 65);
          spawnBurst(evt.x, evt.y, 3, '#d6b47c', 30, 3.5, 45);
        } else if (evt.kind === 'fish') {
          spawnBurst(evt.x, evt.y, 5, '#e0f2fe', 40, 2.5, 85);
        } else if (evt.kind === 'forage') {
          spawnBurst(evt.x, evt.y - 8, 4, '#fb7185', 30, 2.5, 65);
        } else if (evt.kind === 'cook') {
          spawnParticle({ x: evt.x + 8, y: evt.y - 6, vx: 3, vy: -20, gravity: -5, size: 6, color: 'rgba(255,250,240,0.65)', life: 0.95 });
        } else if (evt.kind === 'craft') {
          spawnBurst(evt.x, evt.y - 6, 5, '#fb923c', 58, 2.5, 70);
        } else if (evt.kind === 'train') {
          spawnBurst(evt.x, evt.y, 3, '#7dd3fc', 36, 2.5, 80);
        } else if (evt.kind === 'eat') {
          spawnBurst(evt.x, evt.y, 3, '#fdba74', 28, 2.5, 75);
        } else if (evt.kind === 'dance') {
          spawnParticle({ x: evt.x + (Math.random() - 0.5) * 20, y: evt.y, vx: 6, vy: -24, gravity: -3, size: 13, glyph: '♪', color: '#f472b6', life: 1.1 });
        } else if (evt.kind === 'shaman') {
          spawnBurst(evt.x, evt.y - 12, 4, '#38bdf8', 32, 3, -10);
        }
      } else if (evt.type === 'trap_triggered') {
        spawnFloater(evt.x, evt.y - 26, '💥 Dính bẫy!', '#fde047');
        spawnBurst(evt.x, evt.y - 6, 10, '#f59e0b', 64, 4, 80);
      } else if (evt.type === 'spell_cast') {
        const sp = SPELL_SPECS[evt.spellId];
        spawnFloater(evt.x, evt.y - 32, `${sp?.icon || '✨'} ${sp?.nameVi || 'Phép!'}`, '#e0f2fe');
        spawnBurst(evt.x, evt.y - 10, 14, evt.spellId === 'disease' ? '#84cc16' : '#38bdf8', 70, 4, -12);
      } else if (evt.type === 'building_upgraded') {
        spawnFloater(evt.x, evt.y - 34, `⭐ Nâng cấp Lv.2!`, '#fde047');
        spawnBurst(evt.x, evt.y - 12, 16, '#facc15', 70, 4.5, 10);
      } else if (evt.type === 'scout_trained') {
        spawnFloater(evt.x, evt.y - 32, `🕵️ Trinh Sát PIA!`, '#4ade80');
        spawnBurst(evt.x, evt.y - 12, 10, '#4ade80', 48, 3.5, -10);
      } else if (evt.type === 'chief_elected') {
        spawnFloater(evt.x, evt.y - 36, `👑 Tân Tù Trưởng!`, '#fde047');
        spawnBurst(evt.x, evt.y - 16, 12, '#facc15', 52, 4, -14);
      } else if (evt.type === 'sleep_zzz') {
        spawnParticle({
          x: evt.x + 10,
          y: evt.y,
          vx: 8,
          vy: -22,
          gravity: -2,
          size: 12,
          glyph: 'z',
          color: '#bae6fd',
          life: 1.25,
        });
      } else if (evt.type === 'romance_heart') {
        spawnParticle({
          x: evt.x + (Math.random() - 0.5) * 18,
          y: evt.y,
          vx: (Math.random() - 0.5) * 12,
          vy: -28,
          gravity: -4,
          size: 13,
          glyph: '♥',
          color: '#ff3864',
          life: 1.2,
        });
      } else if (evt.type === 'melee_swing') {
        slashArcs.push({
          x: evt.x,
          y: evt.y - 16,
          angle: Math.atan2((evt.ty ?? evt.y) - evt.y, (evt.tx ?? (evt.x + (evt.facing || 1) * 20)) - evt.x),
          facing: evt.facing || 1,
          isEnemy: Boolean(evt.isEnemy),
          heavy: Boolean(evt.heavy),
          age: 0,
          life: 0.25,
        });
        if (slashArcs.length > 24) slashArcs.shift();
      } else if (evt.type === 'villager_died' || evt.type === 'enemy_died') {
        const isEnemy = evt.type === 'enemy_died';
        const spriteKey = isEnemy
          ? (evt.enemyType || 'cannibal_club')
          : evt.role === 'club' || evt.role === 'stone_axe' || evt.role === 'bone_mace'
            ? 'male_club'
            : evt.role === 'spear' || evt.role === 'stone_throw' || evt.role === 'tomahawk'
              ? 'male_spear'
              : evt.gender === 'F'
                ? 'female_worker'
                : 'male_worker';
        deathAnims.push({
          kind: 'unit',
          spriteKey,
          x: evt.x,
          y: evt.y,
          facing: evt.facing || 1,
          isEnemy,
          age: 0,
          life: 1.15,
        });
        spawnBurst(evt.x, evt.y - 10, 8, isEnemy ? '#fca5a5' : '#e2e8f0', 48, 3.5, 40);
      } else if (evt.type === 'building_destroyed') {
        deathAnims.push({
          kind: 'rubble',
          x: evt.x,
          y: evt.y,
          age: 0,
          life: 1.45,
        });
        spawnBurst(evt.x, evt.y - 6, 16, '#8a5526', 78, 5, 110);
        spawnBurst(evt.x, evt.y - 12, 12, '#cbd5e1', 64, 4.5, 95);
      } else if (evt.type === 'gather_complete') {
        const c =
          evt.nodeType === 'rock'
            ? '#cbd5e1'
            : evt.nodeType === 'fish'
              ? '#7dd3fc'
              : evt.nodeType === 'berry'
                ? '#f87171'
                : '#b57b42';
        spawnBurst(evt.x, evt.y - 6, 7, c, 44, 3);
      } else if (evt.type === 'resource_deposited' && evt.amount > 0) {
        const label = VI_STRINGS.resources[evt.resource] || evt.resource;
        spawnFloater(evt.x, evt.y - 28, `+${evt.amount} ${label}`, '#ffe838');
        spawnBurst(evt.x, evt.y - 12, 5, '#fde047', 30, 3, -15);
      } else if (evt.type === 'food_cooked' && evt.amount > 0) {
        spawnFloater(evt.x, evt.y - 28, `+${evt.amount} Đồ ăn`, '#fdba74');
        spawnBurst(evt.x, evt.y - 16, 6, '#fff7ed', 24, 4, -22);
      } else if (evt.type === 'weapon_crafted') {
        const label = evt.weaponNameVi || (evt.weaponType === 'spear' ? 'Giáo' : 'Chùy');
        spawnFloater(evt.x, evt.y - 28, `+1 ${label}`, '#e0f2fe');
        spawnBurst(evt.x, evt.y - 14, 8, '#fde047', 48, 3, 20);
      } else if (evt.type === 'damage') {
        spawnFloater(evt.x, evt.y - 26, `-${evt.amount}`, '#fca5a5');
        starbursts.push({ x: evt.x, y: evt.y - 14, age: 0, life: 0.34 });
        if (starbursts.length > 30) starbursts.shift();
        spawnBurst(evt.x, evt.y - 12, 5, '#f43f5e', 52, 3, 75);
      } else if (evt.type === 'baby_born' || evt.type === 'romance_started') {
        if (evt.type === 'baby_born') {
          spawnFloater(evt.x, evt.y - 36, '♥ Em bé ra đời!', '#ff80b5');
        }
        for (let i = 0; i < 6; i++) {
          spawnParticle({
            x: evt.x + (i - 2.5) * 9,
            y: evt.y - 20 - (i % 2) * 8,
            vx: (i - 2.5) * 6,
            vy: -26 - (i % 3) * 8,
            gravity: -6,
            size: 12,
            glyph: '♥',
            color: i % 2 === 0 ? '#ff3864' : '#ff80b5',
            life: 1.25,
          });
        }
      } else if (evt.type === 'villager_trained') {
        spawnFloater(evt.x, evt.y - 32, `★ Lv.${evt.gymLevel}!`, '#ffe838');
        spawnBurst(evt.x, evt.y - 20, 10, '#facc15', 56, 4, -10);
      } else if (evt.type === 'mammoth_hunted') {
        deathAnims.push({
          kind: 'unit',
          spriteKey: evt.wildlifeType || 'mammoth',
          x: evt.x,
          y: evt.y,
          facing: 1,
          isEnemy: true,
          age: 0,
          life: 1.0,
        });
        spawnFloater(evt.x, evt.y - 32, evt.label || '+10 Thịt & Xác Ma Mút!', '#fca5a5');
        spawnBurst(evt.x, evt.y - 12, 10, '#f87171', 54, 4, 55);
      } else if (evt.type === 'building_completed') {
        spawnBurst(evt.x, evt.y - 8, 12, '#fde047', 60, 4, 30);
      }
    }
  }

  function tickAmbientEmitters(world, frameDt) {
    // Subtle walking footstep dust puffs under running villagers & stomping mammoths
    stepDustClock += frameDt;
    if (stepDustClock >= 0.34) {
      stepDustClock = 0;
      for (const v of world.villagers) {
        if (!v.inBuildingId && (v.animAction === 'walk' || v.animAction === 'carry')) {
          spawnParticle({
            x: v.x - (v.facing || 1) * 5,
            y: v.y + 6,
            vx: -(v.facing || 1) * 8,
            vy: -8,
            gravity: -2,
            size: 3.5,
            color: 'rgba(218, 198, 146, 0.55)',
            life: 0.42,
          });
        }
      }
      for (const m of world.mammoths) {
        if (m.animAction === 'walk') {
          spawnParticle({
            x: m.x - (m.facing || 1) * 14,
            y: m.y + 11,
            vx: -(m.facing || 1) * 10,
            vy: -10,
            gravity: 5,
            size: 5,
            color: 'rgba(196, 172, 124, 0.55)',
            life: 0.52,
          });
        }
      }
      for (const a of world.wildlife || []) {
        if (a.animAction === 'walk') {
          spawnParticle({
            x: a.x - (a.facing || 1) * 10,
            y: a.y + 7,
            vx: -(a.facing || 1) * 9,
            vy: -7,
            gravity: 2,
            size: 3.5,
            color: 'rgba(218, 198, 146, 0.5)',
            life: 0.4,
          });
        }
      }
    }

    ambientClock += frameDt;
    if (ambientClock < 0.24) return;
    ambientClock = 0;

    // Gentle rising campfire smoke puffs & glowing embers on completed hearths
    for (const b of world.buildings) {
      if (!b.completed || b.hp <= 0) continue;
      if (b.type === 'chief_hut' || b.type === 'kitchen' || b.type === 'armoury') {
        const ox =
          b.type === 'armoury'
            ? (Math.floor(world.elapsed * 2) % 2 === 0 ? -16 : 16)
            : b.type === 'chief_hut'
              ? 9
              : 11;
        const oy = b.type === 'chief_hut' ? 12 : 2;
        spawnParticle({
          x: b.x + ox,
          y: b.y + oy,
          vx: 5,
          vy: -18,
          gravity: -4,
          size: 5,
          color: 'rgba(245, 245, 240, 0.42)',
          life: 1.3,
        });
        if (Math.floor(world.elapsed * 5 + b.x) % 2 === 0) {
          spawnParticle({
            x: b.x + ox + ((b.x % 5) - 2),
            y: b.y + oy + 2,
            vx: -3,
            vy: -28,
            gravity: -6,
            size: 2,
            color: '#fff042',
            life: 0.7,
          });
        }
      }
    }
  }

  function render(world, camera, uiState = {}, frameDt = 0.016) {
    if (!ctx || !canvas) return;
    const time = world.elapsed || 0;

    if (!world.paused) tickAmbientEmitters(world, frameDt);

    ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'medium';
    ctx.clearRect(0, 0, camera.viewWidth, camera.viewHeight);
    ctx.save();
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    drawTerrain(ctx, world, camera, time);

    // Placed defensive traps on ground layer
    for (const trap of world.traps || []) {
      drawTrap(ctx, trap, time);
    }

    // Active Shaman spell auras & disease clouds on ground layer
    for (const fx of world.spellEffects || []) {
      drawSpellEffect(ctx, fx, time);
    }

    const selectedSet = new Set(uiState.selectedIds || []);

    // Collect depth-sorted drawables near the screen; the margin covers sprites taller than their footprint
    const drawList = [];
    const left = camera.x - 90;
    const top = camera.y - 60;
    const right = camera.x + camera.viewWidth / camera.zoom + 90;
    const bottom = camera.y + camera.viewHeight / camera.zoom + 110;
    const collect = (list, kind) => {
      for (const e of list || []) {
        if (e.x > left && e.x < right && e.y > top && e.y < bottom) drawList.push({ y: e.y, kind, e });
      }
    };
    collect(getScenery(world.levelId).cliffs, 'cliff');
    collect(world.resourcesNodes, 'node');
    collect(world.buildings, 'building');
    collect(world.enemyBuildings, 'enemyBuilding');
    collect(world.mammoths, 'mammoth');
    collect(world.wildlife, 'wildlife');
    collect(world.villagers, 'villager');
    collect(world.enemies, 'enemy');

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) {
      if (item.kind === 'cliff') drawCliffBlock(ctx, item.e);
      else if (item.kind === 'node') drawResourceNode(ctx, item.e, time);
      else if (item.kind === 'building') {
        drawBuilding(ctx, item.e, false, time, uiState.selectedBuildingId === item.e.id);
      } else if (item.kind === 'enemyBuilding') {
        drawBuilding(ctx, item.e, true, time, false);
      } else if (item.kind === 'mammoth') drawMammoth(ctx, item.e, time);
      else if (item.kind === 'wildlife') drawWildlife(ctx, item.e, time);
      else if (item.kind === 'villager') drawVillager(ctx, item.e, selectedSet.has(item.e.id), time);
      else if (item.kind === 'enemy') drawEnemy(ctx, item.e, time);
    }

    for (const proj of world.projectiles) {
      drawProjectile(ctx, proj, time);
    }

    // Animated falling bodies, rising souls & collapsing building rubble!
    for (let i = deathAnims.length - 1; i >= 0; i--) {
      const da = deathAnims[i];
      da.age += frameDt;
      if (da.age >= da.life) {
        deathAnims.splice(i, 1);
        continue;
      }
      const t = da.age / da.life;
      ctx.save();
      if (da.kind === 'unit') {
        const img = getHdImage(da.spriteKey);
        const fallT = Math.min(1, t / 0.35);
        const alpha = t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45);
        if (img) {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(da.x, da.y + 4);
          ctx.rotate((da.facing >= 0 ? -1 : 1) * fallT * (Math.PI * 0.48));
          const deathDims = {
            mammoth: [76, 64],
            tiger: [60, 42],
            boar: [50, 32],
            deer: [48, 54],
          };
          const [w, h] = deathDims[da.spriteKey] || [38, 46];
          ctx.drawImage(img, -w / 2, -h * 0.85, w, h);
          ctx.restore();
        }
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.font = 'bold 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(da.isEnemy ? '💀' : '👻', da.x, da.y - 16 - t * 34);
      } else if (da.kind === 'rubble') {
        const alpha = Math.max(0, 1 - t);
        ctx.globalAlpha = alpha;
        for (let k = 0; k < 4; k++) {
          const r = 10 + t * 24 + k * 4;
          const ox = Math.cos(k * 1.7) * (8 + t * 18);
          const oy = -t * 26 - k * 5;
          ctx.fillStyle = k % 2 === 0 ? 'rgba(90, 82, 72, 0.55)' : 'rgba(180, 165, 145, 0.48)';
          ctx.beginPath();
          ctx.arc(da.x + ox, da.y + oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Sweeping melee weapon slash arcs!
    for (let i = slashArcs.length - 1; i >= 0; i--) {
      const s = slashArcs[i];
      s.age += frameDt;
      if (s.age >= s.life) {
        slashArcs.splice(i, 1);
        continue;
      }
      const t = s.age / s.life;
      const r = s.heavy ? 32 : 23;
      const spread = 1.25;
      const aStart = s.angle - spread * 0.65 + t * 0.45;
      const aEnd = s.angle + spread * 0.55 + t * 0.35;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = s.isEnemy ? '#ef4444' : '#fff7b0';
      ctx.lineWidth = (s.heavy ? 7 : 5) * (1 - t * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, aStart, aEnd);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r - 2, aStart + 0.15, aEnd - 0.1);
      ctx.stroke();
      ctx.restore();
    }

    // Live particles (smoke, fire sparks, wood chips, hearts!)
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += frameDt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += (p.gravity || 0) * frameDt;
      p.x += p.vx * frameDt;
      p.y += p.vy * frameDt;
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.glyph) {
        ctx.font = `bold ${p.size}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillStyle = p.color;
        ctx.fillText(p.glyph, Math.round(p.x), Math.round(p.y));
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.restore();
    }

    // Gentle sunlit golden jungle fireflies/pollen motes
    ctx.save();
    for (let i = 0; i < 16; i++) {
      const fx = ((i * 211 + Math.sin(time * 0.6 + i) * 34) % world.width + world.width) % world.width;
      const fy = ((i * 157 + Math.cos(time * 0.5 + i * 1.4) * 26) % world.height + world.height) % world.height;
      if (
        fx < camera.x - 20 ||
        fy < camera.y - 20 ||
        fx > camera.x + camera.viewWidth / camera.zoom + 20 ||
        fy > camera.y + camera.viewHeight / camera.zoom + 20
      ) {
        continue;
      }
      const glow = 0.35 + Math.abs(Math.sin(time * 2.2 + i)) * 0.55;
      ctx.fillStyle = `rgba(255, 250, 165, ${glow.toFixed(2)})`;
      ctx.fillRect(Math.round(fx), Math.round(fy), 3, 3);
    }
    ctx.restore();

    // Comic purple/white starburst hit effects
    for (let i = starbursts.length - 1; i >= 0; i--) {
      const sb = starbursts[i];
      sb.age += frameDt;
      if (sb.age >= sb.life) {
        starbursts.splice(i, 1);
        continue;
      }
      drawStarburst(ctx, sb.x, sb.y, sb.age / sb.life);
    }

    // Authentic finer 32px 2-tier dithered Fog of War
    drawFogOfWar(ctx, world, camera);

    // Expanding touch/click order confirmation ripples on terrain
    for (let i = tapMarkers.length - 1; i >= 0; i--) {
      const m = tapMarkers[i];
      m.age += frameDt;
      if (m.age >= m.life) {
        tapMarkers.splice(i, 1);
        continue;
      }
      const t = m.age / m.life;
      const alpha = Math.max(0, 1 - t);
      const color =
        m.kind === 'attack'
          ? '#ef4444'
          : m.kind === 'gather'
            ? '#4ade80'
            : m.kind === 'build' || m.kind === 'work'
              ? '#fbbf24'
              : '#ffe838';
      const r = 8 + t * 24;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#1a0e05';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, r, r * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, r, r * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Center dot pulse
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, Math.max(1.5, 4 * (1 - t)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Classic blue pixel tile selection hover box + dynamic action cursor (desktop mouse only!)
    if (uiState.lastInputType !== 'touch' && uiState.hoverWorld && !uiState.buildType && !uiState.dragBox) {
      const hx = Math.floor(uiState.hoverWorld.x / 32) * 32;
      const hy = Math.floor(uiState.hoverWorld.y / 32) * 32;
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 2;
      ctx.strokeRect(hx, hy, 32, 32);

      let cursorKind = 'default';
      if ((uiState.selectedIds?.length || 0) > 0) {
        const wx = uiState.hoverWorld.x;
        const wy = uiState.hoverWorld.y;
        const nearEnemy =
          world.enemies.some(e => Math.hypot(e.x - wx, e.y - wy) <= 28) ||
          world.enemyBuildings.some(eb => Math.hypot(eb.x - wx, eb.y - wy) <= eb.radius + 10) ||
          world.mammoths.some(m => Math.hypot(m.x - wx, m.y - wy) <= 32) ||
          (world.wildlife || []).some(a => Math.hypot(a.x - wx, a.y - wy) <= (a.radius || 16) + 14);
        if (nearEnemy) {
          cursorKind = 'attack';
        } else {
          const bHit = world.buildings.find(b => Math.hypot(b.x - wx, b.y - wy) <= b.radius + 10);
          if (bHit) {
            if (!bHit.completed || bHit.upgrading || bHit.hp < bHit.maxHp) cursorKind = 'build';
            else if (['kitchen', 'armoury', 'gym', 'range', 'disco', 'sanctuary', 'pia', 'tower'].includes(bHit.type)) {
              cursorKind = 'work';
            }
          } else {
            const nHit = world.resourcesNodes.find(n => Math.hypot(n.x - wx, n.y - wy) <= n.radius + 14);
            if (nHit) {
              cursorKind =
                nHit.type === 'tree'
                  ? 'chop'
                  : nHit.type === 'rock'
                    ? 'mine'
                    : nHit.type === 'fish'
                      ? 'fish'
                      : 'forage';
            }
          }
        }
      }
      drawHandCursor(ctx, uiState.hoverWorld.x, uiState.hoverWorld.y, cursorKind);
    }

    // Shaman spell target circle preview or Trap placement preview!
    if (uiState.castSpellId && uiState.hoverWorld) {
      const sp = SPELL_SPECS[uiState.castSpellId];
      if (sp) {
        ctx.save();
        ctx.translate(uiState.hoverWorld.x, uiState.hoverWorld.y);
        ctx.fillStyle = uiState.castSpellId === 'disease' ? 'rgba(132, 204, 22, 0.22)' : 'rgba(56, 189, 248, 0.22)';
        ctx.strokeStyle = uiState.castSpellId === 'disease' ? '#84cc16' : '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, sp.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    } else if (uiState.trapType && uiState.hoverWorld) {
      const tr = TRAP_SPECS[uiState.trapType];
      if (tr) {
        const ok = canPlaceTrap(world, uiState.trapType, uiState.hoverWorld.x, uiState.hoverWorld.y).ok;
        ctx.save();
        ctx.translate(uiState.hoverWorld.x, uiState.hoverWorld.y);
        ctx.fillStyle = ok ? 'rgba(74, 222, 128, 0.3)' : 'rgba(239, 68, 68, 0.4)';
        ctx.strokeStyle = ok ? '#22c55e' : '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, tr.triggerRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Building placement preview ghost (works with both PC mouse hover AND draggable mobile touch ghost!)
    const ghostPos = uiState.buildGhost || uiState.hoverWorld;
    if (uiState.buildType && ghostPos) {
      const spec = BUILDING_SPECS[uiState.buildType];
      if (spec) {
        const check = canPlaceBuilding(world, uiState.buildType, ghostPos.x, ghostPos.y);
        const gx = Math.round(ghostPos.x);
        const gy = Math.round(ghostPos.y);
        ctx.save();
        ctx.translate(gx, gy);
        ctx.fillStyle = check.ok ? 'rgba(74, 222, 128, 0.34)' : 'rgba(239, 68, 68, 0.44)';
        ctx.strokeStyle = check.ok ? '#22c55e' : '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.fillRect(-spec.radius, -spec.radius * 0.75, spec.radius * 2, spec.radius * 1.5);
        ctx.strokeRect(-spec.radius, -spec.radius * 0.75, spec.radius * 2, spec.radius * 1.5);

        const ghostImg = getHdImage(uiState.buildType);
        if (ghostImg) {
          ctx.save();
          ctx.globalAlpha = check.ok ? 0.78 : 0.48;
          const gw = spec.radius * 3.8;
          const gh = gw * (ghostImg.naturalHeight / Math.max(1, ghostImg.naturalWidth));
          ctx.drawImage(ghostImg, -gw / 2, -gh * 0.65, gw, gh);
          ctx.restore();
        }

        // Visual drag handle halo on mobile ghost so user knows they can drag it with a finger!
        if (uiState.buildGhost) {
          const pulse = 1 + Math.sin(time * 5) * 0.06;
          ctx.strokeStyle = check.ok ? '#ffe838' : '#fca5a5';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.ellipse(0, 4, (spec.radius + 14) * pulse, (spec.radius * 0.8 + 10) * pulse, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const label = uiState.buildGhost
          ? check.ok
            ? `${spec.nameVi} • Kéo hoặc bấm Xây ✓`
            : `${spec.nameVi} • Vị trí vướng ✕`
          : spec.nameVi;
        ctx.font = 'bold 13px monospace';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#1a0e05';
        ctx.lineWidth = 3;
        ctx.strokeText(label, 0, -spec.radius * 0.75 - 10);
        ctx.fillStyle = check.ok ? '#ffe838' : '#fca5a5';
        ctx.fillText(label, 0, -spec.radius * 0.75 - 10);
        ctx.restore();
      }
    }

    // Floating combat/economy pixel texts
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.age += frameDt;
      if (f.age >= f.life) {
        floaters.splice(i, 1);
        continue;
      }
      const alpha = 1 - f.age / f.life;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#140b03';
      ctx.lineWidth = 3;
      ctx.strokeText(f.text, Math.round(f.x), Math.round(f.y - f.age * 24));
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, Math.round(f.x), Math.round(f.y - f.age * 24));
      ctx.restore();
    }

    ctx.restore();

    // Subtle warm golden sunlit atmosphere vignette (makes pixel colors pop!)
    const vig = ctx.createRadialGradient(
      camera.viewWidth * 0.5,
      camera.viewHeight * 0.45,
      Math.min(camera.viewWidth, camera.viewHeight) * 0.32,
      camera.viewWidth * 0.5,
      camera.viewHeight * 0.5,
      Math.max(camera.viewWidth, camera.viewHeight) * 0.75
    );
    vig.addColorStop(0, 'rgba(255, 245, 190, 0.04)');
    vig.addColorStop(1, 'rgba(18, 12, 4, 0.22)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, camera.viewWidth, camera.viewHeight);

    // Screen-space drag-selection marquee box
    if (uiState.dragBox) {
      const { x1, y1, x2, y2 } = uiState.dragBox;
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 232, 56, 0.18)';
      ctx.strokeStyle = '#ffe838';
      ctx.lineWidth = 2;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    drawMinimapToCanvas(minimapCanvas, world, camera);
    if (modalMinimapCanvas && uiState.minimapOpen) {
      drawMinimapToCanvas(modalMinimapCanvas, world, camera);
    }
  }

  function resize(w, h, dpr = 1) {
    if (!canvas) return;
    currentDpr = Math.max(1, Number(dpr) || 1);
    canvas.width = Math.max(1, Math.floor(w * currentDpr));
    canvas.height = Math.max(1, Math.floor(h * currentDpr));
  }

  return { render, pushVisualEvents, pushTapMarker, resize };
}
