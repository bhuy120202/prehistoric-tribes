import { BUILDING_SPECS } from '../config/constants.js';
import { TILE_H, TILE_W } from '../config/maps.js';
import { getScenery, getTileMap, hash } from '../engine/tilemap.js';
import { getHdImage, getHdTerrainVersion } from './hdAssets.js';
import { J2ME_PALETTE, getSpriteAtlas } from './pixelArt.js';

// Procedural fallback scales when HD PNG sprites have not finished loading yet
const BUILDING_SCALE = 1.42;
const PROP_SCALE = 1.38;
const CHAR_SCALE = 1.4;

// Hand-painted HD PNG target footprints (in world pixels)
const HD_BUILDING_LAYOUT = {
  chief_hut: { w: 142, h: 128, anchorY: 0.72, yOff: 22 },
  hut: { w: 106, h: 103, anchorY: 0.75, yOff: 20 },
  store: { w: 122, h: 94, anchorY: 0.72, yOff: 20 },
  kitchen: { w: 124, h: 88, anchorY: 0.70, yOff: 18 },
  armoury: { w: 128, h: 105, anchorY: 0.72, yOff: 20 },
  gym: { w: 126, h: 86, anchorY: 0.70, yOff: 18 },
  range: { w: 124, h: 91, anchorY: 0.70, yOff: 18 },
  disco: { w: 126, h: 98, anchorY: 0.72, yOff: 20 },
  sanctuary: { w: 124, h: 110, anchorY: 0.74, yOff: 20 },
  tower: { w: 102, h: 118, anchorY: 0.80, yOff: 22 },
  pia: { w: 116, h: 97, anchorY: 0.72, yOff: 19 },
  nursery: { w: 122, h: 92, anchorY: 0.70, yOff: 18 },
  construction: { w: 112, h: 76, anchorY: 0.70, yOff: 18 },
  enemy_chief_hut: { w: 148, h: 112, anchorY: 0.72, yOff: 20 },
  enemy_war_hut: { w: 118, h: 102, anchorY: 0.74, yOff: 20 },
};

function blit(ctx, sprite, cx, cy, scale = PROP_SCALE, flipX = false, anchorY = 0.5) {
  if (!sprite || !sprite.canvas) return;
  const dw = Math.round(sprite.w * scale);
  const dh = Math.round(sprite.h * scale);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(cx), Math.round(cy));
  if (flipX) ctx.scale(-1, 1);
  ctx.drawImage(sprite.canvas, Math.round(-dw / 2), Math.round(-dh * anchorY), dw, dh);
  ctx.restore();
}

function drawHdSprite(ctx, img, cx, cy, targetW, targetH, opts = {}) {
  if (!img) return false;
  const {
    flipX = false,
    anchorY = 0.5,
    rotation = 0,
    scaleX = 1,
    scaleY = 1,
  } = opts;
  ctx.save();
  // 'high' costs 3x the frame time in dense forest on Retina displays and looks the same
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'medium';
  ctx.translate(cx, cy);
  if (rotation) ctx.rotate(rotation);
  ctx.scale((flipX ? -1 : 1) * scaleX, scaleY);
  ctx.drawImage(img, -targetW / 2, -targetH * anchorY, targetW, targetH);
  ctx.restore();
  return true;
}

function makeScaledPatternCanvas(img, tileSize) {
  if (!img || typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = tileSize;
  c.height = tileSize;
  const tctx = c.getContext('2d');
  tctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in tctx) tctx.imageSmoothingQuality = 'high';
  tctx.drawImage(img, 0, 0, tileSize, tileSize);
  return c;
}

function drawGroundShadow(ctx, x, y, rx, ry, alpha = 0.28) {
  ctx.save();
  ctx.fillStyle = `rgba(18, 12, 4, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y), Math.round(rx), Math.round(ry), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPixelBar(ctx, x, y, width, ratio, fillColor = '#22c55e') {
  const r = Math.max(0, Math.min(1, ratio));
  const rx = Math.round(x - width / 2);
  const ry = Math.round(y);
  ctx.fillStyle = '#140c04';
  ctx.fillRect(rx - 1, ry - 1, width + 2, 6);
  ctx.fillStyle = '#2d1a0a';
  ctx.fillRect(rx, ry, width, 4);
  ctx.fillStyle = fillColor;
  ctx.fillRect(rx, ry, Math.round(width * r), 4);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(rx, ry, Math.round(width * r), 1);
}

function drawHpBar(ctx, x, y, width, hp, maxHp, color = '#22c55e') {
  if (hp >= maxHp) return;
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  const c = ratio > 0.45 ? color : ratio > 0.22 ? '#facc15' : '#ef4444';
  drawPixelBar(ctx, x, y, width, ratio, c);
}

// === CACHED STATIC TERRAIN CANVAS ===
let terrainCacheLevel = null;
let terrainCacheVersion = -1;
let terrainCacheCanvas = null;

const GROUND_STEP = 4; // world px per sample of the ground colour map

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

// 1 where a tile is `kind`. Trees, stones and food stand on whatever ground surrounds them.
function groundMask(map, kind) {
  const { cols, rows } = map;
  const tiles = map.tiles.replaceAll('P', '~'); // fishing spots are in the water
  const mask = new Uint8Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === kind) mask[i] = 1;
    else if ('TRFB'.includes(tiles[i])) {
      const c = i % cols;
      const r = (i - c) / cols;
      let same = 0;
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
        for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) {
          if (tiles[y * cols + x] === kind) same += 1;
        }
      }
      if (same >= 4) mask[i] = 1;
    }
  }
  return mask;
}

// Blend the four nearest tiles, then wobble the border so coastlines and clearings look organic instead of square
function sampleGround(map, mask, seed, x, y) {
  const { cols, rows } = map;
  const fx = Math.max(0, Math.min(cols - 1, x / TILE_W - 0.5));
  const fy = Math.max(0, Math.min(rows - 1, y / TILE_H - 0.5));
  const c = Math.min(cols - 2, Math.floor(fx));
  const r = Math.min(rows - 2, Math.floor(fy));
  const i = r * cols + c;
  const sum = mask[i] + mask[i + 1] + mask[i + cols] + mask[i + cols + 1];
  if (sum === 0 || sum === 4) return sum / 4;
  const u = fx - c;
  const v = fy - r;
  const top = mask[i] + (mask[i + 1] - mask[i]) * u;
  const bottom = mask[i + cols] + (mask[i + cols + 1] - mask[i + cols]) * u;
  const s = (seed % 997) * 0.013;
  const wobble = Math.sin(x * 0.052 - y * 0.046 + s * 1.9) * 0.6 + Math.cos(x * 0.13 + y * 0.12) * 0.4;
  return top + (bottom - top) * v + wobble * 0.09;
}

function paintGround(ctx, world, dirtPat) {
  const map = getTileMap(world.levelId);
  const w = Math.ceil(world.width / GROUND_STEP);
  const h = Math.ceil(world.height / GROUND_STEP);
  const layer = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  };
  const small = layer(w, h);
  const smallCtx = small.getContext('2d');
  const paint = (mask, colorAt) => {
    const image = smallCtx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const wx = (x + 0.5) * GROUND_STEP;
        const wy = (y + 0.5) * GROUND_STEP;
        const color = colorAt(sampleGround(map, mask, world.seed, wx, wy));
        if (color) image.data.set(color, (y * w + x) * 4);
      }
    }
    smallCtx.putImageData(image, 0, 0);
  };

  // Dirt clearings: textured inside, with a shaded grass rim and an earthy shoulder
  const dirt = groundMask(map, ',');
  paint(dirt, v => (v >= 0.42 ? [0, 0, 0, 255] : null));
  const textured = layer(world.width, world.height);
  const texCtx = textured.getContext('2d');
  texCtx.drawImage(small, 0, 0, w * GROUND_STEP, h * GROUND_STEP);
  texCtx.globalCompositeOperation = 'source-in';
  texCtx.fillStyle = dirtPat;
  texCtx.fillRect(0, 0, world.width, world.height);
  ctx.drawImage(textured, 0, 0);
  paint(dirt, v => (v < 0.3 || v >= 0.56 ? null : v < 0.42 ? [24, 82, 10, 122] : [128, 84, 24, 130]));
  ctx.drawImage(small, 0, 0, w * GROUND_STEP, h * GROUND_STEP);

  // Lakes: grassy bank, sandy beach, dark shoreline, then lighter towards deep water
  const dark = [...rgb(J2ME_PALETTE.waterDark), 255];
  const base = [...rgb(J2ME_PALETTE.waterBase), 255];
  const deep = [...rgb(J2ME_PALETTE.waterMid), 255];
  const sand = [...rgb(J2ME_PALETTE.dirtBase), 255];
  paint(groundMask(map, '~'), v => {
    if (v < 0.22) return null;
    if (v < 0.3) return [28, 92, 12, 170];
    if (v < 0.44) return sand;
    if (v < 0.5) return [74, 52, 24, 255];
    if (v < 0.62) return dark;
    return v < 0.86 ? base : deep;
  });
  ctx.drawImage(small, 0, 0, w * GROUND_STEP, h * GROUND_STEP);
}

function buildTerrainCache(world) {
  if (typeof document === 'undefined') return null;
  const atlas = getSpriteAtlas();
  const hdGrass = getHdImage('tile_grass');
  const hdDirt = getHdImage('tile_dirt');
  const hdMushroom = getHdImage('mushroom_cluster');
  const hdFern = getHdImage('fern_bush');
  const hdPalmShrub = getHdImage('palm_shrub');
  const hdPebble = getHdImage('pebble_group');
  const hdLilies = getHdImage('water_lilies');
  const c = document.createElement('canvas');
  c.width = world.width;
  c.height = world.height;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = Boolean(hdGrass || hdDirt);

  // 1. Tile hand-painted sunlit meadow grass (or crisp procedural fallback)
  const grassSource = hdGrass ? makeScaledPatternCanvas(hdGrass, 224) : atlas.grassTile.canvas;
  if (grassSource) {
    const grassPat = ctx.createPattern(grassSource, 'repeat');
    ctx.fillStyle = grassPat;
    ctx.fillRect(0, 0, world.width, world.height);
  } else {
    ctx.fillStyle = J2ME_PALETTE.grassBase;
    ctx.fillRect(0, 0, world.width, world.height);
  }

  // 2. Soft sunlit meadow patches & subtle shaded groves across the terrain
  for (let i = 0; i < 34; i++) {
    const px = ((i * 293 + world.seed) % (world.width - 120)) + 60;
    const py = ((i * 197 + world.seed * 3) % (world.height - 120)) + 60;
    const rx = 60 + (i % 4) * 30;
    const ry = 40 + (i % 3) * 20;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(155, 240, 70, 0.08)' : 'rgba(18, 72, 8, 0.09)';
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Dirt clearings and lakes, straight from the map tiles
  const dirtSource = hdDirt ? makeScaledPatternCanvas(hdDirt, 192) : atlas.dirtTile.canvas;
  const dirtPat = dirtSource ? ctx.createPattern(dirtSource, 'repeat') : J2ME_PALETTE.dirtBase;
  paintGround(ctx, world, dirtPat);

  // 4. Floating water lilies on the lakes
  const scenery = getScenery(world.levelId);
  for (const wp of scenery.lilies) {
    if (hdLilies) {
      drawHdSprite(ctx, hdLilies, wp.x, wp.y, 44, 34, { flipX: wp.cell % 2 === 0, anchorY: 0.6 });
    } else {
      ctx.fillStyle = '#1f7a24';
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, 7, 0.35, Math.PI * 2);
      ctx.arc(wp.x + 9, wp.y + 4, 5, 0.5, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.arc(wp.x + 2, wp.y - 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Thickets of ferns & low palm shrubs that block the way
  for (const u of scenery.thickets) {
    const img = u.cell % 3 === 0 ? hdPalmShrub : hdFern;
    const sc = 1.1 + hash(u.cell + 5) * 0.4;
    drawGroundShadow(ctx, u.x + 1, u.y + 4, 15 * sc, 5.5 * sc, 0.22);
    if (img) {
      drawHdSprite(ctx, img, u.x, u.y + 5, 38 * sc, 30 * sc, { flipX: u.cell % 2 === 0, anchorY: 0.85 });
    } else {
      ctx.fillStyle = '#1d6b14';
      ctx.beginPath();
      ctx.ellipse(u.x, u.y, 13 * sc, 7 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3ca822';
      ctx.beginPath();
      ctx.ellipse(u.x - 3, u.y - 2, 8 * sc, 5 * sc, -0.3, 0, Math.PI * 2);
      ctx.ellipse(u.x + 4, u.y - 1, 7 * sc, 4.5 * sc, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 6. Mossy grey stone pebble clusters & hand-painted red-cap spotted mushrooms
  for (const pb of scenery.pebbles) {
    const size = pb.cell % 3;
    if (hdPebble) {
      const sc = 0.72 + size * 0.14;
      drawGroundShadow(ctx, pb.x + 1, pb.y + 3, 12 * sc, 5 * sc, 0.22);
      drawHdSprite(ctx, hdPebble, pb.x, pb.y + 4, 28 * sc, 18 * sc, { flipX: pb.cell % 2 === 0, anchorY: 0.8 });
    } else {
      const rx = 4 + size * 1.4;
      const ry = 2.6 + size * 0.9;
      ctx.fillStyle = 'rgba(20, 32, 10, 0.28)';
      ctx.beginPath();
      ctx.ellipse(pb.x + 1, pb.y + 1.5, rx + 1, ry + 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5c665f';
      ctx.beginPath();
      ctx.ellipse(pb.x, pb.y, rx, ry, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8b968e';
      ctx.beginPath();
      ctx.ellipse(pb.x - rx * 0.14, pb.y - ry * 0.16, rx * 0.78, ry * 0.72, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(235, 242, 232, 0.65)';
      ctx.beginPath();
      ctx.ellipse(pb.x - rx * 0.25, pb.y - ry * 0.35, rx * 0.36, ry * 0.26, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const m of scenery.mushrooms) {
    drawGroundShadow(ctx, m.x, m.y + 4, 11, 4.5, 0.24);
    if (hdMushroom) {
      drawHdSprite(ctx, hdMushroom, m.x, m.y + 4, 28, 30, { anchorY: 0.85 });
    } else {
      blit(ctx, atlas.mushroomCluster, m.x, m.y, 1.35, false, 0.72);
    }
  }

  return c;
}

export function drawCliffBlock(ctx, cliff) {
  const atlas = getSpriteAtlas();
  const key = cliff.variant === 'outcrop' ? 'cliff_outcrop' : 'cliff_ridge';
  const hdImg = getHdImage(key) || getHdImage('rock_pile');
  drawGroundShadow(ctx, cliff.x + 3, cliff.y + 14, 34, 13, 0.32);
  if (hdImg) {
    const isOutcrop = cliff.variant === 'outcrop';
    drawHdSprite(ctx, hdImg, cliff.x, cliff.y + 16, isOutcrop ? 76 : 80, isOutcrop ? 68 : 62, {
      flipX: Boolean(cliff.flipX),
      anchorY: 0.82,
    });
  } else {
    blit(ctx, atlas.cliffBlock, cliff.x, cliff.y, 1.65, Boolean(cliff.flipX), 0.55);
  }
}

export function drawTerrain(ctx, world, camera, time) {
  const hdVer = getHdTerrainVersion();
  if (terrainCacheLevel !== world.levelId || terrainCacheVersion !== hdVer || !terrainCacheCanvas) {
    terrainCacheLevel = world.levelId;
    terrainCacheVersion = hdVer;
    terrainCacheCanvas = buildTerrainCache(world);
  }

  // 'high' here resamples the whole screen every frame and more than halves the frame rate on Retina displays
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'low';
  if (terrainCacheCanvas) {
    const sx = Math.max(0, Math.floor(camera.x - 4));
    const sy = Math.max(0, Math.floor(camera.y - 4));
    const sw = Math.min(world.width - sx, Math.ceil(camera.viewWidth / camera.zoom + 12));
    const sh = Math.min(world.height - sy, Math.ceil(camera.viewHeight / camera.zoom + 12));
    if (sw > 0 && sh > 0) {
      ctx.drawImage(terrainCacheCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    }
  } else {
    ctx.fillStyle = J2ME_PALETTE.grassBase;
    ctx.fillRect(0, 0, world.width, world.height);
  }

  const right = camera.x + camera.viewWidth / camera.zoom;
  const bottom = camera.y + camera.viewHeight / camera.zoom;

  // Animated glints on open water
  const map = getTileMap(world.levelId);
  ctx.fillStyle = 'rgba(200, 242, 255, 0.6)';
  ctx.beginPath();
  for (let r = Math.floor(camera.y / TILE_H); r <= Math.min(map.rows - 1, bottom / TILE_H); r++) {
    for (let c = Math.floor(camera.x / TILE_W); c <= Math.min(map.cols - 1, right / TILE_W); c++) {
      const cell = r * map.cols + c;
      if (map.tiles[cell] !== '~' || hash(cell + 6) > 0.12) continue;
      const gx = (c + 0.5) * TILE_W + Math.sin(time * 1.4 + cell) * 8;
      const gy = (r + 0.5) * TILE_H + Math.cos(time * 1.1 + cell) * 3;
      ctx.moveTo(gx + 13, gy);
      ctx.ellipse(gx, gy, 13, 2.2, 0, 0, Math.PI * 2);
    }
  }
  ctx.fill();

  // Animated swaying painterly wildflowers with green stem & soft petals!
  for (const f of world.flowers) {
    if (f.x < camera.x - 10 || f.y < camera.y - 10 || f.x > right + 10 || f.y > bottom + 10) continue;
    const sway = Math.sin(time * 2.4 + f.x * 0.05) * 1.4;
    const fx = f.x;
    const fy = f.y;
    ctx.fillStyle = 'rgba(24, 72, 10, 0.35)';
    ctx.beginPath();
    ctx.ellipse(fx, fy + 3, 4.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2d7a14';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 3);
    ctx.lineTo(fx + sway, fy - 2);
    ctx.stroke();
    ctx.fillStyle = f.color;
    for (let p = 0; p < 5; p++) {
      const ang = (p * Math.PI * 2) / 5 + sway * 0.1;
      ctx.beginPath();
      ctx.arc(fx + sway + Math.cos(ang) * 2.6, fy - 2 + Math.sin(ang) * 2.2, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fff59d';
    ctx.beginPath();
    ctx.arc(fx + sway, fy - 2, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawResourceNode(ctx, node, time) {
  const atlas = getSpriteAtlas();
  const { x, y, type } = node;
  const shaking = (node.shakeTimer || 0) > 0;
  const hitJolt = shaking ? Math.sin(time * 58 + x) : 0;

  if (type === 'tree') {
    const isPalm = (Math.round(x + y) % 3) !== 0;
    const hdImg = getHdImage(isPalm ? 'palm_tree' : 'jungle_tree');
    const flipX = (Math.round(x) % 2) === 0;
    drawGroundShadow(ctx, x + 5, y + 12, isPalm ? 22 : 28, 9.5, 0.28);
    if (hdImg) {
      const swayRad =
        Math.sin(time * 1.45 + x * 0.03) * (isPalm ? 0.034 : 0.022) + hitJolt * 0.095;
      const w = isPalm ? 72 : 94;
      const h = isPalm ? 90 : 92;
      drawHdSprite(ctx, hdImg, x + hitJolt * 2.2, y + 14, w, h, {
        flipX,
        anchorY: 0.9,
        rotation: swayRad,
      });
    } else {
      const sp = isPalm ? atlas.palmTreeA : atlas.jungleTree;
      const sway = Math.sin(time * 1.5 + x * 0.03) * 1.4 + hitJolt * 3.5;
      blit(ctx, sp, x + sway * 0.4, y + 16, PROP_SCALE, flipX, 0.88);
    }
  } else if (type === 'rock') {
    const hdImg = getHdImage('rock_pile');
    drawGroundShadow(ctx, x + 2, y + 10, 26, 10, 0.3);
    if (hdImg) {
      drawHdSprite(ctx, hdImg, x + hitJolt * 1.8, y + 12, 62, 50, {
        flipX: (Math.round(x) % 2) === 0,
        anchorY: 0.8,
        scaleX: shaking ? 1.03 : 1,
        scaleY: shaking ? 0.96 : 1,
      });
    } else {
      blit(ctx, atlas.rockPile, x + hitJolt * 2, y + 10, PROP_SCALE, false, 0.78);
    }
  } else if (type === 'berry') {
    const hdImg = getHdImage('berry_bush');
    drawGroundShadow(ctx, x + 1, y + 8, 20, 8, 0.26);
    if (hdImg) {
      const breeze = Math.sin(time * 2.1 + x * 0.04) * 0.02 + hitJolt * 0.08;
      drawHdSprite(ctx, hdImg, x + hitJolt * 1.5, y + 10, 54, 46, {
        flipX: (Math.round(x) % 2) === 0,
        anchorY: 0.82,
        rotation: breeze,
      });
    } else {
      const sp = (Math.round(x) % 2) === 0 ? atlas.berryRed : atlas.berryOrange;
      blit(ctx, sp, x + hitJolt * 1.5, y + 8, PROP_SCALE, false, 0.78);
    }
  } else if (type === 'fish') {
    const ripple = (time * 15) % 16;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(Math.round(x), Math.round(y), 6 + ripple * 0.85, 3.5 + ripple * 0.45, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
    ctx.lineWidth = 1.5;
    const ripple2 = ((time * 15) + 8) % 16;
    ctx.beginPath();
    ctx.ellipse(Math.round(x), Math.round(y), 5 + ripple2 * 0.7, 3 + ripple2 * 0.38, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const phase = time * 2.8 + y * 0.1;
    const arc = Math.max(0, Math.sin(phase));
    const fx = x + Math.cos(phase) * 7;
    const fy = y - arc * 12;
    const tilt = Math.cos(phase) * 0.55;
    const hdFish = getHdImage('fish');
    if (hdFish) {
      drawHdSprite(ctx, hdFish, fx, fy, 30, 17, {
        flipX: Math.sin(phase * 0.5) < 0,
        anchorY: 0.5,
        rotation: -tilt,
        scaleX: 1,
        scaleY: 0.95 + arc * 0.12,
      });
    } else {
      ctx.save();
      ctx.fillStyle = J2ME_PALETTE.outline;
      ctx.fillRect(Math.round(fx) - 7, Math.round(fy) - 4, 14, 8);
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(Math.round(fx) - 6, Math.round(fy) - 3, 10, 6);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(Math.round(fx) + 4, Math.round(fy) - 4, 3, 8);
      ctx.restore();
    }
  } else if (type === 'meat') {
    const hdImg = getHdImage('meat_drop');
    drawGroundShadow(ctx, x, y + 6, 16, 6.5, 0.26);
    if (hdImg) {
      drawHdSprite(ctx, hdImg, x, y + 7, 42, 26, { anchorY: 0.74 });
    } else {
      blit(ctx, atlas.meatDrop, x, y + 6, PROP_SCALE, false, 0.7);
    }
  }
}

function drawCustomBuilding(ctx, type, x, y, level, time, staffCount = 0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  // Earthy stone foundation ring
  ctx.fillStyle = '#331b07';
  ctx.beginPath();
  ctx.ellipse(0, 6, 36, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = level >= 2 ? '#d4a347' : '#b88642';
  ctx.beginPath();
  ctx.ellipse(0, 5, 33, 19, 0, 0, Math.PI * 2);
  ctx.fill();

  if (type === 'range') {
    // Timber fence + 2 archery/spear straw targets
    ctx.strokeStyle = '#3b2009';
    ctx.lineWidth = 3;
    ctx.strokeRect(-26, -12, 52, 24);
    for (const tx of [-12, 12]) {
      ctx.fillStyle = '#5c3415';
      ctx.fillRect(tx - 2, -22, 4, 24);
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(tx, -16, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tx, -16, 6.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(tx, -16, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (type === 'disco') {
    // Stone & bamboo party floor with flashing colored disco lights!
    const beat = Math.floor(time * 6) % 4;
    const colors = ['#f43f5e', '#facc15', '#38bdf8', '#a855f7'];
    ctx.fillStyle = '#291709';
    ctx.fillRect(-26, -10, 52, 24);
    for (let gx = -22; gx < 22; gx += 11) {
      for (let gy = -7; gy < 11; gy += 9) {
        const ci = (Math.abs(gx + gy) + beat) % colors.length;
        ctx.fillStyle = staffCount > 0 ? colors[ci] : 'rgba(214, 178, 92, 0.45)';
        ctx.fillRect(gx, gy, 9, 7);
      }
    }
    // Bamboo DJ booth + hanging crystal skull disco ball
    ctx.fillStyle = '#704319';
    ctx.fillRect(-24, -28, 4, 22);
    ctx.fillRect(20, -28, 4, 22);
    ctx.fillRect(-26, -30, 52, 5);
    ctx.fillStyle = colors[beat];
    ctx.beginPath();
    ctx.arc(0, -21, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-2, -23, 2, 2);
    if (level >= 2) {
      // Jacuzzi hot tub on the side!
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(22, 8, 11, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5c3415';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else if (type === 'sanctuary') {
    // Mystical stone shrine with glowing purple/cyan spirit totem
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.ellipse(0, 2, 26, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = level >= 2 ? '#c084fc' : '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 2, 20, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Totem pillar
    ctx.fillStyle = '#334155';
    ctx.fillRect(-8, -32, 16, 34);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-6, -30, 12, 30);
    // Glowing skull eyes
    const glow = 0.6 + Math.sin(time * 5) * 0.4;
    ctx.fillStyle = level >= 2 ? `rgba(216, 180, 254, ${glow})` : `rgba(56, 189, 248, ${glow})`;
    ctx.beginPath();
    ctx.arc(-3, -22, 2.5, 0, Math.PI * 2);
    ctx.arc(3, -22, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -34, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'tower') {
    // Tall timber & stone watchtower!
    ctx.fillStyle = '#4d2b0d';
    ctx.fillRect(-15, -42, 6, 48);
    ctx.fillRect(9, -42, 6, 48);
    ctx.fillStyle = '#704319';
    ctx.fillRect(-18, -28, 36, 12);
    ctx.fillStyle = level >= 2 ? '#94a3b8' : '#b57b42';
    ctx.fillRect(-16, -26, 32, 8);
    // Thatch lookout roof
    ctx.fillStyle = '#241305';
    ctx.beginPath();
    ctx.moveTo(-26, -36);
    ctx.lineTo(0, -56);
    ctx.lineTo(26, -36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = level >= 2 ? '#f59e0b' : '#caa934';
    ctx.beginPath();
    ctx.moveTo(-23, -37);
    ctx.lineTo(0, -53);
    ctx.lineTo(23, -37);
    ctx.closePath();
    ctx.fill();
    // Sentry flag
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, -64, 12 + Math.sin(time * 6) * 2, 7);
    ctx.fillStyle = '#241305';
    ctx.fillRect(-1, -65, 2, 13);
  } else if (type === 'pia') {
    // Camouflaged leafy stealth intelligence center with peeking eyes!
    ctx.fillStyle = '#14532d';
    ctx.beginPath();
    ctx.arc(0, -10, 24, Math.PI, 0);
    ctx.lineTo(24, 6);
    ctx.lineTo(-24, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(-10, -12, 12, 0, Math.PI * 2);
    ctx.arc(10, -12, 12, 0, Math.PI * 2);
    ctx.arc(0, -22, 13, 0, Math.PI * 2);
    ctx.fill();
    // Dark slit with animated peeking eyes!
    ctx.fillStyle = '#090907';
    ctx.fillRect(-11, -9, 22, 8);
    const look = Math.sin(time * 2.5) * 2;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-4, -5, 3, 0, Math.PI * 2);
    ctx.arc(4, -5, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-4 + look * 0.5, -5, 1.4, 0, Math.PI * 2);
    ctx.arc(4 + look * 0.5, -5, 1.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'nursery') {
    // Cozy fenced wooden baby playpen with colorful hay rug & rattle flag
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.ellipse(0, 2, 25, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wooden fence posts around pen
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const fx = Math.cos(a) * 26;
      const fy = Math.sin(a) * 15;
      ctx.fillStyle = '#3b2009';
      ctx.fillRect(fx - 3, fy - 12, 6, 14);
      ctx.fillStyle = '#b57b42';
      ctx.fillRect(fx - 2, fy - 11, 4, 12);
    }
    // Cute canopy & pink bow sign
    ctx.fillStyle = '#ff63b1';
    ctx.beginPath();
    ctx.arc(-4, -18, 5, 0, Math.PI * 2);
    ctx.arc(4, -18, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(0, -18, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawBuilding(ctx, building, isEnemy, time, selected = false) {
  const atlas = getSpriteAtlas();
  const { x, y, type, radius, completed, hp, maxHp } = building;
  const level = building.level || 1;

  // Soft wide compound drop shadow
  drawGroundShadow(ctx, x + 3, y + 16, radius + 16, radius * 0.66, 0.28);

  // Classic J2ME golden/yellow selection border
  if (selected) {
    ctx.save();
    ctx.strokeStyle = '#ffef38';
    ctx.lineWidth = 3;
    ctx.strokeRect(
      Math.round(x - radius - 12),
      Math.round(y - radius - 8),
      Math.round((radius + 12) * 2),
      Math.round((radius + 10) * 1.72)
    );
    ctx.restore();
  }

  const spriteKey = isEnemy ? (HD_BUILDING_LAYOUT[type] ? type : 'enemy_war_hut') : !completed ? 'construction' : (HD_BUILDING_LAYOUT[type] ? type : 'hut');
  const hdImg = getHdImage(spriteKey);

  // Iconic 2008 "rattle huts" romance shake, construction hammer bounce, or combat hit jolt!
  const isRattling = Boolean(building.rattling);
  const isShaking = (building.shakeTimer || 0) > 0;
  let bDx = 0;
  let bDy = 0;
  let bRot = 0;
  let bSx = 1;
  let bSy = 1;
  if (isRattling) {
    const rp = time * 17;
    bDx = Math.sin(rp) * 2.8;
    bDy = -Math.abs(Math.sin(rp)) * 2.4;
    bRot = Math.sin(rp) * 0.075;
    bSx = 1 + Math.cos(rp * 2) * 0.055;
    bSy = 1 - Math.cos(rp * 2) * 0.055;
  } else if (isShaking) {
    bDx = Math.sin(time * 55 + x) * 2.6;
    bSy = 0.97;
    bSx = 1.03;
  }

  const isCustomFallback = !isEnemy && completed && ['range', 'disco', 'sanctuary', 'tower', 'pia', 'nursery'].includes(type);
  if (hdImg) {
    const layout = HD_BUILDING_LAYOUT[spriteKey] || HD_BUILDING_LAYOUT.hut;
    drawHdSprite(ctx, hdImg, x + bDx, y + layout.yOff + bDy, layout.w, layout.h, {
      anchorY: layout.anchorY,
      rotation: bRot,
      scaleX: bSx,
      scaleY: bSy,
    });
    // Subtle live animations atop the 6 new HD building sprites
    if (!isEnemy && completed && type === 'disco' && (building.staffCount || 0) > 0) {
      const beat = Math.floor(time * 6) % 4;
      const discoColors = ['rgba(244,114,182,0.34)', 'rgba(250,204,21,0.34)', 'rgba(56,189,248,0.34)', 'rgba(168,85,247,0.34)'];
      ctx.save();
      ctx.fillStyle = discoColors[beat];
      ctx.beginPath();
      ctx.arc(x, y - 16, 12 + Math.sin(time * 10) * 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (!isEnemy && completed && type === 'sanctuary') {
      const glow = 0.22 + Math.sin(time * 4.5) * 0.14;
      ctx.save();
      ctx.fillStyle = level >= 2 ? `rgba(192,132,252,${glow.toFixed(2)})` : `rgba(56,189,248,${glow.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y - 34, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (isCustomFallback) {
    drawCustomBuilding(ctx, type, x + bDx, y + 6 + bDy, level, time, building.staffCount || 0);
  } else {
    let sprite;
    if (isEnemy) {
      sprite = atlas.buildings[type] || atlas.buildings.enemy_war_hut;
    } else if (!completed) {
      sprite = atlas.buildings.construction;
    } else {
      sprite = atlas.buildings[type] || atlas.buildings.hut;
    }
    blit(ctx, sprite, x + bDx, y + 20 + bDy, BUILDING_SCALE, false, 0.72);
  }

  // Golden Lv.2 upgrade badge on upgraded buildings!
  if (!isEnemy && completed && level >= 2) {
    ctx.save();
    ctx.fillStyle = '#1a0e05';
    ctx.fillRect(x + radius - 14, y - radius - 8, 28, 13);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(x + radius - 13, y - radius - 7, 26, 11);
    ctx.fillStyle = '#251406';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Lv.2', x + radius, y - radius + 1.5);
    ctx.restore();
  }

  // Red/white hit flash ring when a building takes combat damage
  if ((building.hitFlash || 0) > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 110, 90, ${Math.min(0.42, building.hitFlash * 2)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, radius + 4, radius * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Warm romantic heart glow or cozy sleeping Zzz above active huts!
  if (isRattling) {
    const pulse = 0.65 + Math.sin(time * 10) * 0.35;
    ctx.save();
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#1a0e05';
    ctx.lineWidth = 3;
    const hy = y - radius - 12 - Math.abs(Math.sin(time * 6)) * 6;
    ctx.strokeText('♥ ♥', x, hy);
    ctx.fillStyle = `rgba(255, 64, 128, ${pulse.toFixed(2)})`;
    ctx.fillText('♥ ♥', x, hy);
    ctx.restore();
  } else if ((building.sleepers || 0) > 0) {
    const zy = y - radius - 10 - ((time * 12) % 12);
    ctx.save();
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#140c04';
    ctx.lineWidth = 2.5;
    ctx.strokeText('Zzz', x + 12, zy);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('Zzz', x + 12, zy);
    ctx.restore();
  }

  // Live animated campfire glow + flickering sparks on completed hearth buildings!
  if (completed && ['chief_hut', 'kitchen', 'armoury', 'enemy_chief_hut'].includes(type)) {
    const flick = Math.floor(time * 9) % 3;
    const pulse = 0.88 + Math.sin(time * 11 + x) * 0.14;
    const drawFlame = (fx, fy, size = 1) => {
      ctx.save();
      ctx.fillStyle = `rgba(255, 174, 42, ${(0.2 * pulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, (17 + flick * 2) * size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = flick === 0 ? '#fff042' : '#ff7b14';
      ctx.beginPath();
      ctx.ellipse(fx, fy - 2 - flick * 0.7, 3.2 * size, (4.8 + flick * 0.8) * size, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffce0';
      ctx.beginPath();
      ctx.ellipse(fx, fy - 1 - flick * 0.4, 1.5 * size, 2.5 * size, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    if (type === 'chief_hut') drawFlame(x + 9, y + 18, 0.95);
    if (type === 'kitchen') {
      drawFlame(x + 11, y + 7, 0.85);
      // Animated water sparkle in hot-spring pool on the left of kitchen!
      const spX = Math.round(x - 28 + Math.sin(time * 3) * 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(spX, Math.round(y + 1), 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (type === 'armoury') {
      drawFlame(x - 16, y + 4, 0.88);
      drawFlame(x + 16, y + 4, 0.88);
    }
    if (type === 'enemy_chief_hut') {
      drawFlame(x - 22, y + 12, 0.95);
      drawFlame(x + 22, y + 12, 0.95);
    }
  }

  // Construction or Upgrade green/amber pixel progress bar!
  if (!completed && !isEnemy) {
    const spec = BUILDING_SPECS[type];
    const ratio = Math.min(1, building.buildProgress / Math.max(0.1, spec.buildTime));
    drawPixelBar(ctx, x, y - radius - 22, 54, ratio, '#22c55e');
  } else if (building.upgrading && !isEnemy) {
    const spec = BUILDING_SPECS[type];
    const ratio = Math.min(1, (building.upgradeProgress || 0) / Math.max(1, spec?.upgradeTime || 14));
    drawPixelBar(ctx, x, y - radius - 22, 54, ratio, '#f59e0b');
  } else {
    drawHpBar(ctx, x, y - radius - 22, 58, hp, maxHp, isEnemy ? '#ef4444' : '#22c55e');
  }
}

function drawThoughtOrCarry(ctx, v, time, atlas) {
  // Overhead wooden carry signboard when transporting resources (yt_max center!)
  if (v.carryType) {
    const bx = Math.round(v.x);
    const by = Math.round(v.y - 48);
    ctx.fillStyle = J2ME_PALETTE.outline;
    ctx.fillRect(bx - 12, by - 11, 24, 20);
    ctx.fillStyle = '#e6cc68';
    ctx.fillRect(bx - 11, by - 10, 22, 18);
    ctx.fillStyle = '#a8842a';
    ctx.fillRect(bx - 11, by + 6, 22, 2);
    const icon =
      v.carryType === 'wood'
        ? atlas.hudIcons.wood
        : v.carryType === 'stone'
          ? atlas.hudIcons.stone
          : atlas.hudIcons.food;
    blit(ctx, icon, bx, by - 1, 0.9, false, 0.5);
    return;
  }

  if (!v.bubble) return;
  const bob = Math.round(Math.sin(time * 5) * 2);
  const bx = Math.round(v.x - 16);
  const by = Math.round(v.y - 46 + bob);

  if (v.bubble === 'heart') {
    ctx.save();
    ctx.fillStyle = J2ME_PALETTE.outline;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('♥', Math.round(v.x), Math.round(v.y - 40 + bob));
    ctx.fillStyle = '#ff3864';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('♥', Math.round(v.x), Math.round(v.y - 41 + bob));
    ctx.restore();
    return;
  }

  // Iconic fluffy sky-blue thought cloud (yt_max left!)
  blit(ctx, atlas.fx.thoughtCloud, bx, by, 1.25, false, 0.5);
  ctx.save();
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyphs = {
    food: '🍖',
    sleep: 'Zzz',
    flower: '✿',
    fight: '⚔',
    cook: '🔥',
    craft: '⚒',
    gym: '★',
    music: '♪',
    shaman: '🔮',
    scout: '🕵',
    sad: '🌧',
  };
  ctx.fillStyle = '#1e293b';
  ctx.fillText(glyphs[v.bubble] || '•', bx, by - 3);
  ctx.restore();
}

function resolveEffectiveAction(entity) {
  if (entity.animAction) return entity.animAction;
  const st = entity.state || 'idle';
  if (st === 'fighting') return (entity.attackAnim || 0) > 0 ? 'attack' : 'combat_ready';
  if (st === 'moving') return 'walk';
  if (st === 'returning') return 'carry';
  if (st === 'gathering') return 'chop';
  if (st === 'building') return 'build';
  if (st === 'working') return 'cook';
  if (st === 'training') return 'train';
  if (st === 'eating') return 'eat';
  if (st === 'sleeping') return 'sleep';
  if (st === 'depressed') return 'depressed';
  if (st === 'picking_flowers') return 'flower';
  return 'idle';
}

function getUnitAnimTransform(action, time, seed = 0, facing = 1, attackAnim = 0, hitFlash = 0) {
  let dx = 0;
  let dy = 0;
  let rot = 0;
  let sx = 1;
  let sy = 1;

  if (action === 'attack' || attackAnim > 0) {
    // Windup pull-back -> explosive strike lunge -> recovery
    const u = Math.max(0, Math.min(1, 1 - attackAnim / 0.42));
    if (u < 0.3) {
      const k = u / 0.3;
      dx = -3.2 * k * facing;
      dy = -2.2 * k;
      rot = -0.18 * k * facing;
      sx = 1 - 0.04 * k;
      sy = 1 + 0.06 * k;
    } else if (u < 0.65) {
      const k = (u - 0.3) / 0.35;
      dx = (-3.2 + 10.5 * k) * facing;
      dy = -2.2 * (1 - k) + 1.2 * k;
      rot = (-0.18 + 0.4 * k) * facing;
      sx = 1 + 0.08 * k;
      sy = 1 - 0.06 * k;
    } else {
      const k = (u - 0.65) / 0.35;
      dx = 7.3 * (1 - k) * facing;
      dy = 1.2 * (1 - k);
      rot = 0.22 * (1 - k) * facing;
    }
  } else if (action === 'chop' || action === 'mine' || action === 'build' || action === 'craft') {
    // Rhythmic lift-and-strike swing synced to 0.68s work beat
    const phase = (time * 9.2 + seed) % (Math.PI * 2);
    const lift = Math.sin(phase);
    const snap = lift < 0 ? Math.pow(-lift, 0.55) : -lift * 0.65;
    dx = snap * 3.2 * facing;
    dy = lift > 0 ? -lift * 2.8 : 0.8;
    rot = snap * 0.19 * facing;
    sx = 1 + (lift < 0 ? 0.05 : -0.02);
    sy = 1 + (lift < 0 ? -0.06 : 0.04);
  } else if (action === 'fish') {
    const p = time * 5.2 + seed;
    const jab = Math.max(0, Math.sin(p));
    dx = jab * 4.2 * facing;
    dy = -jab * 1.4;
    rot = jab * 0.14 * facing;
  } else if (action === 'forage' || action === 'flower') {
    const p = time * 5.8 + seed;
    dy = 2.4 + Math.sin(p) * 1.4;
    rot = (0.14 + Math.sin(p) * 0.06) * facing;
    sy = 0.94;
  } else if (action === 'depressed') {
    // Slumped low-energy posture with heavy sigh bob
    const sigh = Math.sin(time * 1.8 + seed);
    dy = 4.2 + sigh * 0.8;
    rot = 0.12 * facing;
    sx = 1.03;
    sy = 0.88 - sigh * 0.02;
  } else if (action === 'cook') {
    const p = time * 6.4 + seed;
    dx = Math.cos(p) * 1.6;
    dy = -Math.abs(Math.sin(p)) * 1.5;
    rot = Math.sin(p) * 0.09 * facing;
  } else if (action === 'train') {
    const p = time * 7.2 + seed;
    const press = (Math.sin(p) + 1) * 0.5;
    dy = -press * 4.5;
    sx = 1.05 - press * 0.08;
    sy = 0.93 + press * 0.12;
  } else if (action === 'eat') {
    const p = time * 7.5 + seed;
    dy = 1.5 - Math.abs(Math.sin(p)) * 1.6;
    sx = 1.03;
    sy = 0.96 + Math.abs(Math.sin(p)) * 0.04;
  } else if (action === 'dance') {
    const p = time * 9.5 + seed;
    dx = Math.sin(p) * 3.8;
    dy = -Math.abs(Math.sin(p * 2)) * 3.2;
    rot = Math.sin(p) * 0.16;
  } else if (action === 'shaman') {
    const p = time * 5.4 + seed;
    dy = -Math.abs(Math.sin(p)) * 2.2;
    rot = Math.sin(p) * 0.08;
  } else if (action === 'combat_ready') {
    const p = time * 6.5 + seed;
    dy = -Math.abs(Math.sin(p)) * 1.6;
    rot = 0.06 * facing;
    sx = 1.03;
    sy = 0.97;
  } else if (action === 'walk' || action === 'carry') {
    const p = time * 8.6 + seed;
    dy = -Math.abs(Math.sin(p)) * 3.6;
    rot = Math.sin(p) * 0.085 + 0.03 * facing;
    sx = 1 - Math.cos(p * 2) * 0.035;
    sy = 1 + Math.cos(p * 2) * 0.045;
  } else {
    // Gentle idle breathing
    const breath = Math.sin(time * 2.7 + seed) * 0.025;
    sx = 1 - breath * 0.5;
    sy = 1 + breath;
  }

  // Hit-recoil knockback when taking damage
  if (hitFlash > 0) {
    const k = Math.min(1, hitFlash / 0.22);
    dx -= 4.5 * k * facing;
    rot -= 0.16 * k * facing;
  }

  return { dx, dy, rot, sx, sy };
}

function drawSteppingFeet(ctx, x, y, action, time, seed, facing) {
  if (action !== 'walk' && action !== 'carry') return;
  const p = time * 8.6 + seed;
  const stride = Math.sin(p) * 5.2;
  const liftA = Math.max(0, Math.cos(p)) * 2.6;
  const liftB = Math.max(0, -Math.cos(p)) * 2.6;
  ctx.save();
  ctx.fillStyle = '#3b2009';
  ctx.beginPath();
  ctx.ellipse(x + stride * facing - 2, y + 6 - liftA, 3.6, 2.2, 0, 0, Math.PI * 2);
  ctx.ellipse(x - stride * facing + 2, y + 6 - liftB, 3.6, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawActionToolOverlay(ctx, v, x, y, action, time, seed) {
  const f = v.facing >= 0 ? 1 : -1;

  // Visible carried resource bundle in hands when returning to store/chief hut!
  if (action === 'carry' && v.carryType) {
    const bob = -Math.abs(Math.sin(time * 8.6 + seed)) * 3.2;
    const cx = x + f * 9;
    const cy = y - 16 + bob;
    ctx.save();
    ctx.translate(cx, cy);
    if (v.carryType === 'wood') {
      // Bundle of 3 timber logs
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = '#241305';
        ctx.fillRect(-10, -4 + i * 3, 20, 4);
        ctx.fillStyle = i === 1 ? '#b57b42' : '#8a5526';
        ctx.fillRect(-9, -3 + i * 3, 18, 2);
      }
      ctx.fillStyle = '#f3d285';
      ctx.fillRect(7, -3, 2, 7);
    } else if (v.carryType === 'stone') {
      ctx.fillStyle = '#1f2937';
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9ca3af';
      ctx.beginPath();
      ctx.ellipse(-1, -1, 7, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(-4, -3, 4, 2);
    } else if (v.carryType === 'bones') {
      ctx.fillStyle = '#1f160c';
      ctx.fillRect(-9, -3, 18, 6);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-8, -2, 16, 4);
      ctx.beginPath();
      ctx.arc(-8, -2, 2.5, 0, Math.PI * 2);
      ctx.arc(-8, 2, 2.5, 0, Math.PI * 2);
      ctx.arc(8, -2, 2.5, 0, Math.PI * 2);
      ctx.arc(8, 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Meat haunch / basket of berries
      ctx.fillStyle = '#241305';
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 6, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.ellipse(-1, 0, 6.5, 4.5, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(5, -2, 5, 3);
    }
    ctx.restore();
    return;
  }

  if (action === 'chop' || action === 'mine' || action === 'build' || action === 'craft') {
    const phase = (time * 9.2 + seed) % (Math.PI * 2);
    const swing = Math.sin(phase);
    const angle = swing > 0 ? -1.45 * swing : 0.95 * Math.pow(-swing, 0.55);
    ctx.save();
    ctx.translate(x + f * 7, y - 20);
    ctx.scale(f, 1);
    ctx.rotate(angle);
    // Wooden tool handle
    ctx.fillStyle = '#241305';
    ctx.fillRect(-2, -19, 5, 22);
    ctx.fillStyle = '#b57b42';
    ctx.fillRect(-1, -18, 3, 20);
    if (action === 'chop') {
      // Stone axe blade
      ctx.fillStyle = '#1f2937';
      ctx.beginPath();
      ctx.moveTo(1, -20);
      ctx.lineTo(12, -16);
      ctx.lineTo(10, -8);
      ctx.lineTo(1, -11);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(2, -18);
      ctx.lineTo(10, -15);
      ctx.lineTo(8.5, -10);
      ctx.lineTo(2, -12);
      ctx.closePath();
      ctx.fill();
    } else if (action === 'mine') {
      // Curved stone pickaxe head
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, -11, 10, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -11, 10, -Math.PI * 0.82, -Math.PI * 0.18);
      ctx.stroke();
    } else {
      // Chunky stone mallet hammer (building / armoury forging)
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(-6, -22, 14, 9);
      ctx.fillStyle = action === 'craft' ? '#94a3b8' : '#a8a29e';
      ctx.fillRect(-5, -21, 12, 7);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-4, -20, 10, 2);
    }
    ctx.restore();
    return;
  }

  if (action === 'fish') {
    const jab = Math.max(0, Math.sin(time * 5.2 + seed));
    ctx.save();
    ctx.translate(x + f * (6 + jab * 6), y - 18 + jab * 3);
    ctx.scale(f, 1);
    ctx.rotate(0.45 + jab * 0.25);
    ctx.fillStyle = '#241305';
    ctx.fillRect(-4, -2, 30, 4);
    ctx.fillStyle = '#b57b42';
    ctx.fillRect(-3, -1, 24, 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(21, -2, 6, 4);
    ctx.restore();
    return;
  }

  if (action === 'cook') {
    const p = time * 6.4 + seed;
    ctx.save();
    ctx.translate(x + f * 9 + Math.cos(p) * 3, y - 18 + Math.sin(p) * 2);
    ctx.scale(f, 1);
    ctx.rotate(0.4 + Math.sin(p) * 0.3);
    ctx.fillStyle = '#5c3415';
    ctx.fillRect(-1, -14, 3, 18);
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.arc(1, 5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (action === 'train') {
    const press = (Math.sin(time * 7.2 + seed) + 1) * 0.5;
    const by = y - 28 - press * 14;
    ctx.save();
    ctx.translate(x, by);
    // Prehistoric stone barbell pressed overhead!
    ctx.fillStyle = '#241305';
    ctx.fillRect(-18, -2, 36, 4);
    ctx.fillStyle = '#b57b42';
    ctx.fillRect(-17, -1, 34, 2);
    for (const sx of [-16, 16]) {
      ctx.fillStyle = '#1f2937';
      ctx.beginPath();
      ctx.arc(sx, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9ca3af';
      ctx.beginPath();
      ctx.arc(sx - 1, -1, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (action === 'eat') {
    const munch = Math.abs(Math.sin(time * 7.5 + seed));
    ctx.save();
    ctx.translate(x + f * 9, y - 21 - munch * 4);
    ctx.scale(f, 1);
    ctx.rotate(-0.4 + munch * 0.3);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(-6, -1.5, 7, 3);
    ctx.fillStyle = '#9a3412';
    ctx.beginPath();
    ctx.ellipse(3, 0, 5.5, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.ellipse(2, -1, 3.8, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (action === 'shaman') {
    // Glowing shaman spirit staff
    const bob = Math.sin(time * 5.4 + seed) * 3;
    ctx.save();
    ctx.translate(x + f * 12, y - 20 + bob);
    ctx.fillStyle = '#3b2009';
    ctx.fillRect(-1.5, -18, 3, 30);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, -20, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(-1, -21, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function drawVillager(ctx, v, selected, time) {
  const atlas = getSpriteAtlas();
  const x = Math.round(v.x);
  const y = Math.round(v.y);
  const seed = (v.id ? v.id.charCodeAt(v.id.length - 1) : 1) * 1.37;
  const action = resolveEffectiveAction(v);

  // When tucked inside a Hut sleeping or romancing, hide standing sprite (show selection marker if selected!)
  if (v.inBuildingId) {
    if (selected) {
      ctx.save();
      ctx.strokeStyle = '#ffef38';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    return;
  }

  // Chief's golden leadership aura ring under feet!
  if (v.isChief) {
    const pulse = 1 + Math.sin(time * 3.5) * 0.08;
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 20 * pulse, 9 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Classic J2ME bright red tile foot-highlight when selected (pg_1 center!)
  if (selected) {
    ctx.fillStyle = 'rgba(239, 35, 35, 0.86)';
    ctx.fillRect(x - 16, y - 5, 32, 14);
    ctx.strokeStyle = '#ffef38';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 16, y - 5, 32, 14);
  }

  drawGroundShadow(ctx, x, y + 6, v.ageStage === 'baby' ? 9 : 13, 5, 0.32);

  if (v.ageStage === 'baby') {
    const hdBaby = getHdImage('baby');
    if (hdBaby) {
      const anim = getUnitAnimTransform(action === 'walk' ? 'walk' : 'idle', time * 0.72, seed, v.facing, 0, v.hitFlash || 0);
      drawHdSprite(ctx, hdBaby, x + anim.dx, y + 7 + anim.dy * 0.6, 24, 30, {
        flipX: v.facing < 0,
        anchorY: 0.9,
        rotation: anim.rot * 0.7,
        scaleX: anim.sx,
        scaleY: anim.sy,
      });
    } else {
      const frame = Math.floor(time * 5 + x * 0.05) % 2;
      blit(ctx, atlas.villagers.baby[frame], x, y + 7, 1.35, v.facing < 0, 0.9);
    }
    return;
  }

  drawSteppingFeet(ctx, x, y, action, time, seed, v.facing);

  const hdKey =
    v.role === 'club' || v.role === 'stone_axe' || v.role === 'bone_mace'
      ? 'male_club'
      : v.role === 'spear' || v.role === 'stone_throw' || v.role === 'tomahawk'
        ? 'male_spear'
        : v.gender === 'F'
          ? 'female_worker'
          : 'male_worker';
  const hdImg = getHdImage(hdKey);
  const dims =
    hdKey === 'male_spear'
      ? { w: 56, h: 50 }
      : hdKey === 'male_club'
        ? { w: 43, h: 52 }
        : hdKey === 'female_worker'
          ? { w: 26, h: 48 }
          : { w: 32, h: 49 };

  const anim = getUnitAnimTransform(action, time, seed, v.facing, v.attackAnim || 0, v.hitFlash || 0);

  ctx.save();
  if (v.stealthed) ctx.globalAlpha = 0.48;
  if (hdImg) {
    drawHdSprite(ctx, hdImg, x + anim.dx, y + 8 + anim.dy, dims.w, dims.h, {
      flipX: v.facing < 0,
      anchorY: 0.93,
      rotation: anim.rot,
      scaleX: anim.sx,
      scaleY: anim.sy,
    });
  } else {
    const moving = action === 'walk' || action === 'carry';
    const frame = moving ? Math.floor(time * 8 + x * 0.06) % 4 : 0;
    let sprite;
    if (['chop', 'mine', 'forage', 'build'].includes(action) && v.role === 'worker') {
      sprite = atlas.villagers.gather;
    } else {
      const key = `${v.gender}_${v.role}`;
      const frames = atlas.villagers[key] || atlas.villagers.M_worker;
      sprite = frames[frame % frames.length];
    }
    blit(ctx, sprite, x + anim.dx, y + 7 + anim.dy, CHAR_SCALE, v.facing < 0, 0.92);
  }
  ctx.restore();

  // Animated action tool / carried bundle right in villager's hands!
  drawActionToolOverlay(ctx, v, x + anim.dx, y + anim.dy, action, time, seed);

  // Iconic PIA Scout stealth eyes peeking out of bushes!
  if (v.stealthed) {
    ctx.save();
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('👀', x, y - 34);
    ctx.restore();
  }

  // Chief golden crown overhead!
  if (v.isChief) {
    ctx.save();
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('👑', x + anim.dx, y - 43 + anim.dy);
    ctx.restore();
  }

  // Shaman Defence Buff shield ring
  if ((v.defenceBuffTimer || 0) > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y - 16, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Disease toxic aura
  if ((v.diseaseTimer || 0) > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(132, 204, 22, 0.35)';
    ctx.beginPath();
    ctx.arc(x, y - 16, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Hit flash silhouette highlight
  if ((v.hitFlash || 0) > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 95, 75, ${Math.min(0.45, v.hitFlash * 2.1)})`;
    ctx.beginPath();
    ctx.ellipse(x + anim.dx, y - 16 + anim.dy, 13, 19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Golden stars for Gym / Range trained warriors!
  const stars = Math.max(v.gymLevel || 0, v.rangeLevel || 0);
  if (stars > 0) {
    ctx.fillStyle = '#1a0e05';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    const starY = v.isChief ? y - 54 : y - 42;
    ctx.fillText('★'.repeat(stars), x + 1, starY + 1);
    ctx.fillStyle = '#ffe838';
    ctx.fillText('★'.repeat(stars), x, starY);
  }

  // Green mini status bar under feet when busy/selected
  if (selected || v.state === 'training' || v.state === 'building') {
    let ratio = v.energy / 100;
    if (v.state === 'training') {
      if ((v.rangeProgress || 0) > 0) {
        ratio = v.rangeProgress / BUILDING_SPECS.range.trainTime;
      } else if (v.bubble === 'scout' || (v.workTimer || 0) > 0) {
        ratio = (v.workTimer || 0) / BUILDING_SPECS.pia.trainTime;
      } else {
        ratio = (v.gymProgress || 0) / BUILDING_SPECS.gym.trainTime;
      }
    }
    drawPixelBar(ctx, x, y + 10, 26, ratio, '#22c55e');
  }

  drawHpBar(ctx, x, y - 46, 28, v.hp, v.maxHp, '#22c55e');
  drawThoughtOrCarry(ctx, v, time, atlas);
}

export function drawEnemy(ctx, en, time) {
  const atlas = getSpriteAtlas();
  const x = Math.round(en.x);
  const y = Math.round(en.y);
  const isBrute = en.type === 'cannibal_brute';
  const seed = (en.id ? en.id.charCodeAt(en.id.length - 1) : 3) * 1.91;
  const action = resolveEffectiveAction(en);

  drawGroundShadow(ctx, x, y + 7, isBrute ? 18 : 13, isBrute ? 6.5 : 5, 0.34);
  drawSteppingFeet(ctx, x, y, action, time, seed, en.facing);

  const hdImg = getHdImage(en.type) || getHdImage('cannibal_club');
  const anim = getUnitAnimTransform(action, time, seed, en.facing, en.attackAnim || 0, en.hitFlash || 0);
  if (hdImg) {
    const dims = isBrute
      ? { w: 72, h: 67 }
      : en.type === 'cannibal_spear'
        ? { w: 58, h: 53 }
        : { w: 43, h: 53 };
    drawHdSprite(ctx, hdImg, x + anim.dx, y + 8 + anim.dy, dims.w, dims.h, {
      flipX: en.facing < 0,
      anchorY: 0.92,
      rotation: anim.rot,
      scaleX: anim.sx,
      scaleY: anim.sy,
    });
  } else {
    const frame = action === 'walk' ? Math.floor(time * 8 + x * 0.06) % 4 : 0;
    const frames = atlas.enemies[en.type] || atlas.enemies.cannibal_club;
    const scale = isBrute ? 1.55 : CHAR_SCALE;
    blit(ctx, frames[frame % frames.length], x + anim.dx, y + 7 + anim.dy, scale, en.facing < 0, 0.92);
  }

  if ((en.hitFlash || 0) > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 220, 180, ${Math.min(0.5, en.hitFlash * 2.2)})`;
    ctx.beginPath();
    ctx.ellipse(x + anim.dx, y - 18 + anim.dy, isBrute ? 19 : 13, isBrute ? 24 : 19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if ((en.rootTimer || 0) > 0) {
    // Net trap ropes binding rooted enemy!
    ctx.save();
    ctx.strokeStyle = '#e7d494';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y - 10, 14, 10, 0, 0, Math.PI * 2);
    ctx.moveTo(x - 12, y - 16);
    ctx.lineTo(x + 12, y - 4);
    ctx.moveTo(x + 12, y - 16);
    ctx.lineTo(x - 12, y - 4);
    ctx.stroke();
    ctx.restore();
  }
  if ((en.diseaseTimer || 0) > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(132, 204, 22, 0.42)';
    ctx.beginPath();
    ctx.arc(x, y - 18, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawHpBar(ctx, x, y - (isBrute ? 58 : 46), isBrute ? 36 : 28, en.hp, en.maxHp, '#ef4444');
}

export function drawWildlife(ctx, a, time) {
  const x = Math.round(a.x);
  const y = Math.round(a.y);
  const f = a.facing >= 0 ? 1 : -1;
  const seed = (a.id ? a.id.charCodeAt(a.id.length - 1) : 2) * 1.7;
  const walking = a.animAction === 'walk';
  const attacking = (a.attackAnim || 0) > 0;

  const layout =
    a.type === 'tiger'
      ? { w: 66, h: 47, shadowRx: 21, shadowRy: 7.5, hpY: 42 }
      : a.type === 'boar'
        ? { w: 56, h: 36, shadowRx: 18, shadowRy: 6.5, hpY: 36 }
        : { w: 54, h: 60, shadowRx: 16, shadowRy: 6.5, hpY: 54 };

  drawGroundShadow(ctx, x, y + 7, layout.shadowRx, layout.shadowRy, 0.32);

  let dx = 0;
  let dy = 0;
  let rot = 0;
  let sx = 1;
  let sy = 1;
  if (attacking) {
    const u = Math.max(0, Math.min(1, 1 - a.attackAnim / 0.4));
    const lunge = Math.sin(u * Math.PI);
    dx = lunge * 9 * f;
    dy = -lunge * 4.5;
    rot = lunge * 0.16 * f;
    sx = 1 + lunge * 0.08;
    sy = 1 - lunge * 0.06;
  } else if (walking) {
    const speedFreq = a.type === 'deer' ? 8.2 : a.type === 'tiger' ? 7.6 : 8.8;
    const p = time * speedFreq + seed;
    const bounceAmp = a.type === 'deer' ? 4.2 : a.type === 'tiger' ? 3.4 : 2.8;
    dy = -Math.abs(Math.sin(p)) * bounceAmp;
    rot = Math.sin(p) * 0.075;
    sx = 1 - Math.cos(p * 2) * 0.03;
    sy = 1 + Math.cos(p * 2) * 0.035;
  } else {
    const breath = Math.sin(time * 2.6 + seed) * 0.022;
    sx = 1 - breath * 0.5;
    sy = 1 + breath;
  }
  if ((a.hitFlash || 0) > 0) {
    dx -= 3.5 * f;
    rot -= 0.12 * f;
  }

  const hdImg = getHdImage(a.type);
  if (hdImg) {
    drawHdSprite(ctx, hdImg, x + dx, y + 9 + dy, layout.w, layout.h, {
      flipX: f < 0,
      anchorY: 0.9,
      rotation: rot,
      scaleX: sx,
      scaleY: sy,
    });
  } else {
    // Crisp fallback silhouette while PNG finishes loading
    ctx.save();
    ctx.translate(x + dx, y + dy);
    ctx.scale(f, 1);
    ctx.fillStyle = a.type === 'tiger' ? '#f97316' : a.type === 'boar' ? '#6b3e26' : '#b4692c';
    ctx.strokeStyle = '#241305';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -10, 15, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if ((a.hitFlash || 0) > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 220, 175, ${Math.min(0.45, a.hitFlash * 2)})`;
    ctx.beginPath();
    ctx.ellipse(x + dx, y - 12 + dy, layout.shadowRx, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  drawHpBar(ctx, x, y - layout.hpY, 30, a.hp, a.maxHp, a.type === 'tiger' ? '#ef4444' : '#f59e0b');
}

export function drawTrap(ctx, trap, time) {
  const x = Math.round(trap.x);
  const y = Math.round(trap.y);
  ctx.save();
  ctx.translate(x, y);
  if (trap.type === 'net_trap') {
    ctx.strokeStyle = '#e7d494';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.ellipse(0, 0, 18, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(231, 212, 148, 0.25)';
    ctx.fill();
  } else if (trap.type === 'spring_trap') {
    ctx.fillStyle = '#5c3415';
    ctx.fillRect(-14, -3, 28, 6);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12, Math.PI, 0);
    ctx.stroke();
  } else {
    // Pit trap with spikes
    ctx.fillStyle = 'rgba(28, 18, 8, 0.78)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    for (const sx of [-9, -3, 3, 9]) {
      ctx.beginPath();
      ctx.moveTo(sx - 2, 4);
      ctx.lineTo(sx, -5);
      ctx.lineTo(sx + 2, 4);
      ctx.fill();
    }
  }
  const pulse = 0.6 + Math.sin(time * 4) * 0.35;
  ctx.fillStyle = `rgba(255, 240, 140, ${pulse.toFixed(2)})`;
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(trap.type === 'net_trap' ? '🕸️' : trap.type === 'spring_trap' ? '🪤' : '🕳️', 0, -10);
  ctx.restore();
}

export function drawSpellEffect(ctx, fx, time) {
  const ratio = Math.max(0, Math.min(1, fx.ttl / Math.max(0.1, fx.maxTtl || 1)));
  ctx.save();
  ctx.translate(Math.round(fx.x), Math.round(fx.y));
  if (fx.kind === 'healing') {
    ctx.fillStyle = `rgba(74, 222, 128, ${(0.28 * ratio).toFixed(2)})`;
    ctx.strokeStyle = `rgba(34, 197, 94, ${(0.85 * ratio).toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, fx.radius * (1 - ratio * 0.2), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (fx.kind === 'defence') {
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.24 * ratio).toFixed(2)})`;
    ctx.strokeStyle = `rgba(250, 204, 21, ${(0.85 * ratio).toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, fx.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (fx.kind === 'love_potion') {
    ctx.fillStyle = `rgba(244, 114, 182, ${(0.28 * ratio).toFixed(2)})`;
    ctx.strokeStyle = `rgba(244, 63, 94, ${(0.85 * ratio).toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, fx.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (fx.kind === 'disease') {
    const pulse = 1 + Math.sin(time * 5) * 0.05;
    ctx.fillStyle = `rgba(132, 204, 22, ${(0.26 * Math.min(1, ratio * 2)).toFixed(2)})`;
    ctx.strokeStyle = `rgba(101, 163, 13, ${(0.75 * Math.min(1, ratio * 2)).toFixed(2)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, fx.radius * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawMammoth(ctx, m, time) {
  const atlas = getSpriteAtlas();
  const x = Math.round(m.x);
  const y = Math.round(m.y);
  const seed = (m.id ? m.id.charCodeAt(m.id.length - 1) : 5) * 2.13;
  const action = m.animAction || 'walk';

  drawGroundShadow(ctx, x - 2, y + 11, 30, 11, 0.32);

  const hdImg = getHdImage('mammoth');
  if (hdImg) {
    let dx = 0;
    let dy = 0;
    let tilt = 0;
    let sx = 1;
    let sy = 1;
    if ((m.attackAnim || 0) > 0) {
      const k = Math.sin((1 - m.attackAnim / 0.45) * Math.PI);
      dx = k * 8 * m.facing;
      dy = -k * 3;
      tilt = k * 0.14 * m.facing;
    } else if (action === 'walk') {
      const p = time * 4.4 + seed;
      dy = -Math.abs(Math.sin(p)) * 2.4;
      tilt = Math.sin(p) * 0.04;
      sx = 1 - Math.cos(p * 2) * 0.025;
      sy = 1 + Math.cos(p * 2) * 0.03;
    } else {
      const breath = Math.sin(time * 2.2 + seed) * 0.02;
      sx = 1 - breath * 0.5;
      sy = 1 + breath;
    }
    if ((m.hitFlash || 0) > 0) dx -= 3.5 * m.facing;

    drawHdSprite(ctx, hdImg, x + dx, y + 12 + dy, 88, 75, {
      flipX: m.facing < 0,
      anchorY: 0.88,
      rotation: tilt,
      scaleX: sx,
      scaleY: sy,
    });
    if ((m.hitFlash || 0) > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 220, 160, ${Math.min(0.45, m.hitFlash * 2)})`;
      ctx.beginPath();
      ctx.ellipse(x + dx, y - 16 + dy, 30, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    const frame = action === 'walk' ? Math.floor(time * 5 + x * 0.05) % 4 : 0;
    blit(ctx, atlas.mammoth[frame % atlas.mammoth.length], x, y + 12, 1.45, m.facing < 0, 0.88);
  }
  drawHpBar(ctx, x, y - 54, 44, m.hp, m.maxHp, '#f97316');
}

export function drawProjectile(ctx, p, time = 0) {
  const angle = Math.atan2(p.ty - p.y, p.tx - p.x);
  ctx.save();
  ctx.translate(Math.round(p.x), Math.round(p.y));

  if (p.kind === 'stone_throw') {
    // Spinning thrown boulder with motion streak!
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(-4, 0);
    ctx.stroke();
    ctx.rotate(time * 14);
    ctx.fillStyle = J2ME_PALETTE.outline;
    ctx.beginPath();
    ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(-0.5, -0.5, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(-1.8, -1.8, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (p.kind === 'tomahawk') {
    // Whirling throwing tomahawk!
    ctx.rotate(time * 18);
    ctx.fillStyle = J2ME_PALETTE.outline;
    ctx.fillRect(-3, -10, 6, 20);
    ctx.fillStyle = J2ME_PALETTE.woodLight;
    ctx.fillRect(-1.5, -9, 3, 18);
    // Curved flint axe head
    ctx.fillStyle = J2ME_PALETTE.outline;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(11, -12);
    ctx.quadraticCurveTo(13, -4, 9, 1);
    ctx.lineTo(0, -2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(1, -8.5);
    ctx.lineTo(9.5, -10);
    ctx.quadraticCurveTo(11, -4.5, 8, -0.5);
    ctx.lineTo(1, -3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(7.5, -9, 2, 7);
    ctx.restore();
    return;
  }

  ctx.rotate(angle);
  ctx.fillStyle = J2ME_PALETTE.outline;
  ctx.fillRect(-14, -2, 28, 5);
  ctx.fillStyle = p.fromEnemy ? '#991b1b' : J2ME_PALETTE.woodLight;
  ctx.fillRect(-13, -1, 22, 3);
  ctx.fillStyle = J2ME_PALETTE.woodHi;
  ctx.fillRect(-12, -1, 18, 1);
  // Feather fletching
  ctx.fillStyle = p.fromEnemy ? '#facc15' : '#ef4444';
  ctx.fillRect(-12, -3, 4, 2);
  ctx.fillRect(-12, 2, 4, 2);
  // Gleaming flint tip
  ctx.fillStyle = J2ME_PALETTE.stoneHi;
  ctx.fillRect(8, -2, 6, 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(11, -1, 3, 2);
  ctx.restore();
}

// Finer 2-tier 32px dithered Fog of War (light 25% -> 50% checkerboard -> deep dark canopy)
export function drawFogOfWar(ctx, world, camera) {
  const fog = world?.fog;
  if (!fog || !Array.isArray(fog.explored)) return;
  const atlas = getSpriteAtlas();
  const { cellSize, cols, rows, explored } = fog;

  const minC = Math.max(0, Math.floor(camera.x / cellSize) - 1);
  const maxC = Math.min(cols - 1, Math.ceil((camera.x + camera.viewWidth / camera.zoom) / cellSize) + 1);
  const minR = Math.max(0, Math.floor(camera.y / cellSize) - 1);
  const maxR = Math.min(rows - 1, Math.ceil((camera.y + camera.viewHeight / camera.zoom) / cellSize) + 1);

  const isExp = (c, r) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
    return explored[r * cols + c] === 1;
  };

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (isExp(c, r)) continue;
      const x = c * cellSize;
      const y = r * cellSize;
      const cardinalNeighbor =
        isExp(c - 1, r) || isExp(c + 1, r) || isExp(c, r - 1) || isExp(c, r + 1);
      const diagNeighbor =
        !cardinalNeighbor &&
        (isExp(c - 1, r - 1) || isExp(c + 1, r - 1) || isExp(c - 1, r + 1) || isExp(c + 1, r + 1));

      if (cardinalNeighbor && atlas.fogDitherLight.canvas) {
        for (let dy = 0; dy < cellSize; dy += 16) {
          for (let dx = 0; dx < cellSize; dx += 16) {
            ctx.drawImage(atlas.fogDitherLight.canvas, x + dx, y + dy, 16, 16);
          }
        }
      } else if (diagNeighbor && atlas.fogDitherTile.canvas) {
        for (let dy = 0; dy < cellSize; dy += 16) {
          for (let dx = 0; dx < cellSize; dx += 16) {
            ctx.drawImage(atlas.fogDitherTile.canvas, x + dx, y + dy, 16, 16);
          }
        }
      } else {
        ctx.fillStyle = '#090907';
        ctx.fillRect(x - 0.5, y - 0.5, cellSize + 1, cellSize + 1);
      }
    }
  }
  ctx.restore();
}

export function drawStarburst(ctx, x, y, progress) {
  const atlas = getSpriteAtlas();
  const scale = 1.2 + Math.sin(progress * Math.PI) * 0.65;
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - progress);
  blit(ctx, atlas.fx.starburst, x, y, scale, false, 0.5);
  ctx.restore();
}

export function drawHandCursor(ctx, x, y, actionKind = 'default') {
  const atlas = getSpriteAtlas();
  blit(ctx, atlas.fx.cursorHand, x + 8, y + 10, 1.35, false, 0.2);
  if (!actionKind || actionKind === 'default') return;

  // Classic J2ME action badge right beside the cursor (axe/pick/hammer/sword/spear)
  const badges = {
    chop: { glyph: '🪓', bg: '#16a34a' },
    mine: { glyph: '⛏️', bg: '#64748b' },
    build: { glyph: '🔨', bg: '#d97706' },
    work: { glyph: '⚙️', bg: '#ca8a04' },
    attack: { glyph: '⚔️', bg: '#dc2626' },
    fish: { glyph: '🐟', bg: '#0284c7' },
    forage: { glyph: '🫐', bg: '#15803d' },
  };
  const b = badges[actionKind];
  if (!b) return;
  ctx.save();
  ctx.fillStyle = '#140c04';
  ctx.beginPath();
  ctx.arc(x + 21, y - 2, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = b.bg;
  ctx.beginPath();
  ctx.arc(x + 21, y - 2, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(b.glyph, x + 21, y - 1.5);
  ctx.restore();
}
