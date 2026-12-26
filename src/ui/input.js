import { clampCamera, minimapPointToWorld, screenToWorld } from '../render/renderer.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function pickEntityAt(world, wx, wy, touchBoost = 0) {
  if (!world) return null;
  const pad = Math.max(0, Number(touchBoost) || 0);

  let bestV = null;
  let bestVD = 22 + pad;
  for (const v of world.villagers) {
    const d = dist(wx, wy, v.x, v.y - 4);
    if (d < bestVD) {
      bestVD = d;
      bestV = v;
    }
  }
  if (bestV) return { kind: 'villager', entity: bestV };

  for (const b of world.buildings) {
    if (dist(wx, wy, b.x, b.y) <= b.radius + 8 + pad * 0.5) {
      return { kind: 'building', entity: b };
    }
  }

  for (const en of world.enemies) {
    if (dist(wx, wy, en.x, en.y - 4) <= 22 + pad) {
      return { kind: 'enemy', entity: en };
    }
  }

  for (const eb of world.enemyBuildings) {
    if (dist(wx, wy, eb.x, eb.y) <= eb.radius + 8 + pad * 0.5) {
      return { kind: 'enemy_building', entity: eb };
    }
  }

  for (const m of world.mammoths) {
    if (dist(wx, wy, m.x, m.y) <= 28 + pad * 0.7) {
      return { kind: 'mammoth', entity: m };
    }
  }

  for (const a of world.wildlife || []) {
    if (dist(wx, wy, a.x, a.y) <= (a.radius || 16) + 10 + pad * 0.7) {
      return { kind: 'wildlife', entity: a };
    }
  }

  for (const n of world.resourcesNodes) {
    if (dist(wx, wy, n.x, n.y) <= n.radius + 8 + pad * 0.65) {
      return { kind: 'resource', entity: n };
    }
  }

  return null;
}

export function pickNearbySameRole(world, villager, radius = 260) {
  if (!world || !villager || villager.ageStage !== 'adult') return [];
  return world.villagers
    .filter(
      v =>
        v.ageStage === 'adult' &&
        v.hp > 0 &&
        v.role === villager.role &&
        dist(v.x, v.y, villager.x, villager.y) <= radius
    )
    .map(v => v.id);
}

export function pickUnitsInBox(world, x1, y1, x2, y2) {
  if (!world) return [];
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return world.villagers
    .filter(
      v =>
        v.ageStage === 'adult' &&
        v.hp > 0 &&
        v.x >= minX &&
        v.x <= maxX &&
        v.y >= minY &&
        v.y <= maxY
    )
    .map(v => v.id);
}

export function resolveSmartOrderTarget(world, wx, wy, touchBoost = 0) {
  if (!world) return { kind: 'move', x: wx, y: wy };
  const pad = Math.max(0, Number(touchBoost) || 0);

  for (const en of world.enemies) {
    if (dist(wx, wy, en.x, en.y - 4) <= 26 + pad) {
      return { kind: 'attack', targetId: en.id, x: en.x, y: en.y };
    }
  }

  for (const eb of world.enemyBuildings) {
    if (dist(wx, wy, eb.x, eb.y) <= eb.radius + 10 + pad * 0.6) {
      return { kind: 'attack', targetId: eb.id, x: eb.x, y: eb.y };
    }
  }

  for (const m of world.mammoths) {
    if (dist(wx, wy, m.x, m.y) <= 30 + pad * 0.7) {
      return { kind: 'attack', targetId: m.id, x: m.x, y: m.y };
    }
  }

  for (const a of world.wildlife || []) {
    if (dist(wx, wy, a.x, a.y) <= (a.radius || 16) + 12 + pad * 0.7) {
      return { kind: 'attack', targetId: a.id, x: a.x, y: a.y };
    }
  }

  for (const b of world.buildings) {
    if (dist(wx, wy, b.x, b.y) <= b.radius + 10 + pad * 0.5) {
      if (!b.completed || b.upgrading || b.hp < b.maxHp) {
        return { kind: 'build', targetId: b.id, x: b.x, y: b.y };
      }
      if (['kitchen', 'armoury', 'gym', 'range', 'disco', 'sanctuary', 'pia', 'tower'].includes(b.type)) {
        return { kind: 'work', targetId: b.id, x: b.x, y: b.y };
      }
      if (b.type === 'hut') {
        return { kind: 'rest', targetId: b.id, x: b.x, y: b.y };
      }
    }
  }

  for (const n of world.resourcesNodes) {
    if (dist(wx, wy, n.x, n.y) <= n.radius + 12 + pad * 0.7) {
      return { kind: 'gather', targetId: n.id, x: n.x, y: n.y };
    }
  }

  return { kind: 'move', x: wx, y: wy };
}

export function decideTapAction(world, uiState, wx, wy, pointerType = 'mouse', touchBoost = 0) {
  if (uiState.castSpellId) {
    return { action: 'cast_spell', spellId: uiState.castSpellId, x: wx, y: wy };
  }
  if (uiState.trapType) {
    return { action: 'place_trap', trapType: uiState.trapType, x: wx, y: wy };
  }
  if (uiState.buildType) {
    return { action: 'place', buildType: uiState.buildType, x: wx, y: wy };
  }

  const isTouch = pointerType === 'touch';
  const pad = isTouch ? Math.max(touchBoost, 12) : touchBoost;
  const hit = pickEntityAt(world, wx, wy, pad);

  if (hit?.kind === 'villager') {
    if (isTouch && uiState.selectedIds.length === 1 && uiState.selectedIds[0] === hit.entity.id) {
      return { action: 'clear' };
    }
    return { action: 'select_units', ids: [hit.entity.id] };
  }

  if (hit?.kind === 'building') {
    if (uiState.selectedIds.length > 0 && (!hit.entity.completed || hit.entity.upgrading || hit.entity.hp < hit.entity.maxHp)) {
      return { action: 'order', order: resolveSmartOrderTarget(world, wx, wy, pad) };
    }
    if (isTouch && uiState.selectedIds.length > 0 && ['kitchen', 'gym', 'range', 'pia', 'tower'].includes(hit.entity.type)) {
      return { action: 'order', order: resolveSmartOrderTarget(world, wx, wy, pad) };
    }
    return { action: 'select_building', buildingId: hit.entity.id };
  }

  if (uiState.selectedIds.length > 0 && (isTouch || hit)) {
    return { action: 'order', order: resolveSmartOrderTarget(world, wx, wy, pad) };
  }

  return { action: 'clear' };
}

export function applyPinchTransform(camera, prevA, prevB, currA, currB) {
  if (!camera || !prevA || !prevB || !currA || !currB) return camera;
  const prevDist = Math.max(8, Math.hypot(prevB.x - prevA.x, prevB.y - prevA.y));
  const currDist = Math.max(8, Math.hypot(currB.x - currA.x, currB.y - currA.y));
  const prevMidX = (prevA.x + prevB.x) * 0.5;
  const prevMidY = (prevA.y + prevB.y) * 0.5;
  const currMidX = (currA.x + currB.x) * 0.5;
  const currMidY = (currA.y + currB.y) * 0.5;

  // Keep world point under previous midpoint anchored beneath current midpoint as zoom changes
  const anchorWorld = screenToWorld(camera, prevMidX, prevMidY);
  const nextZoom = Math.max(
    camera.minZoom,
    Math.min(camera.maxZoom, camera.zoom * (currDist / prevDist))
  );
  camera.zoom = nextZoom;
  camera.x = anchorWorld.x - currMidX / camera.zoom;
  camera.y = anchorWorld.y - currMidY / camera.zoom;
  return clampCamera(camera);
}

export function shouldIgnoreHotkeys(doc) {
  return Boolean(doc?.querySelector?.('.overlay:not(.hidden)'));
}

export function attachInputHandlers(canvas, minimapCanvas, getState, callbacks) {
  const keysDown = new Set();
  const activePointers = new Map();
  let activePointerId = null;
  let pointerButton = 0;
  let isPanning = false;
  let isDraggingGhost = false;
  let isPinching = false;
  let suppressTapUntilAllUp = false;
  let startScreen = null;
  let lastScreen = null;
  let lastMoveTs = 0;
  let inertiaVx = 0;
  let inertiaVy = 0;
  let lastTap = { time: 0, villagerId: null };
  let minimapPointerId = null;

  function getCanvasPos(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: evt.clientX - rect.left,
      y: evt.clientY - rect.top,
    };
  }

  function getTouchBoost(camera) {
    const z = camera?.zoom || 1;
    return Math.min(26, Math.max(12, 16 / z));
  }

  function resetPointerState() {
    const { uiState } = getState();
    activePointers.clear();
    activePointerId = null;
    isPanning = false;
    isDraggingGhost = false;
    isPinching = false;
    suppressTapUntilAllUp = false;
    startScreen = null;
    lastScreen = null;
    if (uiState) uiState.dragBox = null;
  }

  function jumpMinimap(evt) {
    const { world, camera } = getState();
    if (!world || !camera) return;
    inertiaVx = 0;
    inertiaVy = 0;
    const rect = minimapCanvas.getBoundingClientRect();
    const mx = evt.clientX - rect.left;
    const my = evt.clientY - rect.top;
    const pt = minimapPointToWorld(mx, my, rect.width, rect.height, world);
    camera.x = pt.x - camera.viewWidth / (2 * camera.zoom);
    camera.y = pt.y - camera.viewHeight / (2 * camera.zoom);
    clampCamera(camera);
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('pointerdown', e => {
    callbacks.onFirstInteraction?.();
    const { world, camera, uiState } = getState();
    if (!world || !camera) return;

    const pt = getCanvasPos(e);
    inertiaVx = 0;
    inertiaVy = 0;

    if (uiState) {
      uiState.lastInputType = e.pointerType || 'mouse';
      if (e.pointerType === 'touch') {
        uiState.hoverWorld = null;
      }
    }

    if (e.button === 2) {
      if (uiState.buildType || uiState.trapType || uiState.castSpellId) {
        callbacks.onCancelBuild?.();
        return;
      }
      const wp = screenToWorld(camera, pt.x, pt.y);
      if (uiState.selectedIds.length > 0) {
        const order = resolveSmartOrderTarget(world, wp.x, wp.y);
        callbacks.onOrder?.(order);
      }
      return;
    }

    canvas.setPointerCapture?.(e.pointerId);
    activePointers.set(e.pointerId, { x: pt.x, y: pt.y, pointerType: e.pointerType });

    // Second touch finger initiates smooth 2-finger pinch-to-zoom + pan!
    if (e.pointerType === 'touch' && activePointers.size === 2) {
      isPinching = true;
      isPanning = false;
      isDraggingGhost = false;
      suppressTapUntilAllUp = true;
      if (uiState) uiState.dragBox = null;
      return;
    }

    if (activePointers.size > 2) return;

    activePointerId = e.pointerId;
    pointerButton = e.button;
    startScreen = pt;
    lastScreen = pt;
    lastMoveTs = performance.now();

    // On touch in build mode: dragging directly on the placement ghost repositions it cleanly
    if (e.pointerType === 'touch' && uiState.buildType && uiState.buildGhost) {
      const wp = screenToWorld(camera, pt.x, pt.y);
      const ghostHitR = Math.max(46, 48 / Math.max(0.65, camera.zoom));
      if (dist(wp.x, wp.y, uiState.buildGhost.x, uiState.buildGhost.y) <= ghostHitR) {
        isDraggingGhost = true;
        isPanning = false;
        return;
      }
    }

    const touchPan = e.pointerType === 'touch' && uiState.touchMode === 'pan';
    isPanning = e.button === 1 || keysDown.has('Space') || touchPan;
  });

  canvas.addEventListener('pointermove', e => {
    const { world, camera, uiState } = getState();
    if (!camera) return;
    const pt = getCanvasPos(e);

    if (e.pointerType !== 'touch') {
      uiState.lastInputType = 'mouse';
      uiState.hoverWorld = screenToWorld(camera, pt.x, pt.y);
    }

    // Handle active 2-finger pinch-zoom + 2-finger pan
    if (isPinching && activePointers.has(e.pointerId)) {
      const ids = [...activePointers.keys()];
      if (ids.length >= 2) {
        const idA = ids[0];
        const idB = ids[1];
        const prevA = activePointers.get(idA);
        const prevB = activePointers.get(idB);
        const nextEntry = { x: pt.x, y: pt.y, pointerType: e.pointerType };
        const currA = e.pointerId === idA ? nextEntry : prevA;
        const currB = e.pointerId === idB ? nextEntry : prevB;
        applyPinchTransform(camera, prevA, prevB, currA, currB);
        activePointers.set(e.pointerId, nextEntry);
      }
      return;
    }

    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: pt.x, y: pt.y, pointerType: e.pointerType });
    }

    if (activePointerId !== e.pointerId || !startScreen || !lastScreen) return;
    const dx = pt.x - lastScreen.x;
    const dy = pt.y - lastScreen.y;
    const now = performance.now();
    const dtMs = Math.max(4, now - lastMoveTs);
    lastScreen = pt;
    lastMoveTs = now;

    if (isDraggingGhost && uiState.buildGhost && world) {
      uiState.buildGhost.x = Math.max(
        32,
        Math.min(world.width - 32, uiState.buildGhost.x + dx / camera.zoom)
      );
      uiState.buildGhost.y = Math.max(
        32,
        Math.min(world.height - 32, uiState.buildGhost.y + dy / camera.zoom)
      );
      return;
    }

    if (isPanning) {
      camera.x -= dx / camera.zoom;
      camera.y -= dy / camera.zoom;
      clampCamera(camera);
      if (e.pointerType === 'touch') {
        const instVx = (-dx / camera.zoom) / (dtMs / 1000);
        const instVy = (-dy / camera.zoom) / (dtMs / 1000);
        inertiaVx = inertiaVx * 0.45 + instVx * 0.55;
        inertiaVy = inertiaVy * 0.45 + instVy * 0.55;
      }
      return;
    }

    if (pointerButton === 0 && !uiState.buildType) {
      const dragSlop = e.pointerType === 'touch' ? 12 : 8;
      if (Math.hypot(pt.x - startScreen.x, pt.y - startScreen.y) > dragSlop) {
        uiState.dragBox = { x1: startScreen.x, y1: startScreen.y, x2: pt.x, y2: pt.y };
      }
    }
  });

  canvas.addEventListener('pointerup', e => {
    const { world, camera, uiState } = getState();
    activePointers.delete(e.pointerId);

    if (isPinching) {
      if (activePointers.size < 2) {
        isPinching = false;
      }
      if (activePointers.size === 0) {
        resetPointerState();
      }
      return;
    }

    if (suppressTapUntilAllUp) {
      if (activePointers.size === 0) resetPointerState();
      return;
    }

    if (activePointerId !== e.pointerId) return;
    if (!world || !camera) {
      resetPointerState();
      return;
    }

    const pt = getCanvasPos(e);
    const movedDist = startScreen ? Math.hypot(pt.x - startScreen.x, pt.y - startScreen.y) : 0;
    const tapSlop = e.pointerType === 'touch' ? 15 : 10;

    // Discard stale inertia if finger paused before lifting
    if (performance.now() - lastMoveTs > 90 || movedDist < tapSlop) {
      inertiaVx = 0;
      inertiaVy = 0;
    } else {
      // Cap touch fling speed so panning feels smooth and controlled
      const maxSpd = 1200 / Math.max(0.65, camera.zoom);
      const spd = Math.hypot(inertiaVx, inertiaVy);
      if (spd > maxSpd) {
        inertiaVx = (inertiaVx / spd) * maxSpd;
        inertiaVy = (inertiaVy / spd) * maxSpd;
      }
    }

    if (pointerButton === 0) {
      if (isDraggingGhost) {
        // Short tap directly on the green ghost confirms placement; drag just repositions it!
        if (movedDist < tapSlop && uiState.buildType && uiState.buildGhost) {
          callbacks.onConfirmBuildGhost?.();
        }
      } else if (uiState.dragBox) {
        const p1 = screenToWorld(camera, uiState.dragBox.x1, uiState.dragBox.y1);
        const p2 = screenToWorld(camera, uiState.dragBox.x2, uiState.dragBox.y2);
        const ids = pickUnitsInBox(world, p1.x, p1.y, p2.x, p2.y);
        uiState.dragBox = null;
        callbacks.onSelectUnits?.(ids);
      } else if (movedDist < tapSlop) {
        const wp = screenToWorld(camera, pt.x, pt.y);

        // Touch in build mode: tapping grass moves the preview ghost there so player sees green/red before placing
        if (e.pointerType === 'touch' && uiState.buildType) {
          callbacks.onMoveBuildGhost?.(wp.x, wp.y);
          resetPointerState();
          return;
        }

        const touchBoost = e.pointerType === 'touch' ? getTouchBoost(camera) : 0;

        // Touch double-tap on a villager selects nearby villagers of the same role!
        if (e.pointerType === 'touch') {
          const hit = pickEntityAt(world, wp.x, wp.y, touchBoost);
          const now = performance.now();
          if (
            hit?.kind === 'villager' &&
            hit.entity.ageStage === 'adult' &&
            lastTap.villagerId === hit.entity.id &&
            now - lastTap.time < 360
          ) {
            const groupIds = pickNearbySameRole(world, hit.entity, 260);
            lastTap = { time: 0, villagerId: null };
            callbacks.onSelectUnits?.(groupIds.length ? groupIds : [hit.entity.id], true);
            resetPointerState();
            return;
          }
          lastTap = {
            time: now,
            villagerId: hit?.kind === 'villager' ? hit.entity.id : null,
          };
        }

        const decision = decideTapAction(world, uiState, wp.x, wp.y, e.pointerType, touchBoost);
        if (decision.action === 'cast_spell') {
          callbacks.onCastSpell?.(decision.spellId, decision.x, decision.y);
        } else if (decision.action === 'place_trap') {
          callbacks.onPlaceTrap?.(decision.trapType, decision.x, decision.y);
        } else if (decision.action === 'place') {
          callbacks.onPlaceBuilding?.(decision.buildType, decision.x, decision.y);
        } else if (decision.action === 'select_units') {
          callbacks.onSelectUnits?.(decision.ids);
        } else if (decision.action === 'select_building') {
          callbacks.onSelectBuilding?.(decision.buildingId);
        } else if (decision.action === 'order') {
          callbacks.onOrder?.(decision.order);
        } else {
          callbacks.onClearSelection?.();
        }
      }
    }

    resetPointerState();
  });

  canvas.addEventListener('pointercancel', e => {
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0 || activePointerId === e.pointerId) {
      inertiaVx = 0;
      inertiaVy = 0;
      resetPointerState();
    }
  });

  canvas.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'touch') {
      const { uiState } = getState();
      if (uiState) uiState.hoverWorld = null;
    }
  });

  canvas.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      const { camera } = getState();
      if (!camera) return;
      const pt = getCanvasPos(e);
      const before = screenToWorld(camera, pt.x, pt.y);
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      camera.zoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, camera.zoom * factor));
      camera.x = before.x - pt.x / camera.zoom;
      camera.y = before.y - pt.y / camera.zoom;
      clampCamera(camera);
    },
    { passive: false }
  );

  if (minimapCanvas) {
    minimapCanvas.addEventListener('pointerdown', e => {
      if (minimapPointerId !== null) return;
      minimapPointerId = e.pointerId;
      minimapCanvas.setPointerCapture?.(e.pointerId);
      jumpMinimap(e);
    });
    minimapCanvas.addEventListener('pointermove', e => {
      if (minimapPointerId === e.pointerId) jumpMinimap(e);
    });
    minimapCanvas.addEventListener('pointerup', e => {
      if (minimapPointerId === e.pointerId) minimapPointerId = null;
    });
    minimapCanvas.addEventListener('pointercancel', e => {
      if (minimapPointerId === e.pointerId) minimapPointerId = null;
    });
  }

  window.addEventListener('keydown', e => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.code === 'Escape' && callbacks.onEscapeOverlay?.()) return;
    if (shouldIgnoreHotkeys(document)) return;

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    keysDown.add(e.code);
    if (e.code === 'Escape') {
      callbacks.onCancelBuild?.();
      callbacks.onClearSelection?.();
    } else if (e.code === 'Digit1') {
      callbacks.onQuickSelectWarriors?.();
    } else if (e.code === 'Digit2') {
      callbacks.onQuickSelectIdle?.();
    } else if (e.code === 'Digit3') {
      callbacks.onCenterChief?.();
    } else if (e.code === 'Digit7') {
      callbacks.onCycleVillager?.(-1);
    } else if (e.code === 'Digit9') {
      callbacks.onCycleVillager?.(1);
    } else if (e.code === 'KeyM') {
      callbacks.onToggleMinimapModal?.();
    } else if (e.code === 'KeyB') {
      callbacks.onToggleBuildDrawer?.();
    } else if (e.code === 'KeyP') {
      callbacks.onTogglePause?.();
    }
  });

  window.addEventListener('keyup', e => {
    keysDown.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keysDown.clear();
    resetPointerState();
    minimapPointerId = null;
  });

  function updateKeyboardPan(dt) {
    if (typeof document !== 'undefined' && shouldIgnoreHotkeys(document)) return;
    const { camera } = getState();
    if (!camera) return;
    const panSpeed = 520 / camera.zoom;
    let moved = false;
    if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) {
      camera.x -= panSpeed * dt;
      moved = true;
    }
    if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) {
      camera.x += panSpeed * dt;
      moved = true;
    }
    if (keysDown.has('ArrowUp') || keysDown.has('KeyW')) {
      camera.y -= panSpeed * dt;
      moved = true;
    }
    if (keysDown.has('ArrowDown') || keysDown.has('KeyS')) {
      camera.y += panSpeed * dt;
      moved = true;
    }
    if (moved) clampCamera(camera);

    // Smooth touch pan momentum / inertia deceleration
    if (activePointers.size === 0 && (Math.abs(inertiaVx) > 8 || Math.abs(inertiaVy) > 8)) {
      camera.x += inertiaVx * dt;
      camera.y += inertiaVy * dt;
      clampCamera(camera);
      const decay = Math.exp(-7.5 * dt);
      inertiaVx *= decay;
      inertiaVy *= decay;
    } else if (activePointers.size === 0) {
      inertiaVx = 0;
      inertiaVy = 0;
    }
  }

  return { updateKeyboardPan };
}
