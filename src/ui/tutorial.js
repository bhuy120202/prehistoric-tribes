export const TUTORIAL_STORAGE_KEY = 'prehistoric_tribes_tutorial_done_v1';

export const TUTORIAL_STEPS = [
  {
    id: 'pan_zoom',
    icon: '🖐️',
    title: 'Lướt & phóng to bản đồ',
    touchHint: 'Vuốt 1 ngón để lướt bản đồ, hoặc chụm/mở 2 ngón để phóng to thu nhỏ.',
    mouseHint: 'Dùng WASD / mũi tên (hoặc kéo chuột giữa) để lướt bản đồ, cuộn chuột để zoom.',
    highlightId: null,
  },
  {
    id: 'select_unit',
    icon: '👆',
    title: 'Chọn dân làng',
    touchHint: 'Chạm vào 1 người dân (chạm đúp chọn cả nhóm, hoặc bấm nút ▶ 9 bên dưới).',
    mouseHint: 'Click trái vào 1 dân làng hoặc kéo khung chọn nhóm (hoặc bấm phím 7 / 9).',
    highlightId: 'btn-sc-next',
  },
  {
    id: 'issue_order',
    icon: '🌲',
    title: 'Ra lệnh làm việc',
    touchHint: 'Chạm vào cây, đá, bụi quả, hồ cá hoặc bãi đất để ra lệnh cho dân đang chọn.',
    mouseHint: 'Click phải vào cây, đá, bụi quả, hồ cá hoặc bãi đất để ra lệnh cho dân.',
    highlightId: null,
  },
  {
    id: 'open_build',
    icon: '🟢',
    title: 'Mở bảng Xây dựng',
    touchHint: 'Bấm nút Xanh lá góc dưới trái để mở danh sách công trình bộ lạc.',
    mouseHint: 'Bấm nút Xanh lá góc dưới trái (hoặc phím B) để mở bảng Xây dựng.',
    highlightId: 'btn-soft-left',
  },
  {
    id: 'place_building',
    icon: '🏗️',
    title: 'Đặt xây công trình',
    touchHint: 'Chọn 1 công trình (vd: Lều Dân), kéo bóng tới chỗ xanh rồi bấm ✅ Đặt xây.',
    mouseHint: 'Chọn 1 công trình (vd: Lều Dân) rồi click vào vùng cỏ xanh để đặt móng.',
    highlightId: null,
  },
  {
    id: 'open_map',
    icon: '🗺️',
    title: 'Mở Bản đồ da thú',
    touchHint: 'Bấm nút 3-Bản đồ ở thanh dưới để xem toàn cảnh và chạm nhảy tới trại địch.',
    mouseHint: 'Bấm nút 3-Bản đồ (hoặc phím M) để xem bản đồ toàn cảnh và trại địch.',
    highlightId: 'btn-sc-map',
  },
];

export function loadTutorialDone(storage) {
  if (!storage || typeof storage.getItem !== 'function') return false;
  try {
    return storage.getItem(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveTutorialDone(storage, done = true) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(TUTORIAL_STORAGE_KEY, done ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

export function createTutorialState(alreadyDone = false) {
  return {
    active: false,
    completed: Boolean(alreadyDone),
    stepIndex: 0,
    startCam: null,
  };
}

export function getCurrentTutorialStep(state) {
  if (!state?.active) return null;
  return TUTORIAL_STEPS[state.stepIndex] || null;
}

export function startTutorial(state, camera = null, force = false) {
  if (!state) return false;
  if (!force && state.completed) return false;
  state.active = true;
  state.stepIndex = 0;
  state.startCam = camera
    ? { x: Number(camera.x) || 0, y: Number(camera.y) || 0, zoom: Number(camera.zoom) || 1 }
    : null;
  return true;
}

export function dismissTutorial(state) {
  if (!state) return;
  state.active = false;
  state.completed = true;
}

export function advanceTutorial(state, camera = null) {
  if (!state?.active) return { finished: false, step: null };
  state.stepIndex += 1;
  if (state.stepIndex >= TUTORIAL_STEPS.length) {
    state.active = false;
    state.completed = true;
    return { finished: true, step: null };
  }
  state.startCam = camera
    ? { x: Number(camera.x) || 0, y: Number(camera.y) || 0, zoom: Number(camera.zoom) || 1 }
    : state.startCam;
  return { finished: false, step: TUTORIAL_STEPS[state.stepIndex] };
}

export function evaluateTutorialEvent(state, eventType, payload = {}) {
  const step = getCurrentTutorialStep(state);
  if (!step) return { changed: false, completedStep: null, finished: false, nextStep: null };

  let matched = false;

  if (step.id === 'pan_zoom' && eventType === 'camera_move') {
    const cam = payload.camera;
    if (cam) {
      if (!state.startCam) {
        state.startCam = { x: cam.x, y: cam.y, zoom: cam.zoom };
      } else {
        const moved = Math.hypot(cam.x - state.startCam.x, cam.y - state.startCam.y);
        const zoomed = Math.abs(cam.zoom - state.startCam.zoom);
        if (moved >= 42 || zoomed >= 0.08) {
          matched = true;
        }
      }
    }
  } else if (step.id === 'select_unit' && eventType === 'select_units') {
    matched = (payload.count || 0) > 0;
  } else if (step.id === 'issue_order' && eventType === 'issue_order') {
    matched = true;
  } else if (
    step.id === 'open_build' &&
    (eventType === 'open_build_drawer' || eventType === 'select_build')
  ) {
    matched = true;
  } else if (step.id === 'place_building' && eventType === 'place_building') {
    matched = true;
  } else if (step.id === 'open_map' && eventType === 'open_minimap') {
    matched = true;
  }

  if (!matched) {
    return { changed: false, completedStep: null, finished: false, nextStep: step };
  }

  const res = advanceTutorial(state, payload.camera || null);
  return {
    changed: true,
    completedStep: step,
    finished: res.finished,
    nextStep: res.step,
  };
}
