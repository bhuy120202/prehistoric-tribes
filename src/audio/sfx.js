export function createAudioEngine() {
  let ctx = null;
  let muted = false;
  let lastPlayAt = new Map();

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx =
      typeof globalThis !== 'undefined' &&
      (globalThis.AudioContext || globalThis.webkitAudioContext);
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
    } catch {
      ctx = null;
    }
    return ctx;
  }

  function unlock() {
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => {});
    }
  }

  function tone(freqStart, freqEnd, duration, type = 'triangle', gainPeak = 0.08, delay = 0) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    try {
      const now = c.currentTime + delay;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore audio scheduling errors in restricted browser contexts
    }
  }

  function play(soundName) {
    if (muted) return;
    const nowMs = Date.now();
    const prev = lastPlayAt.get(soundName) || 0;
    if (nowMs - prev < 65) return;
    lastPlayAt.set(soundName, nowMs);

    switch (soundName) {
      case 'click':
        tone(520, 680, 0.06, 'triangle', 0.06);
        break;
      case 'chop':
        tone(170, 95, 0.09, 'square', 0.05);
        break;
      case 'mine':
        tone(680, 320, 0.08, 'triangle', 0.05);
        break;
      case 'splash':
        tone(320, 540, 0.12, 'sine', 0.05);
        break;
      case 'sizzle':
        tone(420, 580, 0.12, 'sine', 0.04);
        tone(580, 740, 0.1, 'triangle', 0.04, 0.07);
        break;
      case 'build':
        tone(240, 360, 0.11, 'triangle', 0.08);
        tone(360, 540, 0.14, 'triangle', 0.08, 0.09);
        break;
      case 'craft':
        tone(440, 660, 0.1, 'sawtooth', 0.05);
        tone(660, 880, 0.12, 'triangle', 0.06, 0.08);
        break;
      case 'train':
        tone(330, 440, 0.1, 'square', 0.06);
        tone(440, 554, 0.1, 'square', 0.06, 0.09);
        tone(554, 660, 0.16, 'triangle', 0.07, 0.18);
        break;
      case 'heart':
        tone(523, 659, 0.14, 'sine', 0.06);
        tone(659, 784, 0.18, 'sine', 0.06, 0.11);
        break;
      case 'baby':
        tone(660, 880, 0.12, 'sine', 0.08);
        tone(880, 1046, 0.14, 'sine', 0.08, 0.1);
        tone(1046, 1318, 0.22, 'triangle', 0.08, 0.2);
        break;
      case 'hit':
        tone(150, 65, 0.1, 'sawtooth', 0.06);
        break;
      case 'spear':
        tone(760, 260, 0.12, 'triangle', 0.05);
        break;
      case 'horn':
        tone(185, 220, 0.35, 'sawtooth', 0.09);
        tone(220, 175, 0.45, 'sawtooth', 0.09, 0.32);
        break;
      case 'victory':
        tone(523, 523, 0.14, 'triangle', 0.09, 0);
        tone(659, 659, 0.14, 'triangle', 0.09, 0.14);
        tone(784, 784, 0.14, 'triangle', 0.09, 0.28);
        tone(1046, 1046, 0.35, 'triangle', 0.1, 0.42);
        break;
      case 'defeat':
        tone(330, 294, 0.25, 'sawtooth', 0.08, 0);
        tone(294, 247, 0.25, 'sawtooth', 0.08, 0.24);
        tone(247, 185, 0.45, 'sawtooth', 0.08, 0.48);
        break;
      default:
        break;
    }
  }

  function handleWorldEvents(events) {
    if (!Array.isArray(events) || muted) return;
    for (const evt of events) {
      switch (evt.type) {
        case 'gather_complete':
          play(evt.nodeType === 'rock' ? 'mine' : evt.nodeType === 'fish' ? 'splash' : 'chop');
          break;
        case 'building_completed':
        case 'building_upgraded':
          play('build');
          break;
        case 'food_cooked':
          play('sizzle');
          break;
        case 'weapon_crafted':
        case 'weapon_equipped':
        case 'spell_cast':
        case 'chief_elected':
          play('craft');
          break;
        case 'villager_trained':
        case 'scout_trained':
          play('train');
          break;
        case 'romance_started':
          play('heart');
          break;
        case 'baby_born':
        case 'baby_grown':
          play('baby');
          break;
        case 'melee_hit':
        case 'trap_triggered':
          play('hit');
          break;
        case 'spear_throw':
          play('spear');
          break;
        case 'raid_warning':
        case 'raid_started':
        case 'call_to_arms':
        case 'tiger_warning':
          play('horn');
          break;
        case 'victory':
        case 'camp_cleared_bonus':
          play('victory');
          break;
        case 'defeat':
          play('defeat');
          break;
        default:
          break;
      }
    }
  }

  return {
    unlock,
    setMuted(val) {
      muted = Boolean(val);
    },
    isMuted() {
      return muted;
    },
    play,
    handleWorldEvents,
  };
}
