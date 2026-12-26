import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TUTORIAL_STEPS,
  TUTORIAL_STORAGE_KEY,
  advanceTutorial,
  createTutorialState,
  dismissTutorial,
  evaluateTutorialEvent,
  getCurrentTutorialStep,
  loadTutorialDone,
  saveTutorialDone,
  startTutorial,
} from '../src/ui/tutorial.js';

test('TUTORIAL_STEPS provides 6 localized steps with both touch and mouse guidance', () => {
  assert.equal(TUTORIAL_STEPS.length, 6);
  for (const step of TUTORIAL_STEPS) {
    assert.ok(step.id && step.icon && step.title);
    assert.ok(step.touchHint.length > 10, `step ${step.id} missing touchHint`);
    assert.ok(step.mouseHint.length > 10, `step ${step.id} missing mouseHint`);
  }
});

test('interactive tutorial advances automatically through all 6 gameplay actions', () => {
  const state = createTutorialState(false);
  const cam = { x: 200, y: 200, zoom: 1.0 };

  assert.equal(startTutorial(state, cam, false), true);
  assert.equal(getCurrentTutorialStep(state)?.id, 'pan_zoom');

  // Tiny camera jitter should NOT complete pan_zoom
  let res = evaluateTutorialEvent(state, 'camera_move', { camera: { x: 210, y: 205, zoom: 1.0 } });
  assert.equal(res.changed, false);

  // Real pan (> 42px) completes pan_zoom -> select_unit
  res = evaluateTutorialEvent(state, 'camera_move', { camera: { x: 280, y: 200, zoom: 1.0 } });
  assert.equal(res.changed, true);
  assert.equal(res.completedStep.id, 'pan_zoom');
  assert.equal(getCurrentTutorialStep(state)?.id, 'select_unit');

  // Empty selection does not advance select_unit
  res = evaluateTutorialEvent(state, 'select_units', { count: 0 });
  assert.equal(res.changed, false);

  // Selecting a villager advances to issue_order
  res = evaluateTutorialEvent(state, 'select_units', { count: 1 });
  assert.equal(res.changed, true);
  assert.equal(getCurrentTutorialStep(state)?.id, 'issue_order');

  // Issuing an order advances to open_build
  res = evaluateTutorialEvent(state, 'issue_order');
  assert.equal(res.changed, true);
  assert.equal(getCurrentTutorialStep(state)?.id, 'open_build');

  // Opening build drawer advances to place_building
  res = evaluateTutorialEvent(state, 'open_build_drawer');
  assert.equal(res.changed, true);
  assert.equal(getCurrentTutorialStep(state)?.id, 'place_building');

  // Placing building advances to open_map
  res = evaluateTutorialEvent(state, 'place_building');
  assert.equal(res.changed, true);
  assert.equal(getCurrentTutorialStep(state)?.id, 'open_map');

  // Opening minimap finishes tutorial and marks completed
  res = evaluateTutorialEvent(state, 'open_minimap');
  assert.equal(res.changed, true);
  assert.equal(res.finished, true);
  assert.equal(state.active, false);
  assert.equal(state.completed, true);
  assert.equal(getCurrentTutorialStep(state), null);
});

test('tutorial respects completed flag unless forced, supports skip/manual next, and handles storage safely', () => {
  const state = createTutorialState(true);
  assert.equal(startTutorial(state, null, false), false);
  assert.equal(startTutorial(state, null, true), true);
  assert.equal(state.stepIndex, 0);

  advanceTutorial(state);
  assert.equal(state.stepIndex, 1);

  dismissTutorial(state);
  assert.equal(state.active, false);
  assert.equal(state.completed, true);

  const mem = new Map();
  const mockStorage = {
    getItem: k => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };
  assert.equal(loadTutorialDone(mockStorage), false);
  assert.equal(saveTutorialDone(mockStorage, true), true);
  assert.equal(mem.get(TUTORIAL_STORAGE_KEY), '1');
  assert.equal(loadTutorialDone(mockStorage), true);

  const brokenStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceeded');
    },
  };
  assert.equal(loadTutorialDone(brokenStorage), false);
  assert.equal(saveTutorialDone(brokenStorage, true), false);
});
