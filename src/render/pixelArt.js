// High-detail 16-bit / HD J2ME Prehistoric Tribes pixel-art sprite bakery
// Multi-tone shaded sprites (4-5 tones per material + crisp dark-brown 1px outlines)
// Blitted with imageSmoothingEnabled = false for razor-sharp retro beauty.

export const J2ME_PALETTE = {
  outline: '#1e1107',
  grassBase: '#52b814',
  grassHi: '#74d92b',
  grassLight: '#62c91c',
  grassMid: '#439c0e',
  grassDark: '#2f7808',
  grassDeep: '#1d5205',
  dirtHi: '#e6b244',
  dirtLight: '#d99e28',
  dirtBase: '#c68816',
  dirtMid: '#ad720e',
  dirtDark: '#87550a',
  stoneHi: '#dce2ea',
  stoneLight: '#b9c1cc',
  stoneMid: '#8a929e',
  stoneDark: '#5d6470',
  stoneDeep: '#3d424c',
  woodHi: '#b57b42',
  woodLight: '#965f2b',
  woodMid: '#704319',
  woodDark: '#4d2b0d',
  woodDeep: '#331b07',
  hideHi: '#f7e582',
  hideLight: '#e6cc55',
  hideMid: '#caa934',
  hideDark: '#997a1b',
  leafHi: '#5cd426',
  leafBright: '#3bb516',
  leafMid: '#1f870d',
  leafDark: '#105c07',
  leafDeep: '#093b04',
  skinHi: '#f7c193',
  skinLight: '#eba772',
  skinMid: '#d48a53',
  skinDark: '#a66133',
  hairHi: '#5e371a',
  hair: '#3e220e',
  hairDark: '#241206',
  tunicHi: '#fff15c',
  tunicBright: '#f2d929',
  tunicMid: '#d4b115',
  tunicDark: '#9e7d08',
  boneHi: '#ffffff',
  boneLight: '#f8f3de',
  boneMid: '#d9d0b2',
  boneDark: '#a89e80',
  enemySkinHi: '#b5734b',
  enemySkin: '#8f5230',
  enemySkinDark: '#66361c',
  enemyRedHi: '#ef4444',
  enemyRed: '#b91c1c',
  enemyDark: '#591111',
  waterHi: '#8ce0ff',
  waterLight: '#4cbcf5',
  waterBase: '#1b8ce0',
  waterMid: '#1572bf',
  waterDark: '#0f5291',
  fireWhite: '#fffce0',
  fireYellow: '#ffea38',
  fireOrange: '#ff7b14',
  fireRed: '#dc2626',
  babyBowHi: '#ffc2e2',
  babyBow: '#ff63b1',
  babyBowDark: '#c72c7c',
};

function makeOffscreen(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function applyPixelOutline(canvas, outlineColor = J2ME_PALETTE.outline) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const img = ctx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(img.data);

  const r = parseInt(outlineColor.slice(1, 3), 16);
  const g = parseInt(outlineColor.slice(3, 5), 16);
  const b = parseInt(outlineColor.slice(5, 7), 16);

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (src[idx + 3] > 20) continue;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (src[(ny * w + nx) * 4 + 3] > 20) {
          img.data[idx] = r;
          img.data[idx + 1] = g;
          img.data[idx + 2] = b;
          img.data[idx + 3] = 255;
          break;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function bakePixelSprite(w, h, drawFn, { outline = J2ME_PALETTE.outline } = {}) {
  const canvas = makeOffscreen(w, h);
  if (!canvas) return { w, h, canvas: null };
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const px = (x, y, color, rw = 1, rh = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.floor(rw), Math.floor(rh));
  };

  const disc = (cx, cy, rx, ry, color) => {
    ctx.fillStyle = color;
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) / Math.max(0.5, rx);
        const ny = (y + 0.5 - cy) / Math.max(0.5, ry);
        if (nx * nx + ny * ny <= 1) ctx.fillRect(x, y, 1, 1);
      }
    }
  };

  const ditherDisc = (cx, cy, rx, ry, colorA, colorB) => {
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) / Math.max(0.5, rx);
        const ny = (y + 0.5 - cy) / Math.max(0.5, ry);
        const d2 = nx * nx + ny * ny;
        if (d2 <= 1) {
          ctx.fillStyle = d2 > 0.72 && (x + y) % 2 === 0 ? colorB : colorA;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  };

  const line = (x0, y0, x1, y1, color, thickness = 1) => {
    ctx.fillStyle = color;
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      ctx.fillRect(x, y, thickness, thickness);
    }
  };

  const curve = (x0, y0, cx, cy, x1, y1, color, thickness = 1) => {
    ctx.fillStyle = color;
    const steps = Math.max(Math.hypot(x1 - x0, y1 - y0) * 1.5, 12);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const x = Math.round(omt * omt * x0 + 2 * omt * t * cx + t * t * x1);
      const y = Math.round(omt * omt * y0 + 2 * omt * t * cy + t * t * y1);
      ctx.fillRect(x, y, thickness, thickness);
    }
  };

  const stone = (cx, cy, r = 4.2, mossy = false) => {
    disc(cx, cy + 0.5, r + 0.7, r * 0.78 + 0.6, J2ME_PALETTE.outline);
    disc(cx, cy + 0.3, r, r * 0.72, J2ME_PALETTE.stoneDeep);
    disc(cx - 0.3, cy - 0.2, r * 0.9, r * 0.64, J2ME_PALETTE.stoneDark);
    disc(cx - 0.6, cy - 0.8, r * 0.72, r * 0.5, J2ME_PALETTE.stoneMid);
    disc(cx - r * 0.25, cy - r * 0.28, r * 0.42, r * 0.28, J2ME_PALETTE.stoneLight);
    px(cx - r * 0.35, cy - r * 0.35, J2ME_PALETTE.stoneHi, Math.max(1, Math.floor(r * 0.35)), 1);
    if (mossy) {
      px(cx - r * 0.3, cy - r * 0.55, J2ME_PALETTE.leafMid, Math.max(2, Math.floor(r * 0.6)), 1);
      px(cx - r * 0.2, cy - r * 0.65, J2ME_PALETTE.leafBright, Math.max(1, Math.floor(r * 0.4)), 1);
    }
  };

  const firepit = (cx, cy) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      stone(cx + Math.cos(a) * 5, cy + Math.sin(a) * 3.2, 2.2);
    }
    disc(cx, cy, 4, 2.4, '#3b1506');
    disc(cx, cy - 1, 3, 2, J2ME_PALETTE.fireRed);
    px(cx - 2, cy - 5, J2ME_PALETTE.fireOrange, 5, 5);
    px(cx - 1, cy - 7, J2ME_PALETTE.fireOrange, 3, 3);
    px(cx - 1, cy - 5, J2ME_PALETTE.fireYellow, 3, 4);
    px(cx, cy - 4, J2ME_PALETTE.fireWhite, 1, 2);
  };

  const pennant = (x, y) => {
    px(x, y, J2ME_PALETTE.outline, 4, 18);
    px(x + 1, y + 1, J2ME_PALETTE.woodDark, 2, 16);
    px(x + 1, y + 1, J2ME_PALETTE.woodHi, 1, 15);
    px(x - 4, y + 2, J2ME_PALETTE.outline, 12, 4);
    px(x - 3, y + 3, J2ME_PALETTE.woodLight, 10, 2);
    // Detailed tattered golden tribal banner
    px(x - 2, y + 5, J2ME_PALETTE.hideDark, 8, 7);
    px(x - 2, y + 5, J2ME_PALETTE.hideLight, 7, 5);
    px(x - 1, y + 6, J2ME_PALETTE.hideHi, 4, 2);
    px(x, y + 8, J2ME_PALETTE.enemyRed, 4, 2); // tribal stripe emblem
    px(x - 1, y + 11, J2ME_PALETTE.hideMid, 2, 2);
    px(x + 3, y + 11, J2ME_PALETTE.hideMid, 2, 2);
  };

  const tusk = (x0, y0, cx, cy, x1, y1, thickness = 3) => {
    curve(x0, y0, cx, cy, x1, y1, J2ME_PALETTE.outline, thickness + 2);
    curve(x0 + 1, y0 + 1, cx + 1, cy + 1, x1 + 1, y1 + 1, J2ME_PALETTE.boneMid, thickness);
    curve(x0 + 1, y0, cx + 1, cy, x1 + 1, y1, J2ME_PALETTE.boneHi, Math.max(1, thickness - 1));
  };

  drawFn({ ctx, px, disc, ditherDisc, line, curve, stone, firepit, pennant, tusk, P: J2ME_PALETTE, w, h });
  if (outline) applyPixelOutline(canvas, outline);
  return { w, h, canvas };
}

function drawDetailedStoneCompound(helpers, cx, cy, rx, ry, count = 20, gapBottom = true) {
  const { disc, ditherDisc, stone, px, P } = helpers;
  // Ground grass rim under stones
  disc(cx, cy + 2, rx + 3, ry + 3, P.grassDark);
  // Rich textured ochre dirt yard with flagstones
  ditherDisc(cx, cy + 1, rx - 1, ry - 1, P.dirtBase, P.dirtMid);
  ditherDisc(cx - 3, cy - 1, rx * 0.68, ry * 0.62, P.dirtLight, P.dirtBase);
  disc(cx - 5, cy - 2, rx * 0.35, ry * 0.3, P.dirtHi);
  // Subtle yard dust/pebble details
  for (let i = 0; i < 10; i++) {
    const a = i * 1.9;
    const dx = Math.cos(a) * (rx * 0.55);
    const dy = Math.sin(a) * (ry * 0.48);
    px(cx + dx, cy + dy, i % 2 === 0 ? P.dirtDark : P.dirtHi, 2, 1);
  }
  // Ring of individually shaded boulders (back-to-front sorted by Y)
  const stones = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    if (gapBottom && a > 1.15 && a < 2.02) continue;
    stones.push({
      x: cx + Math.cos(a) * rx,
      y: cy + Math.sin(a) * ry,
      r: 3.8 + (i % 3) * 0.65,
      mossy: i % 4 === 0,
    });
  }
  stones.sort((a, b) => a.y - b.y);
  for (const s of stones) {
    stone(s.x, s.y, s.r, s.mossy);
  }
}

// High-detail 26x32 expressive caveman/warrior sprites with 4-frame animation!
function bakeCavemanSprite({ gender = 'M', role = 'worker', frame = 0, gather = false, isEnemy = false, isBrute = false }) {
  const w = isBrute ? 32 : 26;
  const h = isBrute ? 36 : 30;
  return bakePixelSprite(w, h, ({ px, disc, line, P }) => {
    const cx = Math.floor(w / 2);
    const by = h - 4;
    const stride = [0, 2, 0, -2][frame % 4];
    const bob = frame % 2 === 1 ? 1 : 0;

    const skinHi = isEnemy ? P.enemySkinHi : P.skinHi;
    const skinMid = isEnemy ? P.enemySkin : P.skinMid;
    const skinDark = isEnemy ? P.enemySkinDark : P.skinDark;
    const tunicHi = isEnemy ? P.enemyRedHi : P.tunicHi;
    const tunicMid = isEnemy ? P.enemyRed : P.tunicBright;
    const tunicDark = isEnemy ? P.enemyDark : P.tunicMid;

    if (gather) {
      // Detailed kneeling cavewoman/villager with woven gathering basket!
      px(cx - 5, by - 4, skinDark, 8, 4);
      px(cx - 4, by - 4, skinMid, 6, 3);
      // Yellow spotted fur dress
      px(cx - 6, by - 12, tunicDark, 10, 9);
      px(cx - 5, by - 12, tunicMid, 8, 7);
      px(cx - 4, by - 11, tunicHi, 4, 3);
      px(cx - 3, by - 8, P.woodDark, 2, 1);
      px(cx, by - 10, P.woodDark, 1, 2);
      // Reaching arm
      px(cx + 2, by - 9, skinHi, 4, 3);
      // Expressive head
      disc(cx - 1, by - 17, 4.5, 4.2, skinMid);
      disc(cx - 1, by - 18, 3.6, 3.2, skinHi);
      px(cx, by - 17, '#ffffff', 2, 2);
      px(cx + 1, by - 17, P.outline, 1, 2);
      // Flowing dark hair + pink flower
      px(cx - 6, by - 22, P.hair, 9, 4);
      px(cx - 7, by - 20, P.hairDark, 3, 9);
      px(cx - 5, by - 21, P.hairHi, 4, 2);
      px(cx - 6, by - 21, P.babyBow, 3, 2);
      px(cx - 5, by - 21, P.babyBowHi, 1, 1);
      // Woven wooden berry basket filled with red/orange berries
      px(cx + 4, by - 7, P.woodDark, 7, 7);
      px(cx + 5, by - 6, P.woodMid, 5, 5);
      px(cx + 5, by - 5, P.woodLight, 5, 1);
      px(cx + 5, by - 3, P.woodLight, 5, 1);
      px(cx + 5, by - 8, '#ef2323', 2, 2);
      px(cx + 8, by - 8, '#ff9e14', 2, 2);
      return;
    }

    // Legs & feet with stride animation
    const leftLegY = by - 5 + Math.max(0, -stride);
    const rightLegY = by - 5 + Math.max(0, stride);
    px(cx - 4, leftLegY - 1, skinDark, 3, 6);
    px(cx - 4, leftLegY - 1, skinMid, 2, 5);
    px(cx - 5, leftLegY + 4, skinDark, 4, 2);

    px(cx + 1, rightLegY - 1, skinDark, 3, 6);
    px(cx + 1, rightLegY - 1, skinMid, 2, 5);
    px(cx + 1, rightLegY + 4, skinDark, 4, 2);

    // Muscular Torso & Detailed Leopard-Spotted Fur Tunic
    const bw = isBrute ? 13 : 10;
    const bh = isBrute ? 12 : 10;
    const topY = by - 5 - bh - bob;
    const bx = cx - Math.floor(bw / 2);

    // Under-shadow & fur tunic body
    px(bx, topY, tunicDark, bw, bh);
    px(bx + 1, topY, tunicMid, bw - 2, bh - 2);
    px(bx + 1, topY + 1, tunicHi, Math.floor(bw * 0.45), bh - 5);
    // Jagged Stone-Age fur hem!
    for (let x = bx; x < bx + bw; x += 2) {
      px(x, topY + bh, tunicDark, 1, 1);
    }
    // One-shoulder strap exposing tanned shoulder
    px(bx + bw - 4, topY, skinHi, 4, 3);
    px(bx + bw - 3, topY + 2, skinMid, 3, 1);
    // Leopard spots & leather belt
    px(bx + 2, topY + 3, P.woodDark, 2, 1);
    px(bx + bw - 4, topY + 5, P.woodDark, 2, 2);
    px(bx + 3, topY + 7, P.woodDark, 1, 1);
    px(bx, topY + bh - 4, P.woodDark, bw, 2);
    px(cx - 1, topY + bh - 4, P.boneLight, 2, 2); // bone belt buckle

    // Swinging muscular arms
    const armSwing = stride > 0 ? 1 : stride < 0 ? -1 : 0;
    px(bx - 3, topY + 1 + armSwing, skinDark, 3, 6);
    px(bx - 2, topY + 1 + armSwing, skinHi, 2, 4);
    px(bx + bw, topY + 1 - armSwing, skinDark, 3, 6);
    px(bx + bw, topY + 1 - armSwing, skinHi, 2, 4);

    // Expressive Head with white eyes, pupils, nose & hair/beard!
    const headR = isBrute ? 5.6 : 4.8;
    const headY = topY - Math.round(headR) - 1;
    disc(cx, headY, headR, headR * 0.92, skinDark);
    disc(cx, headY - 0.5, headR - 0.8, headR * 0.82, skinMid);
    disc(cx - 0.5, headY - 1.2, headR - 1.8, headR * 0.6, skinHi);

    // Expressive eyes (white sclera + dark pupils)
    px(cx - 3, headY - 2, '#ffffff', 2, 2);
    px(cx + 1, headY - 2, '#ffffff', 2, 2);
    px(cx - 2, headY - 2, P.outline, 1, 2);
    px(cx + 2, headY - 2, P.outline, 1, 2);
    // Cute nose highlight
    px(cx, headY, skinHi, 1, 1);

    if (isEnemy) {
      // Painted cannibal war mask + bone nose ring + red mohawk/feathers!
      px(cx - 4, headY - 2, P.boneHi, 9, 1);
      px(cx - 3, headY + 1, P.enemyRedHi, 7, 2);
      px(cx - 4, headY - 6, P.hairDark, 9, 3);
      px(cx - 3, headY - 9, P.enemyRedHi, 2, 4);
      px(cx, headY - 10, '#facc15', 2, 5);
      px(cx + 2, headY - 8, P.enemyRed, 2, 3);
    } else if (gender === 'M') {
      // Iconic shaggy caveman hair + thick shaded beard (pg_1 & pg_3!)
      disc(cx, headY - 4, headR + 0.5, 2.8, P.hair);
      px(cx - 3, headY - 6, P.hairHi, 5, 2);
      // Shaggy sideburns & full rounded beard
      px(cx - 5, headY - 4, P.hair, 2, 7);
      px(cx + 4, headY - 4, P.hair, 2, 7);
      disc(cx, headY + 3, 4.6, 3, P.hair);
      disc(cx, headY + 3.5, 3.6, 2.1, P.hairDark);
      px(cx - 2, headY + 2, P.hairHi, 2, 1);
      px(cx, headY + 1, '#f4c8a8', 2, 1); // smile under mustache
      // Fierce eyebrows if warrior
      if (role !== 'worker') {
        px(cx - 3, headY - 3, P.hairDark, 3, 1);
        px(cx + 1, headY - 3, P.hairDark, 3, 1);
      }
    } else {
      // Cavewoman flowing shaded brown hair + pink tropical flower!
      disc(cx, headY - 4, headR + 0.4, 2.7, P.hair);
      px(cx - 3, headY - 6, P.hairHi, 5, 2);
      px(cx - 5, headY - 3, P.hair, 2, 9);
      px(cx + 4, headY - 3, P.hair, 2, 8);
      px(cx - 5, headY + 3, P.hairDark, 2, 4);
      px(cx + 4, headY + 3, P.hairDark, 2, 3);
      // Rosy cheeks & smile
      px(cx - 3, headY, '#f08a8a', 1, 1);
      px(cx + 3, headY, '#f08a8a', 1, 1);
      px(cx - 1, headY + 2, '#b94848', 2, 1);
      // Hibiscus blossom on hair
      px(cx - 6, headY - 5, P.babyBow, 3, 3);
      px(cx - 5, headY - 4, '#fff042', 1, 1);
    }

    // Detailed Weapons!
    if (role === 'club' || isBrute) {
      const len = isBrute ? 13 : 10;
      const hx = bx + bw + 1;
      const hy = topY + 4 - armSwing;
      line(hx, hy, hx + 4, hy - len, P.woodDark, 3);
      line(hx, hy, hx + 4, hy - len, P.woodLight, 2);
      disc(hx + 5, hy - len, isBrute ? 4.2 : 3.2, isBrute ? 3.8 : 2.8, isBrute ? P.stoneMid : P.woodMid);
      disc(hx + 4, hy - len - 1, 2, 1.8, isBrute ? P.stoneHi : P.woodHi);
      // Bone spikes on club head!
      px(hx + 7, hy - len - 1, P.boneHi, 2, 1);
      px(hx + 2, hy - len - 2, P.boneLight, 2, 1);
    } else if (role === 'spear') {
      // Raised throwing spear with flint blade & feather tassel (pg_3 bottom-left!)
      const sx = bx - 3;
      const sy = topY - 4 - armSwing;
      line(sx, sy + 2, sx + 16, sy - 6, P.woodDark, 2);
      line(sx, sy + 1, sx + 15, sy - 6, P.woodHi, 1);
      // Feather tassel
      px(sx + 10, sy - 3, P.enemyRedHi, 2, 3);
      // Gleaming chiseled flint spearhead
      px(sx + 14, sy - 8, P.stoneMid, 5, 3);
      px(sx + 15, sy - 7, P.stoneHi, 4, 2);
      px(sx + 18, sy - 7, P.boneHi, 2, 1);
    }
  });
}

function bakeHudIcons() {
  const icons = {
    pop: bakePixelSprite(18, 18, ({ px, disc, P }) => {
      disc(9, 6, 3.8, 3.5, P.skinHi);
      px(5, 2, P.hair, 8, 3);
      px(5, 7, P.hair, 8, 3);
      px(7, 5, P.outline, 1, 1);
      px(10, 5, P.outline, 1, 1);
      px(5, 10, P.tunicBright, 8, 5);
      px(6, 10, P.tunicHi, 4, 3);
      px(6, 15, P.skinMid, 2, 2);
      px(10, 15, P.skinMid, 2, 2);
    }),
    food: bakePixelSprite(18, 18, ({ px, disc, P }) => {
      // Glistening roasted drumstick (pg_1..3 top bar!)
      disc(7, 10, 4.8, 4.2, '#8f1d14');
      disc(6.5, 9.5, 4, 3.4, '#c7341a');
      disc(5.5, 8.2, 2.2, 1.8, '#f06735');
      px(4, 7, '#ffaa75', 2, 1);
      px(10, 5, P.boneMid, 3, 3);
      px(11, 4, P.boneHi, 3, 2);
      px(12, 3, P.boneLight, 2, 3);
    }),
    wood: bakePixelSprite(18, 16, ({ px, P }) => {
      // Detailed stacked cut firewood logs
      px(2, 8, P.woodDark, 12, 5);
      px(3, 8, P.woodMid, 10, 4);
      px(3, 9, P.woodHi, 9, 1);
      px(12, 9, '#e6bd82', 3, 3);
      px(4, 4, P.woodDark, 11, 5);
      px(5, 4, P.woodMid, 9, 4);
      px(5, 5, P.woodHi, 8, 1);
      px(13, 5, '#e6bd82', 3, 3);
    }),
    stone: bakePixelSprite(18, 16, ({ stone }) => {
      stone(7, 9, 5.2);
      stone(13, 10, 3.5);
      stone(10, 6, 3.2);
    }),
    weapons: bakePixelSprite(18, 18, ({ line, px, P }) => {
      // Crossed gleaming white bones
      line(4, 4, 13, 13, P.boneMid, 3);
      line(13, 4, 4, 13, P.boneMid, 3);
      line(4, 4, 13, 13, P.boneHi, 1);
      line(13, 4, 4, 13, P.boneHi, 1);
      for (const [bx, by] of [[3, 3], [13, 3], [3, 13], [13, 13]]) {
        px(bx, by, P.boneHi, 2, 2);
      }
    }),
    smiley_happy: bakePixelSprite(22, 22, ({ disc, px, P }) => {
      disc(11, 11, 9, 9, '#eab308');
      disc(11, 10, 8, 7.5, '#ffe81a');
      disc(9, 7.5, 4.5, 3, '#fff994');
      px(7, 7, P.outline, 2, 3);
      px(13, 7, P.outline, 2, 3);
      px(6, 13, P.outline, 1, 2);
      px(7, 14, P.outline, 8, 2);
      px(15, 13, P.outline, 1, 2);
    }),
    smiley_ok: bakePixelSprite(22, 22, ({ disc, px, P }) => {
      disc(11, 11, 9, 9, '#d97706');
      disc(11, 10, 8, 7.5, '#facc15');
      px(7, 7, P.outline, 2, 3);
      px(13, 7, P.outline, 2, 3);
      px(7, 14, P.outline, 8, 2);
    }),
    smiley_sad: bakePixelSprite(22, 22, ({ disc, px, P }) => {
      disc(11, 11, 9, 9, '#c2410c');
      disc(11, 10, 8, 7.5, '#fb923c');
      px(7, 7, P.outline, 2, 3);
      px(13, 7, P.outline, 2, 3);
      px(6, 15, P.outline, 2, 2);
      px(8, 13, P.outline, 6, 2);
      px(14, 15, P.outline, 2, 2);
    }),
    soft_green: bakePixelSprite(18, 16, ({ px }) => {
      for (const x of [2, 7, 12]) {
        px(x, 2, '#15803d', 4, 12);
        px(x, 2, '#22c55e', 3, 11);
        px(x + 1, 3, '#86efac', 1, 9);
      }
    }),
    soft_red: bakePixelSprite(18, 16, ({ px }) => {
      for (const y of [2, 6, 10]) {
        px(2, y, '#991b1b', 14, 4);
        px(2, y, '#ef4444', 13, 3);
        px(3, y + 1, '#fca5a5', 11, 1);
      }
    }),
    map: bakePixelSprite(18, 16, ({ px, P }) => {
      px(2, 2, P.hideDark, 14, 12);
      px(3, 3, P.hideHi, 12, 10);
      px(7, 2, P.hideDark, 1, 12);
      px(11, 2, P.hideDark, 1, 12);
      px(4, 5, P.grassBase, 3, 5);
      px(8, 6, P.dirtBase, 3, 4);
      px(12, 4, P.grassDark, 2, 7);
    }),
  };

  const urls = {};
  for (const [k, sp] of Object.entries(icons)) {
    urls[k] = sp.canvas ? sp.canvas.toDataURL() : '';
  }
  return { icons, urls };
}

let cachedAtlas = null;

export function getSpriteAtlas() {
  if (cachedAtlas) return cachedAtlas;

  // Seamless 64x64 rich multi-tone meadow grass tile (dithered blades & clover patches!)
  const grassTile = bakePixelSprite(
    64,
    64,
    ({ px, P }) => {
      px(0, 0, P.grassBase, 64, 64);
      // Soft dappled sunlight patches
      for (let i = 0; i < 24; i++) {
        const x = (i * 19 + 5) % 58;
        const y = (i * 23 + 7) % 58;
        px(x, y, i % 3 === 0 ? P.grassLight : P.grassMid, 6, 3);
        px(x + 1, y - 1, i % 3 === 0 ? P.grassHi : P.grassMid, 3, 1);
      }
      // Crisp tiny pixel grass blades & clover tufts
      for (let i = 0; i < 32; i++) {
        const x = (i * 17 + 3) % 60;
        const y = (i * 11 + 4) % 60;
        px(x, y, P.grassDark, 1, 3);
        px(x + 2, y + 1, P.grassDark, 1, 2);
        px(x + 1, y, P.grassHi, 1, 2);
      }
    },
    { outline: null }
  );

  // Seamless 64x64 rich prehistoric ochre dirt tile with pebble speckles!
  const dirtTile = bakePixelSprite(
    64,
    64,
    ({ px, P }) => {
      px(0, 0, P.dirtBase, 64, 64);
      for (let i = 0; i < 36; i++) {
        const x = (i * 13 + 3) % 60;
        const y = (i * 19 + 5) % 60;
        px(x, y, i % 3 === 0 ? P.dirtLight : i % 3 === 1 ? P.dirtMid : P.dirtHi, 4, 2);
      }
      for (let i = 0; i < 18; i++) {
        const x = (i * 29 + 7) % 60;
        const y = (i * 17 + 9) % 60;
        px(x, y, P.dirtDark, 2, 1);
      }
    },
    { outline: null }
  );

  // 2-tier Fog-of-War dither tiles for smooth retro transition
  const fogDitherLight = bakePixelSprite(
    8,
    8,
    ({ px }) => {
      for (let y = 0; y < 8; y += 2) {
        for (let x = 0; x < 8; x += 2) {
          px(x + ((y / 2) % 2), y, '#000000', 1, 1);
        }
      }
    },
    { outline: null }
  );

  const fogDitherTile = bakePixelSprite(
    8,
    8,
    ({ px }) => {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if ((x + y) % 2 === 0) px(x, y, '#000000', 1, 1);
        }
      }
    },
    { outline: null }
  );

  // === HIGH-DETAIL TROPICAL FLORA & RESOURCE NODES ===

  // Lush Tropical Palm Tree (44x56 — serrated fronds, ringed bark, coconuts, fern base!)
  const palmTreeA = bakePixelSprite(44, 56, ({ px, disc, curve, P }) => {
    // Lush base fern cluster
    disc(22, 49, 10, 4.5, P.leafDeep);
    disc(18, 48, 6, 3, P.leafDark);
    disc(26, 48, 6, 3, P.leafMid);
    px(16, 47, P.leafBright, 3, 2);
    px(25, 47, P.leafBright, 3, 2);
    // Curved ringed palm trunk with bark grain
    for (let i = 0; i < 29; i++) {
      const tx = 20 + Math.round(Math.sin(i * 0.1) * 3);
      const ty = 48 - i;
      const w = i < 6 ? 6 : i < 18 ? 5 : 4;
      px(tx, ty, i % 4 === 0 ? P.woodDeep : P.woodDark, w, 1);
      px(tx, ty, i % 4 === 0 ? P.woodMid : P.woodLight, Math.max(2, w - 2), 1);
      px(tx, ty, P.woodHi, 1, 1);
    }
    const cx = 23;
    const cy = 18;
    // 7 Layered cascading serrated tropical fronds
    const fronds = [
      [cx - 17, cy + 5, cx - 10, cy - 3],
      [cx - 15, cy - 7, cx - 8, cy - 10],
      [cx - 6, cy - 14, cx - 3, cy - 10],
      [cx + 6, cy - 14, cx + 4, cy - 10],
      [cx + 16, cy - 6, cx + 10, cy - 10],
      [cx + 18, cy + 5, cx + 11, cy - 2],
      [cx + 1, cy + 9, cx + 1, cy + 3],
    ];
    for (const [ex, ey, mx, my] of fronds) {
      curve(cx, cy, mx, my, ex, ey, P.leafDeep, 5);
      curve(cx, cy - 1, mx, my - 1, ex, ey - 1, P.leafDark, 4);
      curve(cx, cy - 1, mx, my - 1, Math.round(cx + (ex - cx) * 0.85), Math.round(cy + (ey - cy) * 0.85) - 1, P.leafMid, 3);
      curve(cx, cy - 2, mx, my - 2, Math.round(cx + (ex - cx) * 0.65), Math.round(cy + (ey - cy) * 0.65) - 2, P.leafBright, 2);
      curve(cx, cy - 2, mx, my - 2, Math.round(cx + (ex - cx) * 0.4), Math.round(cy + (ey - cy) * 0.4) - 2, P.leafHi, 1);
    }
    // Clustered coconuts under crown
    disc(cx - 2, cy + 1, 2.2, 2.2, P.woodDark);
    disc(cx + 2, cy + 1, 2.2, 2.2, P.woodDark);
    px(cx - 2, cy, P.woodLight, 1, 1);
    px(cx + 2, cy, P.woodLight, 1, 1);
  });

  // Ancient Jungle Banyan Canopy Tree with Hanging Lianas & Blossoms (50x58)
  const jungleTree = bakePixelSprite(50, 58, ({ px, disc, ditherDisc, P }) => {
    // Buttress roots & shaded base fern
    disc(25, 50, 12, 4.5, P.leafDeep);
    px(20, 32, P.woodDeep, 10, 18);
    px(21, 32, P.woodDark, 8, 17);
    px(22, 32, P.woodMid, 5, 16);
    px(23, 33, P.woodHi, 2, 14);
    // Flared gnarled roots
    px(17, 46, P.woodDark, 4, 4);
    px(29, 46, P.woodDark, 4, 4);
    px(18, 46, P.woodLight, 2, 2);
    // Rich dithered multi-puff canopy!
    disc(25, 24, 18, 14, P.leafDeep);
    ditherDisc(16, 23, 11, 9, P.leafDark, P.leafDeep);
    ditherDisc(34, 24, 11, 9, P.leafDark, P.leafDeep);
    ditherDisc(25, 16, 13, 10, P.leafMid, P.leafDark);
    ditherDisc(17, 18, 8, 7, P.leafMid, P.leafDark);
    ditherDisc(32, 19, 8, 7, P.leafMid, P.leafDark);
    ditherDisc(21, 12, 7, 5, P.leafBright, P.leafMid);
    ditherDisc(30, 15, 6, 4.5, P.leafBright, P.leafMid);
    disc(19, 10, 4, 2.5, P.leafHi);
    disc(28, 13, 3, 2, P.leafHi);
    // Hanging tropical liana vines
    px(12, 31, P.leafDeep, 2, 11);
    px(12, 31, P.leafMid, 1, 9);
    px(36, 32, P.leafDeep, 2, 10);
    px(36, 32, P.leafMid, 1, 8);
    // Tiny canopy blossoms
    px(15, 16, '#ffee38', 2, 2);
    px(31, 18, '#ff63b1', 2, 2);
  });

  // Lush Red & Orange Berry Bushes (30x24 — specular-shined berries!)
  const makeBerryBush = (cDark, cBright, cHi) =>
    bakePixelSprite(30, 24, ({ px, disc, ditherDisc, P }) => {
      disc(15, 15, 12, 7.5, P.leafDeep);
      ditherDisc(10, 13, 7.5, 6, P.leafDark, P.leafDeep);
      ditherDisc(20, 14, 7.5, 5.8, P.leafDark, P.leafDeep);
      ditherDisc(15, 10, 8, 5.5, P.leafMid, P.leafDark);
      disc(12, 8, 5, 3.5, P.leafBright);
      disc(19, 10, 4.5, 3, P.leafBright);
      px(11, 7, P.leafHi, 3, 2);
      for (const [bx, by] of [[7, 12], [11, 8], [16, 10], [21, 12], [13, 15], [18, 16], [9, 16]]) {
        disc(bx, by, 2.2, 2.2, cDark);
        px(bx - 1, by - 1, cBright, 2, 2);
        px(bx - 1, by - 1, cHi, 1, 1);
      }
    });

  const berryRed = makeBerryBush('#991b1b', '#ef2323', '#fca5a5');
  const berryOrange = makeBerryBush('#c2410c', '#ff9e14', '#fef08a');

  // Faceted Granite Stone Outcrop (38x30 — mineral veins & moss!)
  const rockPile = bakePixelSprite(38, 30, ({ stone, px, P }) => {
    stone(13, 18, 9, true);
    stone(26, 19, 8, false);
    stone(19, 12, 8, true);
    stone(8, 22, 4.8, false);
    stone(31, 22, 4.5, false);
    // Cracked mineral gleam accents
    px(17, 10, P.stoneHi, 4, 2);
    px(25, 17, P.stoneHi, 3, 1);
  });

  // Terraced Rocky Cliff Ridge (38x34 — overhanging mossy grass & deep crevices!)
  const cliffBlock = bakePixelSprite(38, 34, ({ px, stone, P }) => {
    stone(10, 24, 8.5, false);
    stone(24, 24, 9, false);
    stone(16, 17, 8.5, false);
    stone(28, 16, 7.5, false);
    stone(9, 14, 7, false);
    // Overhanging lush meadow grass lip on cliff top
    px(3, 5, P.grassDeep, 32, 5);
    px(4, 3, P.grassDark, 30, 4);
    px(5, 2, P.grassBase, 28, 3);
    px(7, 2, P.grassHi, 18, 2);
    for (let x = 5; x < 32; x += 5) {
      px(x, 8, P.grassDark, 3, 3);
      px(x + 1, 8, P.grassMid, 1, 2);
    }
  });

  // Spotted Red-Cap Mushrooms (22x18)
  const mushroomCluster = bakePixelSprite(22, 18, ({ px, disc }) => {
    const mush = (x, y, r) => {
      px(x - 1, y, '#d6ccb0', 3, 5);
      px(x, y, '#fffdf5', 1, 4);
      disc(x, y - 1, r, r * 0.78, '#b91c1c');
      disc(x - 0.5, y - 1.5, r * 0.8, r * 0.6, '#ef2323');
      px(x - 2, y - 2, '#ffffff', 1, 1);
      px(x + 1, y - 2, '#ffffff', 2, 1);
      px(x, y - 4, '#ffffff', 1, 1);
    };
    mush(7, 11, 4);
    mush(15, 12, 3.4);
    mush(11, 14, 2.6);
  });

  // Juicy Mammoth Meat Haunch (26x20)
  const meatDrop = bakePixelSprite(26, 20, ({ px, disc, P }) => {
    px(2, 8, P.boneMid, 22, 4);
    px(3, 8, P.boneHi, 20, 2);
    disc(3, 10, 2.2, 2.8, P.boneLight);
    disc(23, 10, 2.2, 2.8, P.boneLight);
    disc(13, 10, 8, 6.2, '#8f1b14');
    disc(12.5, 9.5, 6.8, 5, '#cf2e1d');
    disc(11.5, 8.2, 4, 2.8, '#f0643c');
    px(9, 7, '#ffbfa0', 3, 2);
  });

  // === GORGEOUS HIGH-DETAIL COMPOUND BUILDINGS ===

  // Chief's Hut (108x92 — Grand stitched hide teepee, bone spikes, twin ivory tusks, campfire, deckchair, banner!)
  const chief_hut = bakePixelSprite(108, 92, h => {
    const { px, disc, line, firepit, pennant, tusk, P } = h;
    drawDetailedStoneCompound(h, 56, 56, 44, 27, 26, true);

    // Shaded fern foliage inside rear wall
    disc(30, 48, 9, 6, P.leafDeep);
    disc(31, 46, 7, 4.5, P.leafMid);
    disc(29, 45, 4, 2.5, P.leafBright);

    // Grand Stitched Yellow-Tan Mammoth-Hide Teepee Tent
    for (let row = 0; row < 38; row++) {
      const halfW = Math.round(3 + row * 0.68);
      const y = 11 + row;
      px(34 - halfW, y, P.hideDark, halfW * 2, 1);
      px(34 - halfW + 1, y, P.hideMid, Math.max(2, halfW * 2 - 4), 1);
      px(34 - halfW + 3, y, P.hideLight, Math.max(1, halfW - 2), 1);
      if (row > 5 && row < 28) {
        px(34 - halfW + 4, y, P.hideHi, Math.max(1, Math.floor(halfW * 0.35)), 1);
      }
    }
    // Crossed wooden roof lodge-poles
    line(29, 4, 36, 14, P.woodDark, 3);
    line(39, 4, 32, 14, P.woodDark, 3);
    line(30, 4, 35, 13, P.woodHi, 1);
    line(38, 4, 33, 13, P.woodHi, 1);

    // Decorative white bone spikes along teepee ridges!
    for (const [bx, by] of [[22, 20], [18, 28], [14, 36], [44, 20], [48, 28]]) {
      px(bx, by, P.boneMid, 5, 3);
      px(bx + 1, by, P.boneHi, 3, 2);
    }
    // Leather lacing & cute carved tribal face on tent
    px(22, 32, P.woodDark, 24, 2);
    for (let x = 24; x <= 44; x += 4) px(x, 31, P.woodDark, 1, 4);
    disc(33, 27, 4, 3, P.outline);

    // Stretched entrance awning canopy + dark cave interior
    px(44, 26, P.hideDark, 24, 9);
    px(45, 26, P.hideLight, 22, 7);
    px(47, 27, P.hideHi, 14, 3);
    px(48, 35, P.woodDeep, 16, 14);
    px(50, 37, '#261005', 12, 12);

    // Two giant gleaming curved ivory mammoth tusks framing the Chief's entrance!
    tusk(45, 48, 42, 34, 46, 21, 3);
    tusk(66, 47, 70, 33, 66, 20, 3);
    // Red leather wrap rings on tusks
    px(43, 39, P.enemyRed, 4, 2);
    px(66, 38, P.enemyRed, 4, 2);

    // Wooden prehistoric deckchair/hammock inside courtyard (pg_1!)
    line(32, 65, 47, 60, P.woodDark, 3);
    line(35, 57, 45, 66, P.woodMid, 2);
    px(35, 58, P.hideMid, 11, 6);
    px(36, 58, P.hideHi, 8, 3);

    // Glowing stone-ringed Chief's Campfire
    firepit(66, 61);

    // Yellow tribal pennant pole at right gate
    pennant(93, 35);
  });

  // Living Hut (66x62 — Cozy stitched hide cone + lush layered palm roof tuft + flowers & signpost!)
  const hut = bakePixelSprite(66, 62, ({ px, disc, ditherDisc, line, P }) => {
    // Cozy dirt clearing & grassy rim
    disc(33, 47, 25, 11, P.grassDark);
    ditherDisc(33, 46, 22, 9.5, P.dirtBase, P.dirtMid);
    // Warm yellow-tan stitched hide yurt
    for (let row = 0; row < 32; row++) {
      const halfW = Math.round(5 + row * 0.6);
      const y = 16 + row;
      px(33 - halfW, y, P.hideDark, halfW * 2, 1);
      px(33 - halfW + 1, y, P.hideMid, halfW * 2 - 4, 1);
      px(33 - halfW + 3, y, P.hideLight, Math.max(2, halfW - 1), 1);
      if (row > 4 && row < 22) {
        px(33 - halfW + 4, y, P.hideHi, Math.max(1, Math.floor(halfW * 0.35)), 1);
      }
    }
    // Cross-stitched leather horizontal seam
    px(17, 34, P.woodDark, 32, 2);
    for (let x = 19; x <= 46; x += 5) px(x, 33, P.woodDark, 1, 4);
    // Warm cozy doorway with firelight glow inside!
    disc(42, 41, 6.5, 8, P.outline);
    disc(42, 42, 5, 6.5, '#3b1808');
    disc(42, 44, 3, 3.5, '#d97706');
    // Crossed wooden apex poles & lush palm-frond roof cap (pg_3 right!)
    line(29, 5, 34, 15, P.woodDark, 3);
    line(37, 5, 32, 15, P.woodDark, 3);
    disc(33, 17, 13, 6.5, P.leafDeep);
    disc(28, 16, 8, 5, P.leafDark);
    disc(38, 16, 8, 5, P.leafDark);
    disc(33, 14, 9, 4.5, P.leafMid);
    disc(31, 13, 5, 3, P.leafBright);
    px(29, 12, P.leafHi, 4, 2);
    // Charming flowerbed border + wooden signpost
    for (const [fx, fy, c] of [[15, 48, '#ffee38'], [20, 51, '#ff63b1'], [49, 49, '#ffffff'], [53, 46, '#ffee38']]) {
      disc(fx, fy, 2.2, 2.2, P.leafDark);
      px(fx - 1, fy - 1, c, 2, 2);
    }
    px(9, 31, P.woodDark, 3, 17);
    px(10, 31, P.woodHi, 1, 16);
    px(6, 28, P.woodDark, 10, 7);
    px(7, 29, P.hideLight, 8, 5);
  });

  // Store / Supply Depot (86x74 — Stone compound, taut hide awning, crane with bone hook, stacked logs/stones/jars!)
  const store = bakePixelSprite(86, 74, h => {
    const { px, line, stone, pennant, P } = h;
    drawDetailedStoneCompound(h, 44, 46, 35, 22, 22, true);
    // Timber support posts
    for (const [tx, ty, th] of [[24, 24, 24], [48, 20, 24], [62, 15, 28], [72, 18, 26]]) {
      px(tx, ty, P.woodDark, 4, th);
      px(tx + 1, ty, P.woodHi, 1, th - 1);
    }
    // Stretched stitched yellow hide tarp canopy
    for (let i = 0; i < 18; i++) {
      const y = 25 - Math.floor(i * 0.25);
      px(23 + i, y, P.hideDark, 23, 3);
      px(24 + i, y, P.hideLight, 21, 2);
      if (i % 4 === 0) px(25 + i, y, P.hideHi, 12, 1);
    }
    // Wooden hoist crane beam + rope + dangling bone hook (pg_1 top-right!)
    line(61, 16, 75, 16, P.woodDark, 3);
    line(61, 16, 74, 16, P.woodHi, 1);
    px(69, 19, P.outline, 2, 11);
    px(67, 29, P.boneHi, 5, 5);
    px(69, 30, P.dirtBase, 2, 2);
    // Neatly stacked timber logs, stone blocks & woven baskets
    for (let i = 0; i < 3; i++) {
      px(30, 42 - i * 3, P.woodDark, 14, 3);
      px(31, 42 - i * 3, P.woodLight, 11, 2);
      px(42, 42 - i * 3, '#e6bd82', 2, 2);
    }
    stone(52, 45, 4.5);
    stone(58, 46, 3.8);
    px(36, 49, '#c2410c', 6, 7); // terracotta grain jar
    px(37, 50, '#fb923c', 3, 4);
    pennant(13, 21);
  });

  // Kitchen & Village Hearth Oasis (88x76 — Blue stone hot-spring pool, bongo drums, spice-jar bar, roasting firepit!)
  const kitchen = bakePixelSprite(88, 76, h => {
    const { px, disc, ditherDisc, firepit, P } = h;
    drawDetailedStoneCompound(h, 44, 46, 36, 23, 24, true);
    // Bamboo fence along back edge
    for (let x = 36; x <= 60; x += 4) {
      px(x, 18, P.woodDark, 3, 9);
      px(x + 1, 18, P.woodHi, 1, 8);
    }
    px(35, 21, P.woodMid, 28, 2);
    // Shimmering blue hot-spring oasis pool (pg_2 top-left!)
    disc(28, 37, 14, 9, P.stoneDark);
    disc(28, 36, 12.5, 7.8, P.waterDark);
    ditherDisc(28, 35, 11, 6.5, P.waterBase, P.waterMid);
    disc(26, 34, 7, 3.8, P.waterLight);
    px(22, 33, P.waterHi, 6, 2);
    px(30, 37, P.waterHi, 4, 1);
    // Wooden tiki kitchen counter with colorful spice/stew jars!
    px(52, 25, P.woodDark, 21, 5);
    px(53, 25, P.woodHi, 19, 3);
    px(54, 30, P.woodDark, 3, 11);
    px(68, 30, P.woodDark, 3, 11);
    // Colorful clay jars on counter
    for (const [jx, c1, c2] of [[55, '#0284c7', '#7dd3fc'], [60, '#ea580c', '#fdba74'], [65, '#dc2626', '#fca5a5']]) {
      px(jx, 20, c1, 4, 5);
      px(jx + 1, 21, c2, 2, 2);
    }
    // Tribal bongo drums!
    px(42, 39, P.woodDark, 5, 7);
    px(48, 40, P.woodDark, 5, 6);
    disc(44, 39, 3, 2, P.hideHi);
    disc(50, 40, 3, 2, P.hideHi);
    // Crackling cooking firepit + hanging roast pot
    firepit(54, 53);
    // Tropical flowers by pool
    px(38, 25, '#ffee38', 3, 3);
    px(43, 26, '#ff63b1', 3, 3);
  });

  // Armoury / War Totem Shrine (88x82 — 4 giant upright tusks, carved bull-horn totem pole, twin braziers, skull posts!)
  const armoury = bakePixelSprite(88, 82, h => {
    const { px, disc, firepit, tusk, P } = h;
    drawDetailedStoneCompound(h, 44, 50, 35, 24, 22, true);
    // Towering carved wooden Totem Pole with painted faces & bull horns!
    px(39, 15, P.woodDeep, 10, 34);
    px(40, 16, P.woodMid, 8, 32);
    px(41, 16, P.woodHi, 3, 31);
    // Carved totem eyes & war paint bands
    px(41, 22, P.hideHi, 2, 2);
    px(45, 22, P.hideHi, 2, 2);
    px(41, 27, P.enemyRedHi, 6, 2);
    px(41, 33, P.hideHi, 2, 2);
    px(45, 33, P.hideHi, 2, 2);
    px(41, 38, '#38bdf8', 6, 2);
    // Giant gleaming bull horns atop totem
    tusk(39, 18, 32, 17, 30, 11, 2);
    tusk(49, 18, 56, 17, 58, 11, 2);
    // 4 Towering curved white mammoth tusks framing the arena (pg_2 bottom!)
    tusk(24, 58, 23, 38, 29, 21, 3);
    tusk(64, 58, 65, 38, 59, 21, 3);
    tusk(18, 61, 16, 46, 20, 34, 2);
    tusk(70, 61, 72, 46, 68, 34, 2);
    // Twin blazing stone firepits
    firepit(32, 51);
    firepit(56, 51);
    // Two skull-on-pike entrance posts + scattered bone trophies
    for (const sx of [33, 53]) {
      px(sx, 62, P.woodDark, 3, 14);
      disc(sx + 1, 61, 4.5, 4, P.boneMid);
      disc(sx + 1, 60, 3.8, 3.2, P.boneHi);
      px(sx - 1, 60, P.outline, 2, 2);
      px(sx + 2, 60, P.outline, 2, 2);
    }
    px(14, 67, P.boneHi, 6, 2);
    px(17, 70, P.boneLight, 6, 2);
  });

  // Gym / Warrior Training Arena (86x74 — Sandpit ring, giant chiseled stone barbells, rope-wrapped punching dummy!)
  const gym = bakePixelSprite(86, 74, h => {
    const { px, disc, ditherDisc, stone, pennant, P } = h;
    drawDetailedStoneCompound(h, 44, 46, 35, 22, 22, true);
    // Inner training sandpit ring
    disc(43, 47, 22, 13, P.woodDark);
    ditherDisc(43, 47, 20, 11.5, '#e6bd5c', '#d1a33d');
    // Giant Stone-Age barbell!
    px(26, 46, P.woodDark, 28, 4);
    px(27, 46, P.woodHi, 26, 2);
    stone(25, 48, 6, false);
    stone(54, 48, 6, false);
    // Small stone kettlebell
    stone(36, 54, 3.5, false);
    // Rope-wrapped wooden sparring dummy with war helmet
    px(58, 25, P.woodDark, 6, 19);
    px(59, 25, P.woodLight, 4, 18);
    px(52, 31, P.woodMid, 18, 4);
    px(53, 31, P.woodHi, 16, 2);
    disc(61, 24, 4.5, 4, P.hideMid);
    disc(61, 23, 3.5, 3, P.hideHi);
    px(59, 23, P.outline, 1, 1);
    px(62, 23, P.outline, 1, 1);
    pennant(15, 22);
  });

  // Construction Plot (78x62 — Stone perimeter, timber framing, planks, stone piles & 4 yellow corner flags!)
  const construction = bakePixelSprite(78, 62, ({ px, stone, P }) => {
    px(10, 14, P.dirtDark, 58, 36);
    px(12, 16, P.dirtBase, 54, 32);
    px(16, 20, P.dirtLight, 44, 22);
    // Stone border walls
    for (let x = 12; x <= 66; x += 8) {
      stone(x, 14, 3.4);
      stone(x, 50, 3.4);
    }
    for (let y = 21; y <= 44; y += 8) {
      stone(11, y, 3.4);
      stone(67, y, 3.4);
    }
    // Timber scaffolding beams & stone piles
    px(24, 24, P.woodDark, 26, 5);
    px(25, 25, P.woodHi, 24, 2);
    px(30, 19, P.woodMid, 4, 20);
    px(44, 20, P.woodMid, 4, 19);
    stone(22, 39, 4.8);
    stone(52, 38, 5);
    // 4 Iconic tiny fluttering yellow corner flags (yt_max bottom-right!)
    for (const [fx, fy] of [[12, 4], [65, 4], [12, 39], [65, 39]]) {
      px(fx, fy, P.woodDark, 2, 11);
      px(fx + 2, fy, '#f59e0b', 6, 5);
      px(fx + 2, fy, '#fff042', 5, 3);
    }
  });

  // Enemy Cannibal Fortress Huts (Menacing crimson spiked bone fortresses!)
  const enemy_chief_hut = bakePixelSprite(102, 88, h => {
    const { px, disc, line, firepit, tusk, P } = h;
    drawDetailedStoneCompound(h, 51, 54, 41, 25, 24, true);
    for (let row = 0; row < 40; row++) {
      const halfW = Math.round(3 + row * 0.72);
      px(51 - halfW, 11 + row, row % 5 === 0 ? P.enemyDark : '#7c1a1a', halfW * 2, 1);
      px(51 - halfW + 3, 11 + row, '#b91c1c', Math.max(2, halfW - 2), 1);
      if (row > 6 && row < 28) px(51 - halfW + 4, 11 + row, P.enemyRedHi, Math.max(1, Math.floor(halfW * 0.3)), 1);
    }
    line(44, 4, 52, 15, P.boneMid, 3);
    line(58, 4, 50, 15, P.boneMid, 3);
    // Giant horned skull emblem
    disc(51, 30, 8, 6.5, P.boneMid);
    disc(51, 29, 7, 5.5, P.boneHi);
    px(47, 28, P.outline, 3, 3);
    px(53, 28, P.outline, 3, 3);
    px(48, 34, P.outline, 6, 2);
    tusk(43, 28, 37, 24, 38, 17, 2);
    tusk(59, 28, 65, 24, 64, 17, 2);
    disc(51, 47, 9, 8, P.outline);
    firepit(24, 54);
    firepit(78, 54);
  });

  const enemy_war_hut = bakePixelSprite(78, 68, h => {
    const { px, disc, line, firepit, P } = h;
    drawDetailedStoneCompound(h, 39, 41, 31, 19, 18, true);
    for (let row = 0; row < 28; row++) {
      const halfW = Math.round(3 + row * 0.62);
      px(39 - halfW, 11 + row, '#6b1414', halfW * 2, 1);
      px(39 - halfW + 2, 11 + row, '#a62020', Math.max(2, halfW - 1), 1);
    }
    line(33, 5, 40, 14, P.boneLight, 2);
    line(45, 5, 38, 14, P.boneLight, 2);
    disc(39, 26, 5.5, 4.5, P.boneHi);
    px(36, 25, P.outline, 2, 2);
    px(40, 25, P.outline, 2, 2);
    disc(39, 38, 6.5, 5.5, P.outline);
    firepit(21, 43);
  });

  // Adorable High-Detail Cavebaby with Chubby Cheeks & Giant Shaded Pink Bow!
  const makeBaby = frame =>
    bakePixelSprite(20, 22, ({ px, disc, P }) => {
      const bob = frame % 2 === 1 ? 1 : 0;
      // Yellow fur diaper & kicking feet
      px(6, 13 - bob, P.tunicMid, 8, 5);
      px(7, 13 - bob, P.tunicHi, 6, 3);
      px(4, 15 - bob, P.skinMid, 3, 3);
      px(13, 15 - bob, P.skinMid, 3, 3);
      // Chubby round head with rosy cheeks & sparkling eyes
      disc(10, 9 - bob, 4.6, 4.2, P.skinMid);
      disc(10, 8 - bob, 3.8, 3.4, P.skinHi);
      px(7, 8 - bob, '#ffffff', 2, 2);
      px(11, 8 - bob, '#ffffff', 2, 2);
      px(8, 8 - bob, P.outline, 1, 2);
      px(11, 8 - bob, P.outline, 1, 2);
      px(6, 10 - bob, '#f48fb1', 2, 1);
      px(12, 10 - bob, '#f48fb1', 2, 1);
      // Iconic giant shaded pink bow!
      disc(7, 4 - bob, 2.8, 2.2, P.babyBowDark);
      disc(13, 4 - bob, 2.8, 2.2, P.babyBowDark);
      disc(7, 3.5 - bob, 2.2, 1.6, P.babyBow);
      disc(13, 3.5 - bob, 2.2, 1.6, P.babyBow);
      px(6, 3 - bob, P.babyBowHi, 1, 1);
      px(12, 3 - bob, P.babyBowHi, 1, 1);
      disc(10, 4.2 - bob, 1.8, 1.8, P.babyBowHi);
    });

  // Majestic Shaggy Woolly Mammoth (50x40 — layered fur, ears, warm eye, swaying trunk, gleaming ivory tusks!)
  const makeMammoth = frame =>
    bakePixelSprite(50, 40, ({ px, disc, ditherDisc, curve, tusk, P }) => {
      const step = [0, 2, 0, -2][frame % 4];
      const bob = frame % 2 === 1 ? 1 : 0;
      // Sturdy woolly legs & toenails
      px(10, 27 - Math.max(0, -step), P.woodDeep, 6, 9);
      px(11, 27 - Math.max(0, -step), P.woodDark, 4, 8);
      px(24, 27 - Math.max(0, step), P.woodDeep, 6, 9);
      px(25, 27 - Math.max(0, step), P.woodDark, 4, 8);
      // Shaggy furry body with layered dome hump
      disc(20, 21 - bob, 14, 11, P.woodDeep);
      ditherDisc(19, 19 - bob, 12.5, 9.5, P.woodDark, P.woodDeep);
      ditherDisc(18, 17 - bob, 10, 7, P.woodMid, P.woodDark);
      disc(17, 14 - bob, 6.5, 4, P.woodLight);
      px(14, 12 - bob, P.woodHi, 5, 2);
      // Little tail
      px(5, 21 - bob, P.woodDeep, 3, 4);
      // Shaggy head & flapping ear
      disc(33, 16 - bob, 8.5, 7.5, P.woodDark);
      disc(32, 14 - bob, 7, 5.8, P.woodMid);
      disc(31, 11 - bob, 4.5, 3, P.woodLight);
      disc(27, 17 - bob, 3.8, 4.5, P.woodDeep);
      // Long swaying woolly trunk
      curve(39, 18 - bob, 43, 24 - bob, 40 + Math.round(step * 0.5), 30 - bob, P.woodDeep, 5);
      curve(39, 18 - bob, 42, 23 - bob, 40 + Math.round(step * 0.5), 29 - bob, P.woodMid, 3);
      // Gleaming long curved ivory tusks!
      tusk(34, 21 - bob, 44, 22 - bob, 46, 12 - bob, 3);
      // Warm expressive eye
      px(34, 13 - bob, '#ffffff', 2, 2);
      px(35, 13 - bob, P.outline, 1, 2);
    });

  // Comic purple/white starburst impact FX (pg_3 right!)
  const fx_starburst = bakePixelSprite(26, 26, ({ disc, line }) => {
    const cx = 13;
    const cy = 13;
    const rays = [[0, -11], [8, -8], [11, 1], [7, 9], [-2, 11], [-10, 6], [-10, -5]];
    for (const [rx, ry] of rays) {
      line(cx, cy, cx + rx, cy + ry, '#9333ea', 4);
      line(cx, cy, cx + Math.round(rx * 0.8), cy + Math.round(ry * 0.8), '#d8b4fe', 3);
      line(cx, cy, cx + Math.round(rx * 0.55), cy + Math.round(ry * 0.55), '#ffffff', 2);
    }
    disc(cx, cy, 5, 5, '#ffffff');
  });

  // Fluffy sky-blue thought cloud (yt_max left!)
  const thought_cloud = bakePixelSprite(
    30,
    24,
    ({ disc, px }) => {
      disc(15, 10, 11, 7, '#60a5fa');
      disc(9, 10, 6.5, 5.5, '#bae6fd');
      disc(21, 10, 6.5, 5.5, '#bae6fd');
      disc(15, 8.5, 9, 5.5, '#f0f9ff');
      disc(9, 18, 2.5, 2, '#bae6fd');
      px(5, 20, '#7dd3fc', 3, 2);
    },
    { outline: '#1e3a8a' }
  );

  // Pixel pointing hand cursor (yt_max center!)
  const cursor_hand = bakePixelSprite(18, 20, ({ px, P }) => {
    px(6, 2, P.skinHi, 3, 8);
    px(5, 8, P.skinMid, 9, 8);
    px(6, 9, P.skinHi, 7, 5);
    px(2, 10, P.skinMid, 4, 4);
    px(9, 7, P.skinHi, 3, 3);
    px(12, 8, P.skinMid, 2, 3);
  });

  const { icons, urls } = bakeHudIcons();

  const make4Frames = opts => [0, 1, 2, 3].map(frame => bakeCavemanSprite({ ...opts, frame }));

  cachedAtlas = {
    grassTile,
    dirtTile,
    fogDitherLight,
    fogDitherTile,
    palmTreeA,
    jungleTree,
    berryRed,
    berryOrange,
    rockPile,
    cliffBlock,
    mushroomCluster,
    meatDrop,
    buildings: {
      chief_hut,
      hut,
      store,
      kitchen,
      armoury,
      gym,
      construction,
      enemy_chief_hut,
      enemy_war_hut,
    },
    villagers: {
      M_worker: make4Frames({ gender: 'M', role: 'worker' }),
      M_club: make4Frames({ gender: 'M', role: 'club' }),
      M_spear: make4Frames({ gender: 'M', role: 'spear' }),
      F_worker: make4Frames({ gender: 'F', role: 'worker' }),
      F_club: make4Frames({ gender: 'F', role: 'club' }),
      F_spear: make4Frames({ gender: 'F', role: 'spear' }),
      gather: bakeCavemanSprite({ gender: 'F', gather: true }),
      baby: [makeBaby(0), makeBaby(1)],
    },
    enemies: {
      cannibal_club: make4Frames({ isEnemy: true, role: 'club' }),
      cannibal_spear: make4Frames({ isEnemy: true, role: 'spear' }),
      cannibal_brute: make4Frames({ isEnemy: true, isBrute: true, role: 'club' }),
    },
    mammoth: [0, 1, 2, 3].map(makeMammoth),
    fx: {
      starburst: fx_starburst,
      thoughtCloud: thought_cloud,
      cursorHand: cursor_hand,
    },
    hudIcons: icons,
    hudIconUrls: urls,
  };

  return cachedAtlas;
}
