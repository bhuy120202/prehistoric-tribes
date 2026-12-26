import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/engine/world.js';
import { placeBuilding, advanceConstruction } from '../src/engine/economy.js';
import {
  pickEntityAt,
  pickNearbySameRole,
  pickUnitsInBox,
  resolveSmartOrderTarget,
  decideTapAction,
  applyPinchTransform,
  shouldIgnoreHotkeys,
} from '../src/ui/input.js';
import { createCamera } from '../src/render/renderer.js';
import { escapeHtml, getInspectorStructureKey } from '../src/ui/hud.js';

test('pickEntityAt finds villagers and buildings at world coordinates', () => {
  const w = createWorld('level_1');
  const v = w.villagers[0];
  const hitV = pickEntityAt(w, v.x + 2, v.y - 2);
  assert.equal(hitV?.kind, 'villager');
  assert.equal(hitV?.entity.id, v.id);

  const chief = w.buildings.find(b => b.type === 'chief_hut');
  const hitB = pickEntityAt(w, chief.x, chief.y);
  assert.equal(hitB?.kind, 'building');
  assert.equal(hitB?.entity.id, chief.id);
});

test('pickUnitsInBox selects adult villagers inside drag rectangle and excludes babies', () => {
  const w = createWorld('level_1');
  w.villagers[0].x = 200; w.villagers[0].y = 200;
  w.villagers[1].x = 240; w.villagers[1].y = 220;
  w.villagers[2].x = 900; w.villagers[2].y = 900;
  w.villagers.push({ ...w.villagers[0], id: 'v_baby', ageStage: 'baby', x: 210, y: 210 });

  const ids = pickUnitsInBox(w, 260, 250, 180, 180); // reversed corners
  assert.deepEqual(ids.sort(), [w.villagers[0].id, w.villagers[1].id].sort());
});

test('resolveSmartOrderTarget maps clicks on trees, enemies, blueprints, kitchens, and ground accurately', () => {
  const w = createWorld('level_1');
  const tree = w.resourcesNodes.find(n => n.type === 'tree');
  assert.equal(resolveSmartOrderTarget(w, tree.x, tree.y).kind, 'gather');

  const enemy = w.enemies[0];
  assert.equal(resolveSmartOrderTarget(w, enemy.x, enemy.y).kind, 'attack');

  const bp = placeBuilding(w, 'hut', w.playerSpawn.x + 120, w.playerSpawn.y).building;
  assert.equal(resolveSmartOrderTarget(w, bp.x, bp.y).kind, 'build');

  assert.equal(resolveSmartOrderTarget(w, 120, 120).kind, 'move');
});

test('[Final Fix #3 & #7] mobile touch can inspect buildings and deselect tapped villager; overlays block hotkeys', () => {
  const w = createWorld('level_1');
  w.resources.wood = 80;
  w.resources.stone = 60;
  const arm = placeBuilding(w, 'armoury', w.playerSpawn.x - 110, w.playerSpawn.y + 80).building;
  advanceConstruction(w, arm, 20);
  const v = w.villagers[0];
  const uiState = { selectedIds: [v.id], selectedBuildingId: null, buildType: null, touchMode: 'pan' };

  // Touching completed Armoury selects it so player can switch Club/Spear/Pause
  const armAction = decideTapAction(w, uiState, arm.x, arm.y, 'touch');
  assert.equal(armAction.action, 'select_building');
  assert.equal(armAction.buildingId, arm.id);

  // Touching the already-selected single villager toggles/clears selection
  const clearAction = decideTapAction(w, uiState, v.x, v.y, 'touch');
  assert.equal(clearAction.action, 'clear');

  // Visible overlay blocks hotkeys
  const docOpen = { querySelector: sel => (sel === '.overlay:not(.hidden)' ? {} : null) };
  const docClosed = { querySelector: () => null };
  assert.equal(shouldIgnoreHotkeys(docOpen), true);
  assert.equal(shouldIgnoreHotkeys(docClosed), false);
});

test('[Final Fix #8] inspector escapes HTML and keeps stable structural key across stat ticks', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');

  const w = createWorld('level_1');
  const v = w.villagers[0];
  const uiState = { selectedIds: [v.id], selectedBuildingId: null, buildType: null };
  const k1 = getInspectorStructureKey(w, uiState);
  v.hunger += 12;
  v.energy -= 8;
  v.hp -= 5;
  const k2 = getInspectorStructureKey(w, uiState);
  assert.equal(k1, k2, 'structure key must stay stable when only live stats change');

  const kGhost1 = getInspectorStructureKey(w, {
    selectedIds: [],
    selectedBuildingId: null,
    buildType: 'hut',
    buildGhost: { x: 200, y: 200 },
  });
  const kGhost2 = getInspectorStructureKey(w, {
    selectedIds: [],
    selectedBuildingId: null,
    buildType: 'hut',
    buildGhost: { x: 350, y: 280 },
  });
  const kMouse = getInspectorStructureKey(w, {
    selectedIds: [],
    selectedBuildingId: null,
    buildType: 'hut',
    buildGhost: null,
  });
  assert.equal(kGhost1, kGhost2, 'ghost structure key stays stable while dragging ghost');
  assert.notEqual(kGhost1, kMouse, 'ghost placement UI differs from desktop mouse placement UI');
});

test('mobile touchBoost widens tap hitboxes for villagers and resource nodes without changing mouse defaults', () => {
  const w = createWorld('level_1');
  const v = w.villagers[0];
  v.x = 500;
  v.y = 500;
  // Move other villagers away so v is isolated
  for (let i = 1; i < w.villagers.length; i++) {
    w.villagers[i].x = 900 + i * 40;
    w.villagers[i].y = 900;
  }

  // 30px away misses default mouse radius (22px), but hits with touchBoost = 16px (38px radius)
  assert.equal(pickEntityAt(w, v.x + 30, v.y - 4, 0), null);
  const touchHit = pickEntityAt(w, v.x + 30, v.y - 4, 16);
  assert.equal(touchHit?.kind, 'villager');
  assert.equal(touchHit?.entity.id, v.id);

  // Resource node gather order also benefits from touchBoost
  const tree = w.resourcesNodes.find(n => n.type === 'tree');
  const farX = tree.x + tree.radius + 18;
  const farY = tree.y;
  assert.equal(resolveSmartOrderTarget(w, farX, farY, 0).kind, 'move');
  assert.equal(resolveSmartOrderTarget(w, farX, farY, 18).kind, 'gather');
});

test('pickNearbySameRole selects nearby adult villagers of the same role only', () => {
  const w = createWorld('level_1');
  w.villagers[0].x = 300; w.villagers[0].y = 300; w.villagers[0].role = 'worker';
  w.villagers[1].x = 420; w.villagers[1].y = 340; w.villagers[1].role = 'worker';
  w.villagers[2].x = 340; w.villagers[2].y = 310; w.villagers[2].role = 'club';
  w.villagers[3].x = 950; w.villagers[3].y = 950; w.villagers[3].role = 'worker';
  w.villagers.push({
    ...w.villagers[0],
    id: 'v_baby_near',
    ageStage: 'baby',
    x: 315,
    y: 305,
  });

  const group = pickNearbySameRole(w, w.villagers[0], 260);
  assert.deepEqual(group.sort(), [w.villagers[0].id, w.villagers[1].id].sort());
});

test('applyPinchTransform zooms smoothly around finger midpoint and clamps bounds', () => {
  const cam = createCamera(390, 620, 1600, 1100);
  cam.zoom = 1.0;
  cam.x = 400;
  cam.y = 300;

  // Spread fingers from 100px apart to 150px apart centered at (195, 310)
  const prevMidWorldX = cam.x + 195 / cam.zoom;
  const prevMidWorldY = cam.y + 310 / cam.zoom;
  applyPinchTransform(
    cam,
    { x: 145, y: 310 },
    { x: 245, y: 310 },
    { x: 120, y: 310 },
    { x: 270, y: 310 }
  );

  assert.ok(Math.abs(cam.zoom - 1.5) < 0.001, `expected zoom 1.5, got ${cam.zoom}`);
  const afterMidWorldX = cam.x + 195 / cam.zoom;
  const afterMidWorldY = cam.y + 310 / cam.zoom;
  assert.ok(Math.abs(afterMidWorldX - prevMidWorldX) < 0.5, 'midpoint world X should stay anchored');
  assert.ok(Math.abs(afterMidWorldY - prevMidWorldY) < 0.5, 'midpoint world Y should stay anchored');

  // Extreme pinch-out should clamp to maxZoom (1.8)
  applyPinchTransform(
    cam,
    { x: 190, y: 300 },
    { x: 200, y: 300 },
    { x: 0, y: 300 },
    { x: 390, y: 300 }
  );
  assert.equal(cam.zoom, cam.maxZoom);
});
