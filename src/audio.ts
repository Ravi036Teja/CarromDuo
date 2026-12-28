import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';

const SFX_TRACKS = {
  bgm: 'assets/audio/bgm_lounge.mp3',
  coin1: 'assets/audio/sfx_coin_hit_1.wav',
  coin2: 'assets/audio/sfx_coin_hit_2.wav',
  coin3: 'assets/audio/sfx_coin_hit_3.wav',
  striker1: 'assets/audio/sfx_striker_hit_1.wav',
  striker2: 'assets/audio/sfx_striker_hit_2.wav',
  flick: 'assets/audio/sfx_flick.wav',
  cushion: 'assets/audio/sfx_cushion.wav',
  pocket: 'assets/audio/sfx_pocket.wav',
  pocketQueen: 'assets/audio/sfx_pocket_queen.wav',
  foul: 'assets/audio/sfx_foul.wav',
  click: 'assets/audio/sfx_ui_click.wav',
} as const;

/** Maximum BGM bus gain at 100% slider so lounge music stays warm beneath SFX & voice chat. */
const MAX_BGM_GAIN = 0.28;
const DEFAULT_SFX_GAIN = 0.6;
const VOICE_DUCK_FACTOR = 0.38;

export interface AudioConfigState {
  sfxMuted: boolean;
  musicEnabled: boolean;
  musicVolume: number; // 0..1
}

export class CarromAudio {
  private mgr: AudioManager;
  private loadedKeys = new Set<string>();
  private bgmPlaying = false;
  private hasUserGesture = false;

  private sfxMuted = false;
  private musicEnabled = true;
  private musicVolume = 0.65;
  private voiceDucked = false;

  private lastCoinHitMs = 0;
  private lastStrikerHitMs = 0;
  private lastCushionHitMs = 0;
  private recentHitTimes: number[] = [];
  private coinIdx = 0;
  private strikerIdx = 0;

  constructor(initial?: Partial<AudioConfigState>) {
    this.sfxMuted = Boolean(initial?.sfxMuted ?? false);
    this.musicEnabled = initial?.musicEnabled ?? true;
    this.musicVolume = this.clamp01(initial?.musicVolume ?? 0.65);

    this.mgr = createAudio({
      bgmVolume: this.computeBgmGain(),
      sfxVolume: this.sfxMuted ? 0 : DEFAULT_SFX_GAIN,
      muted: false,
      defaultSfxMinGapMs: 28,
    });

    this.bindFirstGestureUnlock();
  }

  private clamp01(v: number): number {
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.65;
  }

  private computeBgmGain(): number {
    if (!this.musicEnabled || this.musicVolume <= 0) return 0;
    return this.musicVolume * MAX_BGM_GAIN * (this.voiceDucked ? VOICE_DUCK_FACTOR : 1);
  }

  private syncGains(smooth = false): void {
    const bgmTarget = this.computeBgmGain();
    const sfxTarget = this.sfxMuted ? 0 : DEFAULT_SFX_GAIN;

    this.mgr.setBgmVolume(bgmTarget);
    this.mgr.setSfxVolume(sfxTarget);

    if (smooth && this.mgr.context && this.mgr.bgmGain) {
      try {
        const now = this.mgr.context.currentTime;
        this.mgr.bgmGain.gain.cancelScheduledValues(now);
        this.mgr.bgmGain.gain.setTargetAtTime(bgmTarget, now, 0.08);
      } catch {
        // Fallback already set via setBgmVolume
      }
    }
  }

  private bindFirstGestureUnlock(): void {
    if (typeof window === 'undefined') return;
    const onFirstGesture = () => {
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
      this.unlockAndStartBgm();
    };
    window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
  }

  public async preload(): Promise<void> {
    try {
      const res = await this.mgr.load(SFX_TRACKS);
      for (const k of res.loaded) {
        this.loadedKeys.add(k);
      }
      // If the player interacted while assets were still fetching, start BGM now.
      if (this.hasUserGesture && this.musicEnabled && !this.bgmPlaying) {
        this.startBgmIfReady(800);
      }
    } catch {
      // Keep silent fallback
    }
  }

  private startBgmIfReady(fadeMs: number): void {
    if (!this.hasUserGesture || !this.musicEnabled || this.musicVolume <= 0) return;
    if (!this.loadedKeys.has('bgm') || this.bgmPlaying) return;
    this.syncGains(false);
    this.mgr.playBgm('bgm', { loop: true, volume: 1.0, fadeMs });
    this.bgmPlaying = true;
  }

  public unlockAndStartBgm(): void {
    this.hasUserGesture = true;
    void this.mgr.unlock();
    this.startBgmIfReady(800);
  }

  public applySettings(cfg: Partial<AudioConfigState>): void {
    if (typeof cfg.sfxMuted === 'boolean') {
      this.sfxMuted = cfg.sfxMuted;
    }
    if (typeof cfg.musicVolume === 'number') {
      this.musicVolume = this.clamp01(cfg.musicVolume);
    }
    if (typeof cfg.musicEnabled === 'boolean') {
      this.musicEnabled = cfg.musicEnabled;
    }

    this.syncGains(true);

    if (!this.musicEnabled || this.musicVolume <= 0) {
      if (this.bgmPlaying) {
        this.mgr.stopBgm(300);
        this.bgmPlaying = false;
      }
    } else if (this.hasUserGesture && !this.bgmPlaying) {
      this.startBgmIfReady(500);
    }
  }

  public isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  public setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    this.syncGains(false);
  }

  public toggleSfxMute(): boolean {
    this.setSfxMuted(!this.sfxMuted);
    return this.sfxMuted;
  }

  /** Legacy alias kept for compatibility — controls SFX mute independently of Music. */
  public isMuted(): boolean {
    return this.isSfxMuted();
  }

  public setMuted(muted: boolean): void {
    this.setSfxMuted(muted);
  }

  public toggleMute(): boolean {
    return this.toggleSfxMute();
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (enabled) {
      this.hasUserGesture = true;
      void this.mgr.unlock();
      this.syncGains(true);
      if (!this.bgmPlaying) {
        this.startBgmIfReady(600);
      }
    } else {
      this.syncGains(true);
      if (this.bgmPlaying) {
        this.mgr.stopBgm(300);
        this.bgmPlaying = false;
      }
    }
  }

  public toggleMusic(): boolean {
    this.setMusicEnabled(!this.musicEnabled);
    return this.musicEnabled;
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public setMusicVolume(volume01: number): void {
    this.musicVolume = this.clamp01(volume01);
    if (this.musicVolume > 0 && !this.musicEnabled) {
      this.musicEnabled = true;
    }
    this.syncGains(true);
    if (this.musicEnabled && this.musicVolume > 0 && this.hasUserGesture && !this.bgmPlaying) {
      this.startBgmIfReady(400);
    } else if (this.musicVolume <= 0 && this.bgmPlaying) {
      this.mgr.stopBgm(200);
      this.bgmPlaying = false;
    }
  }

  /** Gently ducks lounge music while WebRTC voice chat is active so voices stay crystal clear. */
  public setVoiceDucking(ducked: boolean): void {
    if (this.voiceDucked === ducked) return;
    this.voiceDucked = ducked;
    this.syncGains(true);
  }

  private vibrate(pattern: number | number[]): void {
    if (this.sfxMuted) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore on unsupported browsers
    }
  }

  /** Subtle crisp acrylic striker flick + boric-powder board glide */
  public playFlick(power01: number): void {
    const p = Math.max(0.16, Math.min(1, power01));
    if (p > 0.55) this.vibrate(7);
    if (this.sfxMuted || !this.loadedKeys.has('flick')) return;

    this.mgr.playSfx('flick', {
      volume: 0.16 + p * 0.28,
      rate: 0.94 + p * 0.12,
      jitter: 0.03,
      minGapMs: 45,
    });
  }

  /** Soft, pleasant hardwood coin-coin & striker-coin clack with break-shot burst attenuation */
  public playCoinHit(speed: number, isStriker: boolean): void {
    if (speed < 0.08) return;
    const nowMs = performance.now();

    if (isStriker) {
      if (nowMs - this.lastStrikerHitMs < 30) return;
      this.lastStrikerHitMs = nowMs;
    } else {
      if (nowMs - this.lastCoinHitMs < 40) return;
      this.lastCoinHitMs = nowMs;
    }

    // Track rapid-fire collision bursts (e.g. break shots) and smoothly attenuate overlapping clacks
    while (this.recentHitTimes.length > 0 && nowMs - this.recentHitTimes[0] > 200) {
      this.recentHitTimes.shift();
    }
    const burstCount = this.recentHitTimes.length;
    if (burstCount >= 5 && !isStriker) return; // Cap simultaneous break clacks
    this.recentHitTimes.push(nowMs);
    const burstAtten = 1 / (1 + burstCount * 0.45);

    const intensity = Math.max(0.1, Math.min(1, speed / 1.55));
    if (isStriker && intensity > 0.6) this.vibrate(8);
    if (this.sfxMuted) return;

    if (isStriker) {
      const key = this.strikerIdx++ % 2 === 0 ? 'striker1' : 'striker2';
      if (!this.loadedKeys.has(key)) return;
      this.mgr.playSfx(key, {
        volume: (0.14 + Math.pow(intensity, 0.9) * 0.34) * burstAtten,
        rate: 0.94 + intensity * 0.1,
        jitter: 0.04,
        minGapMs: 30,
      });
    } else {
      const keys = ['coin1', 'coin2', 'coin3'] as const;
      const key = keys[this.coinIdx++ % keys.length];
      if (!this.loadedKeys.has(key)) return;
      this.mgr.playSfx(key, {
        volume: (0.1 + Math.pow(intensity, 0.92) * 0.28) * burstAtten,
        rate: 0.93 + intensity * 0.12,
        jitter: 0.05,
        minGapMs: 40,
      });
    }
  }

  /** Soft hardwood side-rail cushion thock */
  public playCushionHit(speed: number): void {
    if (speed < 0.1) return;
    const nowMs = performance.now();
    if (nowMs - this.lastCushionHitMs < 44) return;
    this.lastCushionHitMs = nowMs;

    if (this.sfxMuted || !this.loadedKeys.has('cushion')) return;
    const intensity = Math.max(0.12, Math.min(1, speed / 1.45));

    this.mgr.playSfx('cushion', {
      volume: 0.12 + intensity * 0.28,
      rate: 0.94 + intensity * 0.1,
      jitter: 0.04,
      minGapMs: 44,
    });
  }

  /** Clean wooden rim tick + mesh pocket drop */
  public playPocket(kind: 'white' | 'black' | 'queen' | 'striker'): void {
    if (kind === 'queen') this.vibrate([12, 20, 14]);
    else if (kind === 'striker') this.vibrate([16, 18, 16]);
    else this.vibrate(8);

    if (this.sfxMuted) return;

    if (kind === 'striker') {
      if (this.loadedKeys.has('foul')) {
        this.mgr.playSfx('foul', { volume: 0.48, rate: 1.0, minGapMs: 50 });
      }
      return;
    }

    if (kind === 'queen') {
      if (this.loadedKeys.has('pocketQueen')) {
        this.mgr.playSfx('pocketQueen', { volume: 0.58, rate: 1.0, minGapMs: 50 });
      }
      return;
    }

    if (this.loadedKeys.has('pocket')) {
      this.mgr.playSfx('pocket', {
        volume: 0.52,
        rate: 0.97 + Math.random() * 0.06,
        minGapMs: 35,
      });
    }
  }

  /** Subtle warm wooden click for turn switch */
  public playTurnSwitch(): void {
    if (this.sfxMuted || !this.loadedKeys.has('click')) return;
    this.mgr.playSfx('click', { volume: 0.34, rate: 1.15, minGapMs: 60 });
  }

  /** Soft pop for incoming/outgoing quick chat */
  public playChatPop(): void {
    if (this.sfxMuted || !this.loadedKeys.has('click')) return;
    this.mgr.playSfx('click', { volume: 0.4, rate: 1.32, minGapMs: 50 });
  }

  /** Celebratory warm koto-bell chord on victory or shop purchase */
  public playVictory(): void {
    this.vibrate([14, 24, 14, 24, 30]);
    if (this.sfxMuted) return;
    const ctx = this.mgr.context;
    const out = this.mgr.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);

      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.54);
    });
  }

  /** Gentle descending minor cadence on match defeat */
  public playDefeat(): void {
    this.vibrate([22, 35, 36]);
    if (this.sfxMuted) return;
    if (this.loadedKeys.has('foul')) {
      this.mgr.playSfx('foul', { volume: 0.42, rate: 0.9, minGapMs: 50 });
    }
    const ctx = this.mgr.context;
    const out = this.mgr.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const notes = [440, 392, 349.23, 293.66];
    notes.forEach((freq, i) => {
      const t = now + i * 0.11;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  /** Soft tactile wooden bead UI click */
  public playClick(): void {
    if (this.sfxMuted || !this.loadedKeys.has('click')) return;
    this.mgr.playSfx('click', { volume: 0.38, rate: 1.0, jitter: 0.04, minGapMs: 30 });
  }
}
