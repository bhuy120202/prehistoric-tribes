import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../src/engine/world.js';
import { createAudioEngine } from '../src/audio/sfx.js';
import {
  HD_SPRITE_MANIFEST,
  getHdImage,
  getHdLoadStats,
  getHdSpriteUrl,
  loadHdAssets,
} from '../src/render/hdAssets.js';
import { getSpriteAtlas, J2ME_PALETTE } from '../src/render/pixelArt.js';
import {
  createCamera,
  clampCamera,
  screenToWorld,
  worldToScreen,
  minimapPointToWorld,
  createRenderer,
} from '../src/render/renderer.js';

test('camera coordinate conversion roundtrips and clamps inside world bounds', () => {
  const cam = createCamera(800, 600, 1600, 1100);
  cam.x = 250;
  cam.y = 180;
  cam.zoom = 1.25;
  const worldPt = screenToWorld(cam, 400, 300);
  const back = worldToScreen(cam, worldPt.x, worldPt.y);
  assert.ok(Math.abs(back.x - 400) < 1e-6);
  assert.ok(Math.abs(back.y - 300) < 1e-6);

  cam.x = -500;
  cam.y = 9999;
  clampCamera(cam);
  assert.equal(cam.x, 0);
  assert.ok(cam.y <= 1100);
});

test('minimapPointToWorld maps minimap clicks proportionally into world coordinates', () => {
  const w = createWorld('level_1');
  const pt = minimapPointToWorld(90, 60, 180, 120, w);
  assert.equal(pt.x, w.width / 2);
  assert.equal(pt.y, w.height / 2);
});

test('audio engine operates safely in headless Node without AudioContext and respects mute', () => {
  const sfx = createAudioEngine();
  assert.equal(sfx.isMuted(), false);
  sfx.setMuted(true);
  assert.equal(sfx.isMuted(), true);
  assert.doesNotThrow(() => {
    sfx.play('chop');
    sfx.play('baby');
    sfx.handleWorldEvents([{ type: 'raid_warning' }, { type: 'baby_born' }]);
  });
});

test('[Final Fix #9] renderer.resize scales backing canvas by DPR', () => {
  const mockCanvas = { width: 0, height: 0, getContext: () => null };
  const renderer = createRenderer(mockCanvas, null);
  renderer.resize(800, 600, 2);
  assert.equal(mockCanvas.width, 1600);
  assert.equal(mockCanvas.height, 1200);
});

test('J2ME pixel-art sprite atlas exposes all buildings, villagers, enemies, HUD icons safely in Node', () => {
  const atlas = getSpriteAtlas();
  assert.equal(J2ME_PALETTE.grassBase, '#52b814');
  for (const bKey of ['chief_hut', 'hut', 'store', 'kitchen', 'armoury', 'gym', 'construction', 'enemy_chief_hut', 'enemy_war_hut']) {
    assert.ok(atlas.buildings[bKey], `missing building sprite ${bKey}`);
  }
  for (const iKey of ['pop', 'food', 'wood', 'stone', 'weapons', 'smiley_happy', 'soft_green', 'soft_red', 'map']) {
    assert.ok(atlas.hudIcons[iKey], `missing HUD icon ${iKey}`);
  }
  assert.ok(atlas.fx.starburst && atlas.fx.thoughtCloud && atlas.fx.cursorHand);
});

test('HD hand-painted sprite manifest covers all 42 assets, files exist on disk, and loader is safe in headless Node', () => {
  const keys = Object.keys(HD_SPRITE_MANIFEST);
  assert.equal(keys.length, 42);

  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const spritesDir = path.resolve(testDir, '../assets/sprites');
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  for (const [key, filename] of Object.entries(HD_SPRITE_MANIFEST)) {
    const filePath = path.join(spritesDir, filename);
    assert.ok(fs.existsSync(filePath), `missing HD sprite file ${filename} for key ${key}`);
    const header = fs.readFileSync(filePath).subarray(0, 8);
    assert.ok(header.equals(pngSig), `file ${filename} is not a valid PNG`);
    assert.equal(getHdSpriteUrl(key), `./assets/sprites/${filename}`);
  }

  assert.doesNotThrow(() => {
    const res = loadHdAssets();
    assert.equal(res.total, 42);
    assert.equal(getHdImage('chief_hut'), null);
    assert.equal(getHdLoadStats().total, 42);
  });
});
