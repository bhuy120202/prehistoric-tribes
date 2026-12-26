import {
  BUILDING_SPECS,
  SPELL_SPECS,
  TRAP_SPECS,
  UNIT_SPECS,
  VI_STRINGS,
  WEAPON_SPECS,
} from '../config/constants.js';
import { LEVELS } from '../config/levels.js';
import {
  canPlaceBuilding,
  canUpgradeBuilding,
  getPopulationStats,
  getStorageCaps,
} from '../engine/economy.js';
import { getBestSkill, getChief } from '../engine/villagers.js';
import { getHdSpriteUrl } from '../render/hdAssets.js';
import { getSpriteAtlas } from '../render/pixelArt.js';
import { TUTORIAL_STEPS, getCurrentTutorialStep } from './tutorial.js';

const BUILDING_BADGE_EMOJI = {
  range: '🎯',
  disco: '🪩',
  sanctuary: '🔮',
  tower: '🗼',
  pia: '🕵️',
  nursery: '🍼',
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getInspectorStructureKey(world, uiState) {
  if (!world) return 'none';
  if (uiState.castSpellId) return `spell:${uiState.castSpellId}`;
  if (uiState.trapType) return `trap:${uiState.trapType}`;
  if (uiState.buildType) {
    return `build:${uiState.buildType}:${uiState.buildGhost ? 'ghost' : 'mouse'}`;
  }
  if (uiState.selectedIds.length === 1) {
    const v = world.villagers.find(item => item.id === uiState.selectedIds[0]);
    const hasChief = Boolean(getChief(world));
    if (v) return `v:${v.id}:${v.ageStage}:${v.role}:${v.isChief ? 1 : 0}:${hasChief ? 1 : 0}`;
  }
  if (uiState.selectedIds.length > 1) {
    return `multi:${uiState.selectedIds.length}`;
  }
  if (uiState.selectedBuildingId) {
    const b = world.buildings.find(item => item.id === uiState.selectedBuildingId);
    if (b) {
      const damaged = b.hp < b.maxHp ? 1 : 0;
      const demConfirm = uiState.demolishConfirmId === b.id ? 1 : 0;
      return `b:${b.id}:${b.type}:${b.completed ? 1 : 0}:${b.level || 1}:${b.upgrading ? 1 : 0}:${damaged}:${demConfirm}`;
    }
  }
  return `empty:${world.levelId}:${world.levelNameVi}`;
}

export function createHud(doc, callbacks) {
  const el = id => doc.getElementById(id);
  const atlas = getSpriteAtlas();

  const setImg = (id, key) => {
    const node = el(id);
    if (node && atlas.hudIconUrls[key]) node.src = atlas.hudIconUrls[key];
  };
  setImg('ico-pop', 'pop');
  setImg('ico-food', 'food');
  setImg('ico-wood', 'wood');
  setImg('ico-stone', 'stone');
  setImg('ico-weapons', 'weapons');
  setImg('ico-smiley', 'smiley_happy');
  setImg('ico-soft-green', 'soft_green');
  setImg('ico-soft-red', 'soft_red');
  setImg('ico-map', 'map');

  const resWood = el('res-wood');
  const resStone = el('res-stone');
  const resBones = el('res-bones');
  const resRawSub = el('res-raw-sub');
  const resCooked = el('res-cooked');
  const resPop = el('res-pop');
  const resWeapons = el('res-weapons');
  const statFood = el('stat-food');
  const statWeapons = el('stat-weapons');
  const dayLabel = el('day-label');
  const waveLabel = el('wave-label');
  const objectiveBanner = el('objective-banner');
  const buildDrawer = el('build-drawer');
  const buildBar = el('build-bar');
  const trapBar = el('trap-bar');
  const tabBuildings = el('tab-drawer-buildings');
  const tabTraps = el('tab-drawer-traps');
  const inspector = el('inspector-panel');
  const toastContainer = el('toast-container');
  const menuOverlay = el('menu-overlay');
  const minimapOverlay = el('minimap-overlay');
  const rosterModal = el('roster-modal');
  const rosterList = el('roster-list');
  const storyModal = el('story-modal');
  const storyTitle = el('story-title');
  const storyLines = el('story-lines');
  const levelGrid = el('level-grid');
  const continueBtn = el('btn-continue');
  const helpModal = el('help-modal');
  const cheatModal = el('cheat-modal');
  const cheatLiveSummary = el('cheat-live-summary');
  const cheatFeedback = el('cheat-feedback');
  const cheatPopRole = el('cheat-pop-role');
  const cheatPopStars = el('cheat-pop-stars');
  const endOverlay = el('end-overlay');
  const endTitle = el('end-title');
  const endSubtitle = el('end-subtitle');
  const endStats = el('end-stats');
  const btnNextLevel = el('btn-next-level');
  const btnPause = el('btn-pause');
  const btnSpeed = el('btn-speed');
  const btnMute = el('btn-mute');
  const btnHelp = el('btn-help');
  const btnCallArms = el('btn-call-arms');
  const btnTouchMode = el('btn-touch-mode');
  const btnFrameMode = el('btn-frame-mode');
  const softRightLabel = el('soft-right-label');
  const smileyImg = el('ico-smiley');
  const smileyBtn = el('tribe-smiley');
  const tutorialCoach = el('tutorial-coach');
  const coachStepBadge = el('coach-step-badge');
  const coachDots = el('coach-dots');
  const coachIcon = el('coach-icon');
  const coachTitle = el('coach-title');
  const coachHint = el('coach-hint');
  const coachNext = el('coach-next');
  const helpTabs = Array.from(doc.querySelectorAll?.('.help-tab') || []);
  const helpPanes = Array.from(doc.querySelectorAll?.('.help-pane') || []);

  function setActiveHelpTab(tabName) {
    for (const btn of helpTabs) {
      const isMatch = btn.dataset.helpTab === tabName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    }
    for (const pane of helpPanes) {
      pane.classList.toggle('hidden', pane.dataset.helpPane !== tabName);
    }
  }

  for (const btn of helpTabs) {
    btn.addEventListener('click', () => setActiveHelpTab(btn.dataset.helpTab));
  }

  function setDrawerTab(tab) {
    const showTraps = tab === 'traps';
    tabBuildings?.classList.toggle('active', !showTraps);
    tabTraps?.classList.toggle('active', showTraps);
    buildBar?.classList.toggle('hidden', showTraps);
    trapBar?.classList.toggle('hidden', !showTraps);
  }
  tabBuildings?.addEventListener('click', () => setDrawerTab('buildings'));
  tabTraps?.addEventListener('click', () => setDrawerTab('traps'));

  function openHelpModal(defaultTab = 'touch') {
    setActiveHelpTab(defaultTab);
    helpModal?.classList.remove('hidden');
  }

  function closeHelpModal() {
    helpModal?.classList.add('hidden');
  }

  function openStoryModal(level) {
    if (!storyModal || !level?.introDialogue?.length) return;
    if (storyTitle) storyTitle.textContent = `🏕️ ${level.nameVi}`;
    if (storyLines) {
      storyLines.innerHTML = level.introDialogue
        .map(
          line => `
          <div class="story-line">
            <span class="story-ico">${escapeHtml(line.icon)}</span>
            <div>
              <strong>${escapeHtml(line.speaker)}:</strong>
              <span>${escapeHtml(line.text)}</span>
            </div>
          </div>`
        )
        .join('');
    }
    storyModal.classList.remove('hidden');
  }

  function closeStoryModal() {
    storyModal?.classList.add('hidden');
  }

  function openRosterModal(world) {
    if (!rosterModal || !rosterList || !world) return;
    rosterList.innerHTML = '';
    const sorted = [...world.villagers].sort((a, b) => (b.isChief ? 1 : 0) - (a.isChief ? 1 : 0));
    for (const v of sorted) {
      const roleName = v.ageStage === 'baby' ? 'Em Bé' : UNIT_SPECS[v.role]?.nameVi || 'Dân Làng';
      const best = getBestSkill(v);
      const bestVi = VI_STRINGS.skills[best.key] || best.key;
      const row = doc.createElement('button');
      row.className = `roster-row ${v.isChief ? 'chief' : ''}`;
      row.innerHTML = `
        <div class="roster-main">
          <strong>${v.isChief ? '👑 ' : ''}${escapeHtml(v.name)} (${v.gender === 'M' ? '♂' : '♀'}) — ${escapeHtml(roleName)}</strong>
          <span>❤️ ${Math.ceil(v.hp)}/${v.maxHp} • 🍖 ${Math.round(v.hunger)}% • ☺ ${Math.round(v.mood)}% • ⭐ ${escapeHtml(bestVi)} Lv.${best.level}</span>
        </div>
        <span class="roster-go">Đi tới ▶</span>
      `;
      row.addEventListener('click', () => {
        rosterModal.classList.add('hidden');
        callbacks.onJumpToVillager?.(v.id);
      });
      rosterList.appendChild(row);
    }
    rosterModal.classList.remove('hidden');
  }

  function closeRosterModal() {
    rosterModal?.classList.add('hidden');
  }

  function syncCheatModal(world, feedbackMsg = '') {
    if (!world) return;
    const pop = getPopulationStats(world);
    const totalWeapons = Object.values(world.weapons || {}).reduce((s, n) => s + (n || 0), 0);
    if (cheatLiveSummary) {
      cheatLiveSummary.textContent = `📍 ${world.levelNameVi} • 👥 ${pop.current}/${pop.cap} dân • ⚔️ ${totalWeapons} vũ khí • 💀 ${world.enemies?.length || 0} địch`;
    }
    const setCur = (id, val) => {
      const node = el(id);
      if (node) node.textContent = String(val);
    };
    setCur('cheat-cur-wood', Math.floor(world.resources.wood || 0));
    setCur('cheat-cur-stone', Math.floor(world.resources.stone || 0));
    setCur('cheat-cur-cookedFood', Math.floor(world.resources.cookedFood || 0));
    setCur('cheat-cur-rawFood', Math.floor(world.resources.rawFood || 0));
    setCur('cheat-cur-bones', Math.floor(world.resources.bones || 0));
    setCur('cheat-cur-pop', `${pop.current}/${pop.cap}`);
    for (const key of Object.keys(WEAPON_SPECS)) {
      setCur(`cheat-cur-${key}`, Math.floor(world.weapons?.[key] || 0));
    }
    if (cheatFeedback) {
      if (feedbackMsg) {
        cheatFeedback.textContent = feedbackMsg;
        cheatFeedback.classList.remove('hidden');
      } else {
        cheatFeedback.classList.add('hidden');
      }
    }
  }

  function openCheatModal(world) {
    syncCheatModal(world, '');
    cheatModal?.classList.remove('hidden');
  }

  function closeCheatModal() {
    cheatModal?.classList.add('hidden');
  }

  function readCheatResources() {
    return {
      wood: el('cheat-res-wood')?.value ?? '',
      stone: el('cheat-res-stone')?.value ?? '',
      cookedFood: el('cheat-res-cookedFood')?.value ?? '',
      rawFood: el('cheat-res-rawFood')?.value ?? '',
      bones: el('cheat-res-bones')?.value ?? '',
    };
  }

  function readCheatWeapons() {
    const out = {};
    for (const key of Object.keys(WEAPON_SPECS)) {
      out[key] = el(`cheat-wpn-${key}`)?.value ?? '';
    }
    return out;
  }

  cheatPopRole?.addEventListener('change', () => {
    if (cheatPopStars) {
      cheatPopStars.disabled = cheatPopRole.value === 'baby';
    }
  });

  btnPause?.addEventListener('click', () => callbacks.onTogglePause?.());
  btnSpeed?.addEventListener('click', () => callbacks.onCycleSpeed?.());
  btnMute?.addEventListener('click', () => callbacks.onToggleMute?.());
  btnHelp?.addEventListener('click', () => callbacks.onOpenHelp?.());
  el('btn-save')?.addEventListener('click', () => callbacks.onManualSave?.());
  btnFrameMode?.addEventListener('click', () => callbacks.onTogglePhoneFrame?.());
  el('btn-zoom-in')?.addEventListener('click', () => callbacks.onZoom?.(1.18));
  el('btn-zoom-out')?.addEventListener('click', () => callbacks.onZoom?.(0.84));
  btnCallArms?.addEventListener('click', () => callbacks.onToggleCallToArms?.());
  el('btn-roster')?.addEventListener('click', () => callbacks.onOpenRoster?.());
  el('btn-select-warriors')?.addEventListener('click', () => callbacks.onQuickSelectWarriors?.());
  el('btn-select-idle')?.addEventListener('click', () => callbacks.onQuickSelectIdle?.());
  el('btn-center-chief')?.addEventListener('click', () => callbacks.onCenterChief?.());
  btnTouchMode?.addEventListener('click', () => callbacks.onToggleTouchMode?.());

  el('btn-soft-left')?.addEventListener('click', () => callbacks.onToggleBuildDrawer?.());
  el('btn-close-build')?.addEventListener('click', () => callbacks.onCloseBuildDrawer?.());
  el('btn-soft-right')?.addEventListener('click', () => callbacks.onSoftRight?.());
  el('btn-sc-info')?.addEventListener('click', () => {
    objectiveBanner?.classList.toggle('hidden');
  });
  objectiveBanner?.addEventListener('click', () => {
    objectiveBanner.classList.toggle('expanded');
  });
  el('btn-sc-prev')?.addEventListener('click', () => callbacks.onCycleVillager?.(-1));
  el('btn-sc-next')?.addEventListener('click', () => callbacks.onCycleVillager?.(1));
  el('btn-sc-map')?.addEventListener('click', () => callbacks.onToggleMinimapModal?.());
  el('btn-close-minimap')?.addEventListener('click', () => callbacks.onToggleMinimapModal?.(false));
  smileyBtn?.addEventListener('click', () => callbacks.onShowTribeMoodToast?.());

  el('btn-open-help')?.addEventListener('click', () => callbacks.onOpenHelp?.());
  el('btn-open-cheat')?.addEventListener('click', () => callbacks.onOpenCheat?.());
  el('btn-close-cheat')?.addEventListener('click', () => callbacks.onCloseCheat?.());
  el('btn-close-cheat-x')?.addEventListener('click', () => callbacks.onCloseCheat?.());
  el('btn-cheat-play')?.addEventListener('click', () => callbacks.onCheatResumeGame?.());
  el('btn-cheat-res-add')?.addEventListener('click', () => callbacks.onCheatResources?.(readCheatResources(), 'add'));
  el('btn-cheat-res-set')?.addEventListener('click', () => callbacks.onCheatResources?.(readCheatResources(), 'set'));
  el('btn-cheat-res-500')?.addEventListener('click', () =>
    callbacks.onCheatResources?.({ wood: 500, stone: 500, cookedFood: 500, rawFood: 500, bones: 500 }, 'add')
  );
  el('btn-cheat-spawn')?.addEventListener('click', () => {
    const rawRole = cheatPopRole?.value || 'worker';
    const isBaby = rawRole === 'baby';
    callbacks.onCheatSpawnVillagers?.({
      count: el('cheat-pop-count')?.value ?? '1',
      role: isBaby ? 'worker' : rawRole,
      ageStage: isBaby ? 'baby' : 'adult',
      starLevel: isBaby ? 0 : cheatPopStars?.value ?? '0',
      gender: el('cheat-pop-gender')?.value || 'auto',
    });
  });
  el('btn-cheat-wpn-add')?.addEventListener('click', () => callbacks.onCheatWeapons?.(readCheatWeapons(), 'add'));
  el('btn-cheat-wpn-set')?.addEventListener('click', () => callbacks.onCheatWeapons?.(readCheatWeapons(), 'set'));
  el('btn-cheat-wpn-20')?.addEventListener('click', () =>
    callbacks.onCheatWeapons?.(
      { club: 20, stone_throw: 20, spear: 20, stone_axe: 20, bone_mace: 20, tomahawk: 20 },
      'add'
    )
  );
  el('btn-cheat-reveal')?.addEventListener('click', () => callbacks.onCheatAction?.('reveal'));
  el('btn-cheat-finish-bld')?.addEventListener('click', () => callbacks.onCheatAction?.('finish_buildings'));
  el('btn-cheat-restore')?.addEventListener('click', () => callbacks.onCheatAction?.('restore_tribe'));
  el('btn-cheat-spells')?.addEventListener('click', () => callbacks.onCheatAction?.('reset_spells'));
  el('btn-cheat-unlock-levels')?.addEventListener('click', () => callbacks.onCheatAction?.('unlock_levels'));
  el('btn-cheat-clear-enemies')?.addEventListener('click', () => callbacks.onCheatAction?.('clear_enemies'));
  cheatModal?.addEventListener('click', e => {
    if (e.target === cheatModal) callbacks.onCloseCheat?.();
  });
  el('btn-close-help')?.addEventListener('click', () => callbacks.onCloseHelp?.());
  el('btn-close-help-x')?.addEventListener('click', () => callbacks.onCloseHelp?.());
  el('btn-close-roster')?.addEventListener('click', closeRosterModal);
  el('btn-close-story')?.addEventListener('click', () => callbacks.onCloseStory?.());
  el('btn-start-tutorial')?.addEventListener('click', () => callbacks.onStartTutorial?.());
  el('coach-next')?.addEventListener('click', () => callbacks.onTutorialNext?.());
  el('coach-skip')?.addEventListener('click', () => callbacks.onTutorialSkip?.());
  el('coach-open-guide')?.addEventListener('click', () => callbacks.onOpenHelp?.());
  helpModal?.addEventListener('click', e => {
    if (e.target === helpModal) callbacks.onCloseHelp?.();
  });
  rosterModal?.addEventListener('click', e => {
    if (e.target === rosterModal) closeRosterModal();
  });
  doc.addEventListener?.('keydown', e => {
    if (e.key === 'Escape') {
      if (cheatModal && !cheatModal.classList.contains('hidden')) callbacks.onCloseCheat?.();
      else if (helpModal && !helpModal.classList.contains('hidden')) callbacks.onCloseHelp?.();
      else if (rosterModal && !rosterModal.classList.contains('hidden')) closeRosterModal();
      else if (storyModal && !storyModal.classList.contains('hidden')) callbacks.onCloseStory?.();
    }
  });
  continueBtn?.addEventListener('click', () => callbacks.onContinueSave?.());
  el('btn-replay')?.addEventListener('click', () => callbacks.onReplayLevel?.());
  el('btn-end-menu')?.addEventListener('click', () => callbacks.onOpenMenu?.());
  btnNextLevel?.addEventListener('click', () => callbacks.onNextLevel?.());

  // Populate ALL 11 constructible buildings in Build Drawer!
  const buildButtons = new Map();
  if (buildBar) {
    const buildTypes = [
      'hut',
      'store',
      'kitchen',
      'armoury',
      'gym',
      'range',
      'disco',
      'sanctuary',
      'tower',
      'pia',
      'nursery',
    ];
    for (const type of buildTypes) {
      const spec = BUILDING_SPECS[type];
      const sprite = atlas.buildings[type];
      const fallbackUrl = sprite?.canvas ? sprite.canvas.toDataURL() : '';
      const hdUrl = getHdSpriteUrl(type);
      const badgeEmoji = BUILDING_BADGE_EMOJI[type];
      const btn = doc.createElement('button');
      btn.className = 'build-btn';
      btn.title = spec.descVi;
      const thumbHtml = hdUrl || fallbackUrl
        ? `<img class="b-thumb" src="${escapeHtml(hdUrl || fallbackUrl)}" alt="${escapeHtml(spec.nameVi)}" />`
        : `<div class="b-thumb-emoji">${escapeHtml(badgeEmoji || '🏠')}</div>`;
      btn.innerHTML = `
        ${thumbHtml}
        <span class="b-name">${escapeHtml(spec.nameVi)}</span>
        <span class="b-cost">Gỗ ${spec.cost.wood} • Đá ${spec.cost.stone}</span>
      `;
      const thumbImg = btn.querySelector('.b-thumb');
      if (thumbImg && fallbackUrl && hdUrl) {
        thumbImg.addEventListener('error', () => {
          if (thumbImg.src !== fallbackUrl) thumbImg.src = fallbackUrl;
        });
      }
      btn.addEventListener('click', () => callbacks.onSelectBuild?.(type));
      buildBar.appendChild(btn);
      buildButtons.set(type, btn);
    }
  }

  // Populate 3 Defensive Traps in Trap Tab!
  const trapButtons = new Map();
  if (trapBar) {
    for (const [trapType, spec] of Object.entries(TRAP_SPECS)) {
      const btn = doc.createElement('button');
      btn.className = 'build-btn';
      btn.title = spec.descVi;
      btn.innerHTML = `
        <div class="b-thumb-emoji">${escapeHtml(spec.icon)}</div>
        <span class="b-name">${escapeHtml(spec.nameVi)}</span>
        <span class="b-cost">Gỗ ${spec.cost.wood} • Đá ${spec.cost.stone} • ${spec.cost.bones}🦴</span>
      `;
      btn.addEventListener('click', () => callbacks.onSelectTrap?.(trapType));
      trapBar.appendChild(btn);
      trapButtons.set(trapType, btn);
    }
  }

  let lastStructureKey = '';
  let lastHighlightId = null;
  let lastCoachKey = '';

  function renderTutorialCoach(uiState) {
    if (!tutorialCoach) return;
    const overlayBlocking = Boolean(
      (menuOverlay && !menuOverlay.classList.contains('hidden')) ||
        (endOverlay && !endOverlay.classList.contains('hidden')) ||
        (storyModal && !storyModal.classList.contains('hidden')) ||
        (helpModal && !helpModal.classList.contains('hidden')) ||
        (rosterModal && !rosterModal.classList.contains('hidden')) ||
        (cheatModal && !cheatModal.classList.contains('hidden'))
    );
    const step = overlayBlocking ? null : getCurrentTutorialStep(uiState.tutorial);

    const nextHighlightId = step?.highlightId || null;
    if (lastHighlightId && lastHighlightId !== nextHighlightId) {
      el(lastHighlightId)?.classList.remove('coach-highlight');
    }
    if (nextHighlightId) {
      el(nextHighlightId)?.classList.add('coach-highlight');
    }
    lastHighlightId = nextHighlightId;

    if (!step) {
      tutorialCoach.classList.add('hidden');
      lastCoachKey = '';
      return;
    }

    tutorialCoach.classList.remove('hidden');
    const mode = uiState.lastInputType === 'touch' ? 'touch' : 'mouse';
    const coachKey = `${uiState.tutorial.stepIndex}:${mode}`;
    if (coachKey === lastCoachKey) return;
    lastCoachKey = coachKey;

    const idx = uiState.tutorial.stepIndex;
    if (coachStepBadge) {
      coachStepBadge.textContent = `Hướng dẫn ${idx + 1}/${TUTORIAL_STEPS.length}`;
    }
    if (coachDots) {
      coachDots.innerHTML = TUTORIAL_STEPS.map((_, i) => {
        const cls = i < idx ? 'dot done' : i === idx ? 'dot current' : 'dot';
        return `<span class="${cls}"></span>`;
      }).join('');
    }
    if (coachIcon) coachIcon.textContent = step.icon;
    if (coachTitle) coachTitle.textContent = step.title;
    if (coachHint) coachHint.textContent = mode === 'touch' ? step.touchHint : step.mouseHint;
    if (coachNext) {
      coachNext.textContent = idx === TUTORIAL_STEPS.length - 1 ? 'Hoàn tất ✓' : 'Tiếp ▶';
    }
  }

  function renderInspector(world, uiState) {
    if (!inspector) return;

    const structureKey = getInspectorStructureKey(world, uiState);
    const needsRebuild = structureKey !== lastStructureKey;

    if (uiState.castSpellId) {
      const sp = SPELL_SPECS[uiState.castSpellId];
      if (!sp) return;
      if (needsRebuild) {
        lastStructureKey = structureKey;
        inspector.innerHTML = `
          <div class="insp-title">🔮 Niệm phép: ${escapeHtml(sp.icon)} ${escapeHtml(sp.nameVi)} (Chạm vị trí trên map)</div>
          <div class="insp-desc">${escapeHtml(sp.descVi)}</div>
          <div class="insp-actions">
            <button id="insp-cancel-build" class="act-btn danger">✕ Hủy phép</button>
          </div>
        `;
        el('insp-cancel-build')?.addEventListener('click', () => callbacks.onCancelBuild?.());
      }
      return;
    }

    if (uiState.trapType) {
      const tr = TRAP_SPECS[uiState.trapType];
      if (!tr) return;
      if (needsRebuild) {
        lastStructureKey = structureKey;
        inspector.innerHTML = `
          <div class="insp-title">🪤 Đặt bẫy: ${escapeHtml(tr.icon)} ${escapeHtml(tr.nameVi)} (Chạm đất trống để gài)</div>
          <div class="insp-desc">${escapeHtml(tr.descVi)}</div>
          <div class="insp-actions">
            <button id="insp-cancel-build" class="act-btn danger">✕ Hủy đặt bẫy</button>
          </div>
        `;
        el('insp-cancel-build')?.addEventListener('click', () => callbacks.onCancelBuild?.());
      }
      return;
    }

    if (uiState.buildType) {
      const spec = BUILDING_SPECS[uiState.buildType];
      if (!spec) return;
      if (uiState.buildGhost) {
        if (needsRebuild) {
          lastStructureKey = structureKey;
          inspector.innerHTML = `
            <div class="insp-title">Đặt xây: ${escapeHtml(spec.nameVi)}</div>
            <div class="insp-desc" id="insp-build-hint"></div>
            <div class="insp-actions">
              <button id="insp-confirm-build" class="act-btn confirm">✅ Đặt xây</button>
              <button id="insp-cancel-build" class="act-btn danger">✕ Hủy</button>
            </div>
          `;
          el('insp-confirm-build')?.addEventListener('click', () => callbacks.onConfirmBuild?.());
          el('insp-cancel-build')?.addEventListener('click', () => callbacks.onCancelBuild?.());
        }
        const check = canPlaceBuilding(world, uiState.buildType, uiState.buildGhost.x, uiState.buildGhost.y);
        const confirmBtn = el('insp-confirm-build');
        if (confirmBtn) {
          confirmBtn.disabled = !check.ok;
          confirmBtn.textContent = check.ok ? '✅ Đặt xây' : '⚠️ Chỗ vướng';
        }
        const hintEl = el('insp-build-hint');
        if (hintEl) {
          hintEl.textContent = check.ok
            ? 'Kéo bóng nhà tới chỗ khác hoặc chạm bóng / bấm Đặt xây'
            : `Không thể đặt ở đây: ${VI_STRINGS.reasons[check.reason] || check.reason} — kéo sang vùng xanh`;
          hintEl.classList.toggle('invalid', !check.ok);
        }
        return;
      }

      if (needsRebuild) {
        lastStructureKey = structureKey;
        inspector.innerHTML = `
          <div class="insp-title">Đang đặt: ${escapeHtml(spec.nameVi)} (Click vào cỏ để xây)</div>
          <div class="insp-desc">${escapeHtml(spec.descVi)}</div>
          <div class="insp-actions">
            <button id="insp-cancel-build" class="act-btn danger">✕ Hủy đặt (Esc)</button>
          </div>
        `;
        el('insp-cancel-build')?.addEventListener('click', () => callbacks.onCancelBuild?.());
      }
      return;
    }

    if (uiState.selectedIds.length === 1) {
      const v = world.villagers.find(item => item.id === uiState.selectedIds[0]);
      if (v) {
        const roleName = v.ageStage === 'baby' ? 'Em Bé' : UNIT_SPECS[v.role]?.nameVi || 'Dân Làng';
        const stateText = VI_STRINGS.states[v.state] || v.state;
        const genderIcon = v.gender === 'M' ? '♂ Nam' : '♀ Nữ';
        const needsChief = !getChief(world) && v.ageStage === 'adult';
        const weaponKeys = Object.keys(WEAPON_SPECS);

        if (needsRebuild) {
          lastStructureKey = structureKey;
          inspector.innerHTML = `
            <div class="insp-title" id="insp-v-title"></div>
            <div class="insp-bars">
              <span id="insp-v-hp"></span>
              <span id="insp-v-hunger"></span>
              <span id="insp-v-energy"></span>
              <span id="insp-v-mood"></span>
              <span id="insp-v-skill"></span>
              <span id="insp-v-state"></span>
            </div>
            <div class="insp-actions">
              ${v.ageStage === 'adult' ? `
                ${needsChief ? '<button id="act-elect-chief" class="act-btn confirm">👑 Bầu Tù Trưởng</button>' : ''}
                ${weaponKeys.map(wk => `<button id="act-w-${wk}" class="act-btn"></button>`).join('')}
                ${v.role !== 'worker' ? '<button id="act-worker" class="act-btn">🧺 Về Dân</button>' : ''}
                <button id="act-rest" class="act-btn">💤 Ngủ</button>
              ` : ''}
              <button id="act-clear" class="act-btn">✖ Bỏ chọn</button>
            </div>
          `;
          el('act-elect-chief')?.addEventListener('click', () => callbacks.onElectChief?.(v.id));
          for (const wk of weaponKeys) {
            el(`act-w-${wk}`)?.addEventListener('click', () => callbacks.onEquipSelected?.(wk));
          }
          el('act-worker')?.addEventListener('click', () => callbacks.onEquipSelected?.('worker'));
          el('act-rest')?.addEventListener('click', () => callbacks.onRestSelected?.());
          el('act-clear')?.addEventListener('click', () => callbacks.onClearSelection?.());
        }

        const stars = Math.max(v.gymLevel || 0, v.rangeLevel || 0);
        const starStr = stars > 0 ? ` • ${'★'.repeat(stars)}` : '';
        const crownStr = v.isChief ? '👑 ' : '';
        const titleEl = el('insp-v-title');
        if (titleEl) titleEl.textContent = `${crownStr}${v.name} (${genderIcon}) — ${roleName}${starStr}`;
        const hpEl = el('insp-v-hp');
        if (hpEl) hpEl.textContent = `❤️ ${Math.ceil(v.hp)}/${v.maxHp}`;
        const hEl = el('insp-v-hunger');
        if (hEl) hEl.textContent = `🍖 ${Math.round(v.hunger)}%`;
        const eEl = el('insp-v-energy');
        if (eEl) eEl.textContent = `⚡ ${Math.round(v.energy)}%`;
        const mEl = el('insp-v-mood');
        if (mEl) mEl.textContent = `☺ ${Math.round(v.mood)}%`;
        const best = getBestSkill(v);
        const skEl = el('insp-v-skill');
        if (skEl) skEl.textContent = `⭐ ${VI_STRINGS.skills[best.key] || best.key} Lv.${best.level}`;
        const stEl = el('insp-v-state');
        if (stEl) stEl.textContent = `[${stateText}]`;

        for (const wk of weaponKeys) {
          const btn = el(`act-w-${wk}`);
          if (!btn) continue;
          const ws = WEAPON_SPECS[wk];
          const qty = world.weapons[wk] || 0;
          // Show core club/spear always; hide rare tier-2 weapons when stock=0 & not equipped to keep bar tidy
          const alwaysShow = wk === 'club' || wk === 'spear';
          const visible = alwaysShow || qty > 0 || v.role === wk;
          btn.classList.toggle('hidden', !visible);
          btn.textContent = `${ws.icon} ${ws.nameVi} (${qty})`;
          btn.disabled = qty < 1 && v.role !== wk;
          btn.classList.toggle('active', v.role === wk);
        }
        return;
      }
    }

    if (uiState.selectedIds.length > 1) {
      const weaponKeys = Object.keys(WEAPON_SPECS);
      if (needsRebuild) {
        lastStructureKey = structureKey;
        inspector.innerHTML = `
          <div class="insp-title">Đang chọn ${uiState.selectedIds.length} thành viên bộ lạc</div>
          <div class="insp-actions">
            ${weaponKeys.map(wk => `<button id="act-w-${wk}" class="act-btn"></button>`).join('')}
            <button id="act-worker" class="act-btn">🧺 Về Dân</button>
            <button id="act-rest" class="act-btn">💤 Nghỉ</button>
            <button id="act-clear" class="act-btn">✖ Bỏ chọn</button>
          </div>
        `;
        for (const wk of weaponKeys) {
          el(`act-w-${wk}`)?.addEventListener('click', () => callbacks.onEquipSelected?.(wk));
        }
        el('act-worker')?.addEventListener('click', () => callbacks.onEquipSelected?.('worker'));
        el('act-rest')?.addEventListener('click', () => callbacks.onRestSelected?.());
        el('act-clear')?.addEventListener('click', () => callbacks.onClearSelection?.());
      }
      for (const wk of weaponKeys) {
        const btn = el(`act-w-${wk}`);
        if (!btn) continue;
        const ws = WEAPON_SPECS[wk];
        const qty = world.weapons[wk] || 0;
        const visible = wk === 'club' || wk === 'spear' || qty > 0;
        btn.classList.toggle('hidden', !visible);
        btn.textContent = `${ws.icon} ${ws.nameVi} (${qty})`;
        btn.disabled = qty < 1;
      }
      return;
    }

    if (uiState.selectedBuildingId) {
      const b = world.buildings.find(item => item.id === uiState.selectedBuildingId);
      const spec = b ? BUILDING_SPECS[b.type] : null;
      if (b && spec) {
        const level = b.level || 1;
        const isDamaged = b.completed && b.hp < b.maxHp;
        const canShowUpgrade = Boolean(b.completed && !b.upgrading && level < 2 && spec.upgradeCost);
        const demConfirm = uiState.demolishConfirmId === b.id;

        if (needsRebuild) {
          lastStructureKey = structureKey;
          const upCost = spec.upgradeCost;
          const upText = upCost
            ? `⬆️ Nâng Lv.2 (${upCost.wood}G ${upCost.stone}Đ ${upCost.bones}🦴)`
            : '';
          inspector.innerHTML = `
            <div class="insp-title" id="insp-b-title"></div>
            <div class="insp-desc">${escapeHtml(spec.descVi)}</div>
            <div class="insp-actions">
              ${canShowUpgrade ? `<button id="b-upgrade" class="act-btn confirm">${escapeHtml(upText)}</button>` : ''}
              ${isDamaged ? '<button id="b-repair" class="act-btn">🔧 Sửa nhà</button>' : ''}
              ${b.type === 'armoury' && b.completed ? `
                ${Object.entries(WEAPON_SPECS)
                  .filter(([, ws]) => level >= (ws.minArmouryLevel || 1))
                  .map(([wk, ws]) => `<button id="arm-${wk}" class="act-btn">${ws.icon} ${escapeHtml(ws.nameVi)}</button>`)
                  .join('')}
                <button id="arm-pause" class="act-btn">⏸ Dừng rèn</button>
              ` : ''}
              ${b.type === 'sanctuary' && b.completed ? `
                ${Object.values(SPELL_SPECS)
                  .filter(sp => level >= sp.minLevel)
                  .map(sp => `<button id="spell-${sp.id}" class="act-btn">${sp.icon} ${escapeHtml(sp.nameVi)}</button>`)
                  .join('')}
              ` : ''}
              ${b.type === 'chief_hut' ? `
                <button id="chief-arms" class="act-btn">📯 Hiệu triệu</button>
                <button id="chief-roster" class="act-btn">📋 Danh sách dân</button>
                <button id="chief-war" class="act-btn">⚔️ Chiến binh</button>
                <button id="chief-idle" class="act-btn">🧑 Dân rảnh</button>
              ` : ''}
              ${b.type === 'disco' && b.completed ? '<button id="disco-party" class="act-btn">🕺 Mở tiệc nhảy!</button>' : ''}
              ${b.type !== 'chief_hut' ? `<button id="b-demolish" class="act-btn danger">${demConfirm ? '⚠️ Xác nhận phá?' : '🗑️ Phá bỏ'}</button>` : ''}
              <button id="act-clear" class="act-btn">✖ Bỏ chọn</button>
            </div>
          `;
          el('b-upgrade')?.addEventListener('click', () => callbacks.onUpgradeBuilding?.(b.id));
          el('b-repair')?.addEventListener('click', () => callbacks.onRepairBuilding?.(b.id));
          el('b-demolish')?.addEventListener('click', () => callbacks.onDemolishBuilding?.(b.id));
          for (const wk of Object.keys(WEAPON_SPECS)) {
            el(`arm-${wk}`)?.addEventListener('click', () => callbacks.onArmouryQueue?.(b.id, wk));
          }
          el('arm-pause')?.addEventListener('click', () => callbacks.onArmouryQueue?.(b.id, null));
          for (const sp of Object.values(SPELL_SPECS)) {
            el(`spell-${sp.id}`)?.addEventListener('click', () => callbacks.onSelectSpell?.(sp.id));
          }
          el('chief-arms')?.addEventListener('click', () => callbacks.onToggleCallToArms?.());
          el('chief-roster')?.addEventListener('click', () => callbacks.onOpenRoster?.());
          el('chief-war')?.addEventListener('click', () => callbacks.onQuickSelectWarriors?.());
          el('chief-idle')?.addEventListener('click', () => callbacks.onQuickSelectIdle?.());
          el('disco-party')?.addEventListener('click', () => callbacks.onDiscoParty?.(b.id));
          el('act-clear')?.addEventListener('click', () => callbacks.onClearSelection?.());
        }

        const pct = !b.completed
          ? ` (Đang xây ${Math.round((b.buildProgress / Math.max(0.1, spec.buildTime)) * 100)}%)`
          : b.upgrading
            ? ` (Nâng cấp Lv.2: ${Math.round(((b.upgradeProgress || 0) / Math.max(1, spec.upgradeTime || 14)) * 100)}%)`
            : ` • Lv.${level}`;
        const bTitle = el('insp-b-title');
        if (bTitle) bTitle.textContent = `${spec.nameVi}${pct} • ❤️ ${Math.ceil(b.hp)}/${b.maxHp}`;

        const upBtn = el('b-upgrade');
        if (upBtn) {
          upBtn.disabled = !canUpgradeBuilding(world, b.id).ok;
        }
        for (const wk of Object.keys(WEAPON_SPECS)) {
          el(`arm-${wk}`)?.classList.toggle('active', b.queueWeapon === wk);
        }
        el('arm-pause')?.classList.toggle('active', !b.queueWeapon);

        for (const sp of Object.values(SPELL_SPECS)) {
          const sbtn = el(`spell-${sp.id}`);
          if (!sbtn) continue;
          const cd = Math.ceil(world.spellCooldowns?.[sp.id] || 0);
          sbtn.disabled = cd > 0;
          sbtn.textContent = cd > 0 ? `${sp.icon} ${sp.nameVi} (${cd}s)` : `${sp.icon} ${sp.nameVi}`;
        }
        const armsBtn = el('chief-arms');
        if (armsBtn) {
          armsBtn.textContent = world.callToArmsActive ? '⚒️ Về làm việc' : '📯 Hiệu triệu!';
          armsBtn.classList.toggle('danger', Boolean(world.callToArmsActive));
        }
        return;
      }
    }

    if (needsRebuild) {
      lastStructureKey = structureKey;
      inspector.innerHTML = `
        <div class="insp-title">${escapeHtml(world.levelNameVi)}</div>
        <div class="insp-tip">Chạm dân → chạm mục tiêu để ra lệnh • Chạm đúp chọn nhóm • 2 ngón zoom</div>
      `;
    }
  }

  function update(world, uiState) {
    if (!world) return;
    const caps = getStorageCaps(world);
    const pop = getPopulationStats(world);
    const totalWeapons = Object.values(world.weapons || {}).reduce((s, n) => s + (Number(n) || 0), 0);

    if (resPop) resPop.textContent = `${pop.current}/${pop.cap}`;
    if (resCooked) resCooked.textContent = String(Math.floor(world.resources.cookedFood));
    if (resRawSub) resRawSub.textContent = `(+${Math.floor(world.resources.rawFood)})`;
    if (statFood) {
      statFood.title = `Đồ ăn chín: ${Math.floor(world.resources.cookedFood)}/${caps.cookedFood} • Thịt/Cá sống: ${Math.floor(world.resources.rawFood)}/${caps.rawFood}`;
    }
    if (resWood) resWood.textContent = String(Math.floor(world.resources.wood));
    if (resStone) resStone.textContent = String(Math.floor(world.resources.stone));
    if (resBones) resBones.textContent = String(Math.floor(world.resources.bones || 0));
    if (resWeapons) resWeapons.textContent = String(totalWeapons);
    if (statWeapons) {
      statWeapons.title = Object.entries(WEAPON_SPECS)
        .map(([k, ws]) => `${ws.nameVi}: ${world.weapons?.[k] || 0}`)
        .join(' • ');
    }

    const adults = world.villagers.filter(v => v.ageStage === 'adult');
    const avgMood =
      adults.length > 0
        ? Math.round(adults.reduce((sum, v) => sum + v.mood, 0) / adults.length)
        : 75;
    if (smileyImg) {
      const key = avgMood >= 62 ? 'smiley_happy' : avgMood >= 38 ? 'smiley_ok' : 'smiley_sad';
      if (atlas.hudIconUrls[key] && smileyImg.dataset.moodKey !== key) {
        smileyImg.src = atlas.hudIconUrls[key];
        smileyImg.dataset.moodKey = key;
      }
    }
    if (smileyBtn) smileyBtn.title = `Tâm trạng bộ lạc: ${avgMood}%`;

    if (dayLabel) dayLabel.textContent = `Ngày ${world.day}`;
    if (waveLabel) {
      const hasThreat = world.enemyBuildings.length > 0 || world.isSandbox;
      if (hasThreat) {
        const secs = Math.max(0, Math.ceil(world.waveTimer));
        const timeStr =
          secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `${secs}s`;
        waveLabel.textContent = secs <= 8 ? `⚠️ Địch: ${secs}s!` : `Đợt ${world.waveNumber + 1}: ${timeStr}`;
        waveLabel.classList.toggle('danger', secs <= 8);
      } else {
        waveLabel.textContent = 'Trại địch vỡ!';
        waveLabel.classList.remove('danger');
      }
    }

    if (objectiveBanner) {
      objectiveBanner.textContent = `🎯 ${world.objectiveVi}`;
    }

    if (btnPause) btnPause.textContent = world.paused ? '▶' : '⏸';
    if (btnSpeed) btnSpeed.textContent = `${world.speed}x`;
    if (btnMute) btnMute.textContent = uiState.muted ? '🔇' : '🔊';
    if (btnCallArms) {
      btnCallArms.textContent = world.callToArmsActive ? '⚒️' : '📯';
      btnCallArms.classList.toggle('danger-active', Boolean(world.callToArmsActive));
      btnCallArms.title = world.callToArmsActive ? 'Về làm việc (Back to Work)' : 'Hiệu triệu toàn dân (Call to Arms!)';
    }
    if (btnTouchMode) {
      const isSelect = uiState.touchMode === 'select';
      btnTouchMode.textContent = isSelect ? '🔲 Khoanh' : '✋ Kéo';
      btnTouchMode.classList.toggle('active', isSelect);
    }
    if (btnFrameMode) {
      btnFrameMode.classList.toggle('active', Boolean(uiState.phoneFrame));
    }
    if (buildDrawer) {
      buildDrawer.classList.toggle('hidden', !uiState.buildDrawerOpen);
    }
    if (minimapOverlay) {
      minimapOverlay.classList.toggle('hidden', !uiState.minimapOpen);
    }
    if (softRightLabel) {
      const hasCancel = Boolean(
        uiState.buildType ||
          uiState.trapType ||
          uiState.castSpellId ||
          uiState.buildDrawerOpen ||
          uiState.minimapOpen ||
          uiState.selectedIds.length > 0 ||
          uiState.selectedBuildingId
      );
      softRightLabel.textContent = hasCancel ? 'Hủy' : 'Menu';
    }

    for (const [type, btn] of buildButtons.entries()) {
      const spec = BUILDING_SPECS[type];
      const affordable =
        world.resources.wood >= spec.cost.wood &&
        world.resources.stone >= spec.cost.stone &&
        (world.resources.bones || 0) >= (spec.cost.bones || 0);
      btn.classList.toggle('active', uiState.buildType === type);
      btn.classList.toggle('cant-afford', !affordable);
    }

    const maxArmouryLv = world.buildings
      .filter(b => b.type === 'armoury' && b.completed && b.hp > 0)
      .reduce((m, b) => Math.max(m, b.level || 1), 0);
    for (const [trapType, btn] of trapButtons.entries()) {
      const spec = TRAP_SPECS[trapType];
      const unlocked = maxArmouryLv >= (spec.minArmouryLevel || 1);
      const affordable =
        unlocked &&
        world.resources.wood >= (spec.cost.wood || 0) &&
        world.resources.stone >= (spec.cost.stone || 0) &&
        (world.resources.bones || 0) >= (spec.cost.bones || 0);
      btn.classList.toggle('active', uiState.trapType === trapType);
      btn.classList.toggle('cant-afford', !affordable);
    }

    renderInspector(world, uiState);
    renderTutorialCoach(uiState);
  }

  function showToast(text, kind = 'info') {
    if (!toastContainer) return;
    const item = doc.createElement('div');
    item.className = `toast toast-${kind}`;
    item.textContent = text;
    toastContainer.appendChild(item);
    setTimeout(() => {
      item.classList.add('fade-out');
      setTimeout(() => item.remove(), 350);
    }, 3600);
  }

  function showMenu(progress, hasSave) {
    if (!menuOverlay || !levelGrid) return;
    if (continueBtn) {
      continueBtn.classList.toggle('hidden', !hasSave);
    }
    const unlocked = new Set(progress?.unlockedLevels || ['level_1']);
    unlocked.add('level_1');
    unlocked.add('sandbox');

    levelGrid.innerHTML = '';
    for (const lvl of LEVELS) {
      const isUnlocked = unlocked.has(lvl.id);
      const card = doc.createElement('button');
      card.className = `level-card ${isUnlocked ? '' : 'locked'} ${lvl.isSandbox ? 'sandbox' : ''}`;
      card.disabled = !isUnlocked;
      const sandboxBadge =
        lvl.isSandbox && progress?.bestSandboxDay > 0
          ? `Kỷ lục: Ngày ${progress.bestSandboxDay}`
          : lvl.isSandbox
            ? 'Vô tận'
            : 'Sẵn sàng';
      card.innerHTML = `
        <div class="lvl-head">
          <span>${escapeHtml(lvl.nameVi)}</span>
          <span class="lvl-badge">${isUnlocked ? escapeHtml(sandboxBadge) : '🔒 Khóa'}</span>
        </div>
        <p class="lvl-desc">${escapeHtml(lvl.descriptionVi)}</p>
        <div class="lvl-obj">🎯 ${escapeHtml(lvl.objectiveVi)}</div>
      `;
      card.addEventListener('click', () => callbacks.onStartLevel?.(lvl.id));
      levelGrid.appendChild(card);
    }
    menuOverlay.classList.remove('hidden');
  }

  function hideMenu() {
    menuOverlay?.classList.add('hidden');
  }

  function showEndModal(world, status) {
    if (!endOverlay) return;
    const isWin = status === 'victory';
    if (endTitle) endTitle.textContent = isWin ? '🏆 CHIẾN THẮNG!' : '💀 BỘ LẠC THẤT THỦ!';
    if (endSubtitle) {
      endSubtitle.textContent = isWin
        ? `Bộ lạc Avnotaklu đã chinh phục ${world.levelNameVi}!`
        : 'Lều Tù Trưởng hoặc toàn bộ dân làng đã không còn. Hãy thử lại chiến thuật mới!';
    }
    const score =
      world.villagers.length * 100 +
      world.buildings.length * 80 +
      world.stats.enemiesDefeated * 60 +
      world.stats.mammothsHunted * 90 +
      Math.floor((world.resources.wood + world.resources.stone + (world.resources.bones || 0) * 5));
    if (endStats) {
      endStats.innerHTML = `
        <div>📅 Số ngày sinh tồn: <strong>${world.day}</strong></div>
        <div>👥 Dân số cao nhất: <strong>${world.stats.peakPop}</strong></div>
        <div>👶 Em bé ra đời: <strong>${world.stats.babiesBorn}</strong></div>
        <div>⚔️ Thổ dân địch đã hạ: <strong>${world.stats.enemiesDefeated}</strong></div>
        <div>🦣 Thú lớn đã săn: <strong>${world.stats.mammothsHunted}</strong></div>
        <div>🏆 Tổng điểm bộ lạc: <strong>${score}</strong></div>
      `;
    }
    const campaignCount = LEVELS.filter(l => !l.isSandbox).length;
    const idx = LEVELS.findIndex(l => l.id === world.levelId);
    const hasNext = isWin && idx >= 0 && idx + 1 < campaignCount;
    btnNextLevel?.classList.toggle('hidden', !hasNext);
    endOverlay.classList.remove('hidden');
  }

  function hideEndModal() {
    endOverlay?.classList.add('hidden');
  }

  return {
    update,
    showToast,
    showMenu,
    hideMenu,
    showEndModal,
    hideEndModal,
    openHelpModal,
    closeHelpModal,
    openStoryModal,
    closeStoryModal,
    openRosterModal,
    closeRosterModal,
    openCheatModal,
    closeCheatModal,
    syncCheatModal,
  };
}
