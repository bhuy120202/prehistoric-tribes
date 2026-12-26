import { SPELL_SPECS, TRAP_SPECS, UNIT_SPECS, VI_STRINGS } from './config/constants.js';
import { LEVELS, getLevelConfig } from './config/levels.js';
import { createWorld } from './engine/world.js';
import {
  applyCheatResources,
  applyCheatWeapons,
  cheatClearEnemies,
  cheatFinishAllBuildings,
  cheatFullRestoreTribe,
  cheatResetSpellCooldowns,
  cheatRevealMap,
  cheatUnlockAllLevels,
  spawnCheatVillagers,
} from './engine/cheats.js';
import {
  canPlaceBuilding,
  demolishBuilding,
  placeBuilding,
  placeTrap,
  setArmouryQueue,
  startUpgradeBuilding,
} from './engine/economy.js';
import { backToWork, callToArms, electChief, equipWeapon, issueOrder } from './engine/villagers.js';
import { castShamanSpell } from './engine/combat.js';
import {
  getSafeStorage,
  loadGameState,
  prepareLoadedWorld,
  saveGameState,
  stepWorld,
} from './engine/game.js';
import { createAudioEngine } from './audio/sfx.js';
import { loadHdAssets } from './render/hdAssets.js';
import {
  clampCamera,
  createCamera,
  createRenderer,
  minimapPointToWorld,
} from './render/renderer.js';
import { attachInputHandlers } from './ui/input.js';
import { createHud } from './ui/hud.js';
import {
  advanceTutorial,
  createTutorialState,
  dismissTutorial,
  evaluateTutorialEvent,
  loadTutorialDone,
  saveTutorialDone,
  startTutorial,
} from './ui/tutorial.js';

export function bootGame() {
  const canvas = document.getElementById('game-canvas');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const modalMinimapCanvas = document.getElementById('modal-minimap-canvas');
  if (!canvas || !minimapCanvas) return;

  const sfx = createAudioEngine();
  loadHdAssets();
  const renderer = createRenderer(canvas, minimapCanvas, modalMinimapCanvas);

  let world = null;
  let camera = null;
  let progress = { unlockedLevels: ['level_1'], bestSandboxDay: 0 };
  let viewCssW = 800;
  let viewCssH = 600;
  let cycleCursor = -1;

  const isCoarsePointer =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches || navigator.maxTouchPoints > 0);

  const uiState = {
    selectedIds: [],
    selectedBuildingId: null,
    buildType: null,
    buildGhost: null,
    trapType: null,
    castSpellId: null,
    demolishConfirmId: null,
    buildDrawerOpen: false,
    minimapOpen: false,
    phoneFrame: false,
    hoverWorld: null,
    dragBox: null,
    muted: false,
    touchMode: 'pan',
    lastInputType: isCoarsePointer ? 'touch' : 'mouse',
    tutorial: createTutorialState(loadTutorialDone(getSafeStorage())),
  };
  let pausedBeforeHelp = false;

  function notifyTutorial(eventType, payload = {}) {
    if (!uiState.tutorial?.active) return;
    const res = evaluateTutorialEvent(uiState.tutorial, eventType, {
      ...payload,
      camera,
    });
    if (!res.changed) return;
    sfx.play(res.finished ? 'craft' : 'click');
    haptic(res.finished ? 20 : 12);
    if (res.finished) {
      saveTutorialDone(getSafeStorage(), true);
      hud.showToast('🎉 Tuyệt vời! Bạn đã nắm vững mọi thao tác!', 'success');
    } else if (res.completedStep) {
      hud.showToast(`✅ Xong: ${res.completedStep.title}`, 'success');
    }
    if (world) hud.update(world, uiState);
  }

  function haptic(ms = 10) {
    if (uiState.lastInputType === 'touch' && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(ms);
      } catch {
        // ignore unsupported vibrate errors
      }
    }
  }

  function findNearbyBuildSpot(type, cx, cy) {
    if (!world) return { x: cx, y: cy };
    if (canPlaceBuilding(world, type, cx, cy).ok) return { x: Math.round(cx), y: Math.round(cy) };
    // Spiral search outward around screen center so the mobile ghost opens on a valid green spot if nearby!
    for (let r = 36; r <= 180; r += 36) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const tx = Math.round(cx + Math.cos(a) * r);
        const ty = Math.round(cy + Math.sin(a) * r);
        if (canPlaceBuilding(world, type, tx, ty).ok) {
          return { x: tx, y: ty };
        }
      }
    }
    return { x: Math.round(cx), y: Math.round(cy) };
  }

  function centerOnPoint(x, y) {
    if (!camera) return;
    camera.x = x - camera.viewWidth / (2 * camera.zoom);
    camera.y = y - camera.viewHeight / (2 * camera.zoom);
    clampCamera(camera);
  }

  function centerOnChief() {
    if (!world || !camera) return;
    const chief = world.buildings.find(b => b.type === 'chief_hut') || world.playerSpawn;
    centerOnPoint(chief.x, chief.y);
  }

  function persist(silent = true) {
    if (!world) return;
    if (world.isSandbox && world.day > (progress.bestSandboxDay || 0)) {
      progress.bestSandboxDay = world.day;
    }
    const ok = saveGameState(getSafeStorage(), world, progress);
    if (!silent && ok) hud.showToast(VI_STRINGS.toasts.saved, 'success');
  }

  function startWorldInstance(instance, showEndIfEnded = false) {
    world = instance;
    if (world.status === 'playing') {
      world.paused = false;
    }
    uiState.selectedIds = [];
    uiState.selectedBuildingId = null;
    uiState.buildType = null;
    uiState.buildGhost = null;
    uiState.trapType = null;
    uiState.castSpellId = null;
    uiState.demolishConfirmId = null;
    uiState.buildDrawerOpen = false;
    uiState.minimapOpen = false;
    cycleCursor = -1;
    camera = createCamera(viewCssW, viewCssH, world.width, world.height);
    if (viewCssW <= 540) {
      camera.zoom = 0.85;
    }
    centerOnChief();
    hud.hideMenu();
    if (showEndIfEnded && world.status !== 'playing') {
      hud.showEndModal(world, world.status);
    } else {
      hud.hideEndModal();
    }
    hud.update(world, uiState);
    persist(true);
  }

  function startLevel(levelId) {
    sfx.unlock();
    sfx.play('click');
    const lvlCfg = getLevelConfig(levelId);
    startWorldInstance(createWorld(levelId));
    if (lvlCfg?.introDialogue?.length) {
      world.paused = true;
      hud.openStoryModal(lvlCfg);
    } else if (levelId === 'level_1' && !uiState.tutorial.completed) {
      startTutorial(uiState.tutorial, camera, false);
    }
    hud.update(world, uiState);
    hud.showToast(`Bắt đầu ${world.levelNameVi}!`, 'info');
  }

  function assignNearestBuilder(building) {
    const candidates = world.villagers
      .filter(v => v.ageStage === 'adult' && v.hp > 0 && v.role === 'worker' && v.state === 'idle')
      .sort((a, b) => Math.hypot(a.x - building.x, a.y - building.y) - Math.hypot(b.x - building.x, b.y - building.y));
    const chosen =
      candidates[0] ||
      world.villagers.find(v => uiState.selectedIds.includes(v.id) && v.ageStage === 'adult');
    if (chosen) {
      issueOrder(world, [chosen.id], { kind: 'build', targetId: building.id });
    }
  }

  function cycleVillager(delta) {
    if (!world) return;
    const adults = world.villagers.filter(v => v.ageStage === 'adult' && v.hp > 0);
    if (adults.length === 0) return;
    cycleCursor = (cycleCursor + delta + adults.length) % adults.length;
    const v = adults[cycleCursor];
    uiState.selectedIds = [v.id];
    uiState.selectedBuildingId = null;
    uiState.buildType = null;
    uiState.buildGhost = null;
    centerOnPoint(v.x, v.y);
    sfx.play('click');
    notifyTutorial('select_units', { count: 1 });
    hud.update(world, uiState);
  }

  function toggleMinimapModal(force) {
    if (!world) return;
    uiState.minimapOpen = typeof force === 'boolean' ? force : !uiState.minimapOpen;
    if (uiState.minimapOpen) {
      uiState.buildDrawerOpen = false;
      notifyTutorial('open_minimap');
    }
    sfx.play('click');
    hud.update(world, uiState);
  }

  function toggleBuildDrawer(force) {
    if (!world) return;
    uiState.buildDrawerOpen = typeof force === 'boolean' ? force : !uiState.buildDrawerOpen;
    if (uiState.buildDrawerOpen) {
      uiState.minimapOpen = false;
      notifyTutorial('open_build_drawer');
    }
    sfx.play('click');
    hud.update(world, uiState);
  }

  function openMainMenu() {
    if (world) {
      world.paused = true;
      persist(true);
    }
    const saved = loadGameState(getSafeStorage());
    const resumable = Boolean(saved?.world && saved.world.status === 'playing');
    uiState.buildDrawerOpen = false;
    uiState.minimapOpen = false;
    hud.hideEndModal();
    hud.showMenu(progress, resumable);
  }

  const hud = createHud(document, {
    onStartLevel: startLevel,
    onContinueSave() {
      sfx.unlock();
      const loaded = loadGameState(getSafeStorage());
      const prepped = prepareLoadedWorld(loaded);
      if (prepped?.world) {
        progress = prepped.progress;
        startWorldInstance(prepped.world, prepped.shouldShowEndModal);
        if (prepped.resumable) {
          hud.showToast('Đã khôi phục tiến trình chơi gần nhất!', 'success');
        }
      } else {
        startLevel('level_1');
      }
    },
    onReplayLevel() {
      if (world) startLevel(world.levelId);
    },
    onNextLevel() {
      if (!world) return;
      const idx = LEVELS.findIndex(l => l.id === world.levelId);
      if (idx >= 0 && idx + 1 < LEVELS.length) {
        startLevel(LEVELS[idx + 1].id);
      }
    },
    onOpenMenu: openMainMenu,
    onTogglePause() {
      if (!world) return;
      world.paused = !world.paused;
      sfx.play('click');
      if (world.paused) persist(true);
      hud.update(world, uiState);
    },
    onCycleSpeed() {
      if (!world) return;
      world.speed = world.speed === 1 ? 2 : world.speed === 2 ? 3 : 1;
      sfx.play('click');
      hud.update(world, uiState);
    },
    onToggleMute() {
      uiState.muted = !uiState.muted;
      sfx.setMuted(uiState.muted);
      hud.update(world, uiState);
    },
    onOpenHelp() {
      sfx.play('click');
      pausedBeforeHelp = Boolean(world?.paused);
      if (world && world.status === 'playing' && !world.paused) {
        world.paused = true;
      }
      const tab = uiState.lastInputType === 'touch' || viewCssW <= 720 ? 'touch' : 'pc';
      hud.openHelpModal(tab);
      if (world) hud.update(world, uiState);
    },
    onCloseHelp() {
      sfx.play('click');
      hud.closeHelpModal();
      const menuOpen = !document.getElementById('menu-overlay')?.classList.contains('hidden');
      if (world && world.status === 'playing' && !menuOpen && !pausedBeforeHelp) {
        world.paused = false;
      }
      if (world) hud.update(world, uiState);
    },
    onOpenCheat() {
      if (!world) world = createWorld('level_1');
      sfx.play('click');
      world.paused = true;
      hud.openCheatModal(world);
    },
    onCloseCheat() {
      sfx.play('click');
      hud.closeCheatModal();
      const menuOpen = !document.getElementById('menu-overlay')?.classList.contains('hidden');
      if (menuOpen) {
        const saved = loadGameState(getSafeStorage());
        const resumable = Boolean(saved?.world && saved.world.status === 'playing');
        hud.showMenu(progress, resumable);
      }
      if (world) hud.update(world, uiState);
    },
    onCheatResumeGame() {
      sfx.unlock();
      sfx.play('click');
      hud.closeCheatModal();
      hud.hideMenu();
      if (!world) world = createWorld('level_1');
      if (world.status === 'playing') {
        world.paused = false;
      }
      persist(true);
      hud.update(world, uiState);
    },
    onCheatResources(values, mode) {
      if (!world) return;
      const res = applyCheatResources(world, values, mode);
      if (res.changed === 0) {
        hud.syncCheatModal(world, '⚠️ Chưa có số tài nguyên hợp lệ nào được nhập.');
        return;
      }
      sfx.play('craft');
      haptic(14);
      const msg =
        mode === 'set'
          ? '⚡ Đã đặt số lượng tài nguyên mới!'
          : '⚡ Đã cộng thêm tài nguyên vào kho!';
      persist(true);
      hud.update(world, uiState);
      hud.syncCheatModal(world, msg);
      hud.showToast(msg, 'success');
    },
    onCheatSpawnVillagers(opts) {
      if (!world) return;
      const res = spawnCheatVillagers(world, opts);
      if (res.spawned === 0) {
        hud.syncCheatModal(world, '⚠️ Hãy nhập số lượng người từ 1 đến 50.');
        return;
      }
      sfx.play('craft');
      haptic(16);
      const label =
        opts.ageStage === 'baby'
          ? 'Em Bé'
          : UNIT_SPECS[opts.role]?.nameVi || 'Dân Làng';
      const starTxt = opts.ageStage !== 'baby' && Number(opts.starLevel) > 0 ? ` (${opts.starLevel}★)` : '';
      const msg = `⚡ Đã gọi thêm ${res.spawned} ${label}${starTxt} quanh Lều Tù Trưởng!`;
      persist(true);
      hud.update(world, uiState);
      hud.syncCheatModal(world, msg);
      hud.showToast(msg, 'success');
    },
    onCheatWeapons(values, mode) {
      if (!world) return;
      const res = applyCheatWeapons(world, values, mode);
      if (res.changed === 0) {
        hud.syncCheatModal(world, '⚠️ Chưa có số vũ khí hợp lệ nào được nhập.');
        return;
      }
      sfx.play('craft');
      haptic(14);
      const msg =
        mode === 'set'
          ? '⚡ Đã đặt lại số lượng vũ khí trong kho!'
          : '⚡ Đã cộng thêm vũ khí vào kho!';
      persist(true);
      hud.update(world, uiState);
      hud.syncCheatModal(world, msg);
      hud.showToast(msg, 'success');
    },
    onCheatAction(action) {
      if (!world) return;
      let msg = '';
      if (action === 'reveal') {
        cheatRevealMap(world);
        msg = '🗺️ Đã mở toàn bộ sương mù bản đồ!';
      } else if (action === 'finish_buildings') {
        const n = cheatFinishAllBuildings(world);
        msg = n > 0 ? `🏗️ Đã hoàn thiện / nâng cấp / sửa xong ${n} công trình!` : '🏗️ Mọi công trình đã hoàn thiện sẵn!';
      } else if (action === 'restore_tribe') {
        const n = cheatFullRestoreTribe(world);
        msg = `❤️ Đã hồi đầy máu, năng lượng, no bụng & vui vẻ cho ${n} dân!`;
      } else if (action === 'reset_spells') {
        cheatResetSpellCooldowns(world);
        msg = '🔮 Đã hồi ngay toàn bộ phép Shaman!';
      } else if (action === 'unlock_levels') {
        progress = cheatUnlockAllLevels(progress);
        msg = '🔓 Đã mở khoá toàn bộ 5 màn chiến dịch!';
        persist(true);
        hud.showMenu(progress, Boolean(world && world.status === 'playing'));
      } else if (action === 'clear_enemies') {
        const n = cheatClearEnemies(world);
        msg = n > 0 ? `💀 Đã xoá ${n} quân địch trên bản đồ!` : '💀 Hiện không có quân địch nào trên bản đồ!';
      }
      if (!msg) return;
      sfx.play('craft');
      haptic(15);
      persist(true);
      hud.update(world, uiState);
      hud.syncCheatModal(world, msg);
      hud.showToast(msg, 'success');
    },
    onStartTutorial() {
      sfx.unlock();
      sfx.play('click');
      hud.closeHelpModal();
      const menuOpen = !document.getElementById('menu-overlay')?.classList.contains('hidden');
      if (menuOpen || !world || world.status !== 'playing') {
        startWorldInstance(createWorld('level_1'));
      } else {
        world.paused = false;
      }
      startTutorial(uiState.tutorial, camera, true);
      hud.update(world, uiState);
      hud.showToast('🎓 Bắt đầu 6 bước thực hành thao tác!', 'info');
    },
    onTutorialNext() {
      sfx.play('click');
      haptic(10);
      const res = advanceTutorial(uiState.tutorial, camera);
      if (res.finished) {
        saveTutorialDone(getSafeStorage(), true);
        hud.showToast('🎉 Đã hoàn thành bộ hướng dẫn thao tác!', 'success');
      }
      if (world) hud.update(world, uiState);
    },
    onTutorialSkip() {
      sfx.play('click');
      dismissTutorial(uiState.tutorial);
      saveTutorialDone(getSafeStorage(), true);
      hud.showToast('Đã ẩn hướng dẫn — bấm nút ? trên thanh trên để xem lại bất cứ lúc nào!', 'info');
      if (world) hud.update(world, uiState);
    },
    onCloseStory() {
      sfx.play('click');
      hud.closeStoryModal();
      if (world && world.status === 'playing') {
        world.paused = false;
        if (world.levelId === 'level_1' && !uiState.tutorial.completed) {
          startTutorial(uiState.tutorial, camera, false);
        }
        hud.update(world, uiState);
      }
    },
    onOpenRoster() {
      if (!world) return;
      sfx.play('click');
      hud.openRosterModal(world);
    },
    onJumpToVillager(villagerId) {
      if (!world) return;
      const v = world.villagers.find(item => item.id === villagerId);
      if (!v) return;
      uiState.selectedIds = [v.id];
      uiState.selectedBuildingId = null;
      uiState.buildType = null;
      uiState.buildGhost = null;
      uiState.trapType = null;
      uiState.castSpellId = null;
      centerOnPoint(v.x, v.y);
      sfx.play('click');
      notifyTutorial('select_units', { count: 1 });
      hud.update(world, uiState);
    },
    onToggleCallToArms() {
      if (!world) return;
      sfx.play('click');
      haptic(16);
      if (world.callToArmsActive) {
        const n = backToWork(world);
        hud.showToast(`⚒️ Đã giải tán ${n} dân trở lại làm việc!`, 'info');
      } else {
        const n = callToArms(world);
        hud.showToast(`📯 HIỆU TRIỆU! ${n} dân cầm vũ khí bảo vệ bộ lạc!`, 'warn');
      }
      hud.update(world, uiState);
    },
    onElectChief(villagerId) {
      if (!world) return;
      if (electChief(world, villagerId)) {
        sfx.play('craft');
        haptic(18);
        hud.showToast('👑 Đã bầu Tù Trưởng mới cho bộ lạc!', 'success');
        hud.update(world, uiState);
      }
    },
    onUpgradeBuilding(buildingId) {
      if (!world) return;
      const res = startUpgradeBuilding(world, buildingId);
      if (!res.ok) {
        const reasonVi = VI_STRINGS.reasons[res.reason] || res.reason;
        hud.showToast(`Chưa thể nâng cấp: ${reasonVi}`, 'warn');
        return;
      }
      sfx.play('click');
      haptic(15);
      assignNearestBuilder(res.building);
      hud.showToast('⬆️ Đã khởi công nâng cấp Lv.2 — cử thợ ra hoàn thiện!', 'info');
      hud.update(world, uiState);
    },
    onRepairBuilding(buildingId) {
      if (!world) return;
      const b = world.buildings.find(item => item.id === buildingId);
      if (!b) return;
      assignNearestBuilder(b);
      sfx.play('click');
      hud.showToast('🔧 Đã cử thợ đi sửa công trình!', 'info');
    },
    onDemolishBuilding(buildingId) {
      if (!world) return;
      if (uiState.demolishConfirmId !== buildingId) {
        uiState.demolishConfirmId = buildingId;
        hud.update(world, uiState);
        return;
      }
      const res = demolishBuilding(world, buildingId);
      uiState.demolishConfirmId = null;
      if (res.ok) {
        uiState.selectedBuildingId = null;
        sfx.play('click');
        hud.showToast(`🗑️ Đã phá bỏ công trình (+${res.refundWood} Gỗ, +${res.refundStone} Đá)!`, 'info');
        hud.update(world, uiState);
      }
    },
    onSelectTrap(trapType) {
      sfx.play('click');
      uiState.trapType = uiState.trapType === trapType ? null : trapType;
      uiState.buildType = null;
      uiState.buildGhost = null;
      uiState.castSpellId = null;
      uiState.buildDrawerOpen = false;
      hud.update(world, uiState);
    },
    onSelectSpell(spellId) {
      sfx.play('click');
      uiState.castSpellId = uiState.castSpellId === spellId ? null : spellId;
      uiState.buildType = null;
      uiState.buildGhost = null;
      uiState.trapType = null;
      uiState.buildDrawerOpen = false;
      hud.update(world, uiState);
    },
    onDiscoParty(buildingId) {
      if (!world) return;
      const targets =
        uiState.selectedIds.length > 0
          ? uiState.selectedIds
          : world.villagers
              .filter(v => v.ageStage === 'adult' && v.state === 'idle' && v.mood < 90)
              .slice(0, 4)
              .map(v => v.id);
      if (targets.length === 0) {
        hud.showToast('Chọn dân hoặc đợi dân rảnh để mở tiệc Disco!', 'info');
        return;
      }
      issueOrder(world, targets, { kind: 'dance', targetId: buildingId });
      sfx.play('click');
      hud.showToast(`🪩 ${targets.length} dân đang tới Sàn Disco quẩy hết mình!`, 'love');
    },
    onManualSave() {
      sfx.play('click');
      persist(false);
    },
    onTogglePhoneFrame() {
      uiState.phoneFrame = !uiState.phoneFrame;
      document.body.classList.toggle('phone-frame', uiState.phoneFrame);
      sfx.play('click');
      handleResize();
      if (world) hud.update(world, uiState);
    },
    onToggleBuildDrawer: () => toggleBuildDrawer(),
    onCloseBuildDrawer: () => toggleBuildDrawer(false),
    onToggleMinimapModal: toggleMinimapModal,
    onCycleVillager: cycleVillager,
    onSoftRight() {
      if (uiState.minimapOpen) {
        toggleMinimapModal(false);
      } else if (uiState.buildDrawerOpen) {
        toggleBuildDrawer(false);
      } else if (uiState.castSpellId || uiState.trapType || uiState.buildType) {
        uiState.buildType = null;
        uiState.buildGhost = null;
        uiState.trapType = null;
        uiState.castSpellId = null;
        if (world) hud.update(world, uiState);
      } else if (uiState.selectedIds.length > 0 || uiState.selectedBuildingId) {
        uiState.selectedIds = [];
        uiState.selectedBuildingId = null;
        uiState.demolishConfirmId = null;
        if (world) hud.update(world, uiState);
      } else {
        openMainMenu();
      }
    },
    onShowTribeMoodToast() {
      if (!world) return;
      const adults = world.villagers.filter(v => v.ageStage === 'adult');
      const avg = adults.length ? Math.round(adults.reduce((s, v) => s + v.mood, 0) / adults.length) : 75;
      const msg =
        avg >= 62
          ? `Bộ lạc đang rất vui (${avg}%) — dễ sinh em bé!`
          : avg >= 38
            ? `Bộ lạc bình thường (${avg}%) — nhớ nấu ăn & xây lều nghỉ!`
            : `Bộ lạc đang đói/mệt (${avg}%) — hãy nấu thêm đồ ăn chín ngay!`;
      hud.showToast(msg, avg >= 62 ? 'love' : 'warn');
    },
    onZoom(factor) {
      if (!camera) return;
      const cx = camera.x + camera.viewWidth / (2 * camera.zoom);
      const cy = camera.y + camera.viewHeight / (2 * camera.zoom);
      camera.zoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, camera.zoom * factor));
      camera.x = cx - camera.viewWidth / (2 * camera.zoom);
      camera.y = cy - camera.viewHeight / (2 * camera.zoom);
      clampCamera(camera);
    },
    onToggleTouchMode() {
      uiState.touchMode = uiState.touchMode === 'pan' ? 'select' : 'pan';
      hud.update(world, uiState);
    },
    onSelectBuild(type) {
      sfx.unlock();
      sfx.play('click');
      haptic(10);
      const nextType = uiState.buildType === type ? null : type;
      uiState.buildType = nextType;
      uiState.buildDrawerOpen = false;
      uiState.selectedBuildingId = null;
      if (nextType && (uiState.lastInputType === 'touch' || viewCssW <= 720) && camera && world) {
        const cx = camera.x + camera.viewWidth / (2 * camera.zoom);
        const cy = camera.y + camera.viewHeight / (2 * camera.zoom);
        uiState.buildGhost = findNearbyBuildSpot(nextType, cx, cy);
      } else {
        uiState.buildGhost = null;
      }
      if (nextType) notifyTutorial('select_build');
      hud.update(world, uiState);
    },
    onConfirmBuild() {
      if (!world || !uiState.buildType || !uiState.buildGhost) return;
      const { x, y } = uiState.buildGhost;
      const res = placeBuilding(world, uiState.buildType, x, y);
      if (!res.ok) {
        haptic(25);
        const reasonVi = VI_STRINGS.reasons[res.reason] || res.reason;
        hud.showToast(`${VI_STRINGS.toasts.cantPlace} ${reasonVi}`, 'warn');
        return;
      }
      sfx.play('click');
      haptic(18);
      renderer.pushTapMarker(x, y, 'build');
      uiState.buildType = null;
      uiState.buildGhost = null;
      assignNearestBuilder(res.building);
      notifyTutorial('place_building');
      hud.update(world, uiState);
    },
    onCancelBuild() {
      uiState.buildType = null;
      uiState.buildGhost = null;
      uiState.trapType = null;
      uiState.castSpellId = null;
      if (world) hud.update(world, uiState);
    },
    onEquipSelected(role) {
      if (!world) return;
      let count = 0;
      for (const id of uiState.selectedIds) {
        if (equipWeapon(world, id, role)) count += 1;
      }
      if (count > 0) sfx.play('craft');
      hud.update(world, uiState);
    },
    onRestSelected() {
      if (!world || uiState.selectedIds.length === 0) return;
      issueOrder(world, uiState.selectedIds, { kind: 'rest' });
      sfx.play('click');
    },
    onClearSelection() {
      uiState.selectedIds = [];
      uiState.selectedBuildingId = null;
      if (world) hud.update(world, uiState);
    },
    onArmouryQueue(buildingId, weaponType) {
      if (!world) return;
      setArmouryQueue(world, buildingId, weaponType);
      sfx.play('click');
      hud.update(world, uiState);
    },
    onQuickSelectWarriors() {
      if (!world) return;
      const ids = world.villagers
        .filter(v => v.ageStage === 'adult' && (v.role === 'club' || v.role === 'spear'))
        .map(v => v.id);
      if (ids.length === 0) {
        hud.showToast('Chưa có chiến binh — bấm nút Xanh lá xây Xưởng Vũ Khí & trang bị Chùy/Giáo!', 'info');
        return;
      }
      uiState.selectedIds = ids;
      uiState.selectedBuildingId = null;
      uiState.buildType = null;
      uiState.buildGhost = null;
      sfx.play('click');
      notifyTutorial('select_units', { count: ids.length });
      hud.update(world, uiState);
    },
    onQuickSelectIdle() {
      if (!world) return;
      const idle = world.villagers.find(v => v.ageStage === 'adult' && v.state === 'idle');
      if (!idle) {
        hud.showToast('Tất cả dân làng đang bận làm việc!', 'info');
        return;
      }
      uiState.selectedIds = [idle.id];
      uiState.selectedBuildingId = null;
      uiState.buildType = null;
      uiState.buildGhost = null;
      centerOnPoint(idle.x, idle.y);
      sfx.play('click');
      notifyTutorial('select_units', { count: 1 });
      hud.update(world, uiState);
    },
    onCenterChief: centerOnChief,
  });

  // Click/tap inside the full-screen parchment minimap jumps camera & closes modal
  if (modalMinimapCanvas) {
    modalMinimapCanvas.addEventListener('pointerdown', e => {
      if (!world || !camera) return;
      const rect = modalMinimapCanvas.getBoundingClientRect();
      const pt = minimapPointToWorld(
        e.clientX - rect.left,
        e.clientY - rect.top,
        rect.width,
        rect.height,
        world
      );
      centerOnPoint(pt.x, pt.y);
      toggleMinimapModal(false);
    });
  }

  const input = attachInputHandlers(
    canvas,
    minimapCanvas,
    () => ({ world, camera, uiState }),
    {
      onFirstInteraction: () => sfx.unlock(),
      onSelectUnits(ids, isGroupSelect = false) {
        uiState.selectedIds = ids;
        uiState.selectedBuildingId = null;
        uiState.buildDrawerOpen = false;
        if (ids.length > 0) {
          sfx.play('click');
          haptic(isGroupSelect ? 18 : 10);
          if (isGroupSelect && ids.length > 1) {
            hud.showToast(`Đã chọn nhanh nhóm ${ids.length} người!`, 'info');
          }
          notifyTutorial('select_units', { count: ids.length });
        }
        hud.update(world, uiState);
      },
      onSelectBuilding(id) {
        uiState.selectedIds = [];
        uiState.selectedBuildingId = id;
        uiState.demolishConfirmId = null;
        uiState.buildDrawerOpen = false;
        sfx.play('click');
        haptic(10);
        hud.update(world, uiState);
      },
      onClearSelection() {
        uiState.selectedIds = [];
        uiState.selectedBuildingId = null;
        uiState.demolishConfirmId = null;
        uiState.buildDrawerOpen = false;
        if (world) hud.update(world, uiState);
      },
      onCancelBuild() {
        uiState.buildType = null;
        uiState.buildGhost = null;
        uiState.trapType = null;
        uiState.castSpellId = null;
        uiState.buildDrawerOpen = false;
        if (world) hud.update(world, uiState);
      },
      onPlaceTrap(trapType, wx, wy) {
        if (!world) return;
        const res = placeTrap(world, trapType, wx, wy);
        if (!res.ok) {
          haptic(25);
          const reasonVi = VI_STRINGS.reasons[res.reason] || res.reason;
          hud.showToast(`Không thể đặt bẫy: ${reasonVi}`, 'warn');
          return;
        }
        sfx.play('click');
        haptic(16);
        renderer.pushTapMarker(wx, wy, 'build');
        const tr = TRAP_SPECS[trapType];
        hud.showToast(`🪤 Đã gài ${tr?.nameVi || 'Bẫy'} thành công!`, 'success');
        uiState.trapType = null;
        hud.update(world, uiState);
      },
      onCastSpell(spellId, wx, wy) {
        if (!world) return;
        const res = castShamanSpell(world, spellId, wx, wy);
        if (!res.ok) {
          const msg = res.reason === 'cooldown' ? 'Phép đang hồi chiêu!' : 'Cần nâng Đền Pháp Sư lên Lv.2!';
          hud.showToast(msg, 'warn');
          return;
        }
        sfx.play('craft');
        haptic(20);
        const sp = SPELL_SPECS[spellId];
        hud.showToast(`${sp?.icon || '🔮'} Đã niệm phép ${sp?.nameVi || ''}!`, 'love');
        uiState.castSpellId = null;
        hud.update(world, uiState);
      },
      onMoveBuildGhost(wx, wy) {
        if (!world || !uiState.buildType) return;
        uiState.buildGhost = {
          x: Math.max(32, Math.min(world.width - 32, Math.round(wx))),
          y: Math.max(32, Math.min(world.height - 32, Math.round(wy))),
        };
        haptic(8);
        hud.update(world, uiState);
      },
      onConfirmBuildGhost() {
        if (!world || !uiState.buildType || !uiState.buildGhost) return;
        const { x, y } = uiState.buildGhost;
        const res = placeBuilding(world, uiState.buildType, x, y);
        if (!res.ok) {
          haptic(25);
          const reasonVi = VI_STRINGS.reasons[res.reason] || res.reason;
          hud.showToast(`${VI_STRINGS.toasts.cantPlace} ${reasonVi}`, 'warn');
          return;
        }
        sfx.play('click');
        haptic(18);
        renderer.pushTapMarker(x, y, 'build');
        uiState.buildType = null;
        uiState.buildGhost = null;
        assignNearestBuilder(res.building);
        notifyTutorial('place_building');
        hud.update(world, uiState);
      },
      onEscapeOverlay() {
        if (uiState.minimapOpen) {
          toggleMinimapModal(false);
          return true;
        }
        return false;
      },
      onPlaceBuilding(type, wx, wy) {
        if (!world) return;
        const res = placeBuilding(world, type, wx, wy);
        if (!res.ok) {
          haptic(25);
          const reasonVi = VI_STRINGS.reasons[res.reason] || res.reason;
          hud.showToast(`${VI_STRINGS.toasts.cantPlace} ${reasonVi}`, 'warn');
          return;
        }
        sfx.play('click');
        haptic(18);
        renderer.pushTapMarker(wx, wy, 'build');
        uiState.buildType = null;
        uiState.buildGhost = null;
        assignNearestBuilder(res.building);
        notifyTutorial('place_building');
        hud.update(world, uiState);
      },
      onOrder(order) {
        if (!world || uiState.selectedIds.length === 0) return;
        issueOrder(world, uiState.selectedIds, order);
        sfx.play('click');
        haptic(12);
        if (order && Number.isFinite(order.x) && Number.isFinite(order.y)) {
          renderer.pushTapMarker(order.x, order.y, order.kind);
        }
        notifyTutorial('issue_order');
      },
      onQuickSelectWarriors() {
        document.getElementById('btn-select-warriors')?.click();
      },
      onQuickSelectIdle() {
        document.getElementById('btn-select-idle')?.click();
      },
      onCenterChief: centerOnChief,
      onCycleVillager: cycleVillager,
      onToggleMinimapModal: () => toggleMinimapModal(),
      onToggleBuildDrawer: () => toggleBuildDrawer(),
      onTogglePause() {
        document.getElementById('btn-pause')?.click();
      },
    }
  );

  function handleResize() {
    const stage = document.getElementById('stage-wrap');
    const w = Math.max(1, Math.floor(stage ? stage.clientWidth : window.innerWidth));
    const h = Math.max(1, Math.floor(stage ? stage.clientHeight : window.innerHeight - 140));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    viewCssW = w;
    viewCssH = h;
    renderer.resize(w, h, dpr);
    if (camera) {
      camera.viewWidth = w;
      camera.viewHeight = h;
      clampCamera(camera);
    }
  }
  window.addEventListener('resize', handleResize);
  const stageWrap = document.getElementById('stage-wrap');
  if (stageWrap && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(handleResize);
    ro.observe(stageWrap);
  }
  handleResize();

  // Check existing save on startup
  const existing = loadGameState(getSafeStorage());
  if (existing?.progress) {
    progress = existing.progress;
  }
  const hasResumableSave = Boolean(existing?.world && existing.world.status === 'playing');
  world = existing?.world || createWorld('level_1');
  world.paused = true;
  camera = createCamera(viewCssW, viewCssH, world.width, world.height);
  centerOnChief();
  hud.update(world, uiState);
  hud.showMenu(progress, hasResumableSave);

  let lastTs = performance.now();
  let hudAccum = 0;
  let saveAccum = 0;

  function processEvents() {
    if (!world || world.events.length === 0) return;
    const batch = world.events.splice(0, world.events.length);
    sfx.handleWorldEvents(batch);
    renderer.pushVisualEvents(batch);

    for (const evt of batch) {
      if (evt.type === 'baby_born') hud.showToast(VI_STRINGS.toasts.babyBorn, 'love');
      else if (evt.type === 'baby_grown') hud.showToast(VI_STRINGS.toasts.babyGrown, 'success');
      else if (evt.type === 'raid_warning') hud.showToast(VI_STRINGS.toasts.raidWarning, 'warn');
      else if (evt.type === 'raid_started') hud.showToast(VI_STRINGS.toasts.raidStarted, 'danger');
      else if (evt.type === 'building_completed') {
        hud.showToast(`${VI_STRINGS.toasts.buildingDone} ${evt.nameVi}`, 'success');
      } else if (evt.type === 'building_upgraded') {
        hud.showToast(`${VI_STRINGS.toasts.buildingUpgraded} ${evt.nameVi}`, 'success');
      } else if (evt.type === 'chief_died') {
        hud.showToast(VI_STRINGS.toasts.chiefDied, 'danger');
      } else if (evt.type === 'tiger_warning') {
        hud.showToast(VI_STRINGS.toasts.tigerWarning, 'warn');
      } else if (evt.type === 'scout_trained') {
        hud.showToast(`🕵️ ${evt.name} đã trở thành Trinh Sát PIA (nấp rừng tàng hình)!`, 'success');
      } else if (evt.type === 'camp_cleared_bonus') {
        hud.showToast(VI_STRINGS.toasts.campClearedSandbox, 'success');
      } else if (evt.type === 'victory') {
        const campaignCount = LEVELS.filter(l => !l.isSandbox).length;
        const idx = LEVELS.findIndex(l => l.id === world.levelId);
        if (idx >= 0 && idx + 1 < campaignCount) {
          const nextId = LEVELS[idx + 1].id;
          if (!progress.unlockedLevels.includes(nextId)) {
            progress.unlockedLevels.push(nextId);
          }
        }
        persist(true);
        hud.showEndModal(world, 'victory');
      } else if (evt.type === 'defeat') {
        persist(true);
        hud.showEndModal(world, 'defeat');
      }
    }
  }

  function frame(ts) {
    const realDt = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    input.updateKeyboardPan(realDt);
    if (uiState.tutorial?.active && camera && world && !world.paused) {
      notifyTutorial('camera_move', { camera });
    }

    if (world && !world.paused && world.status === 'playing') {
      const steps = Math.max(1, Math.min(3, Math.round(world.speed || 1)));
      for (let i = 0; i < steps; i++) {
        stepWorld(world, realDt);
      }
      uiState.selectedIds = uiState.selectedIds.filter(id => world.villagers.some(v => v.id === id));
      if (uiState.selectedBuildingId && !world.buildings.some(b => b.id === uiState.selectedBuildingId)) {
        uiState.selectedBuildingId = null;
      }
      processEvents();

      saveAccum += realDt;
      if (saveAccum >= 15) {
        saveAccum = 0;
        persist(true);
      }
    }

    hudAccum += realDt;
    if (world && hudAccum >= 0.15) {
      hudAccum = 0;
      hud.update(world, uiState);
    }

    if (world && camera) {
      renderer.render(world, camera, uiState, realDt);
    }
    requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && world && world.status === 'playing') {
      persist(true);
    }
  });

  requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootGame);
  } else {
    bootGame();
  }
}
