export type MusicMood = 'menu' | 'day' | 'night' | 'combat';

type SfxKey =
  | 'footstep_walk'
  | 'footstep_crouch'
  | 'melee_swing_blade'
  | 'melee_swing_blunt'
  | 'melee_hit_blade'
  | 'melee_hit_blunt'
  | 'dodge_roll'
  | 'stealth_kill'
  | 'gunshot_pistol'
  | 'gunshot_shotgun'
  | 'empty_click'
  | 'reload'
  | 'door'
  | 'search_tick'
  | 'crash_clatter'
  | 'zombie_groan'
  | 'screamer_shriek'
  | 'bloater_pop'
  | 'firecracker'
  | 'molotov'
  | 'deposit'
  | 'hurt'
  | 'tower_survey'
  | 'attack_telegraph'
  | 'parry_swing'
  | 'parry_success';

const ASSET_BASE = import.meta.env.BASE_URL;

const MUSIC_FILES: Record<MusicMood, string> = {
  menu: `${ASSET_BASE}assets/audio/music/menu.mp3`,
  day: `${ASSET_BASE}assets/audio/music/day.mp3`,
  night: `${ASSET_BASE}assets/audio/music/night.mp3`,
  combat: `${ASSET_BASE}assets/audio/music/combat.mp3`,
};

const MOOD_VOLUMES: Record<MusicMood, number> = {
  menu: 0.75,
  day: 0.65,
  night: 0.72,
  combat: 0.85,
};

const SFX_FILES: Record<SfxKey, string> = {
  footstep_walk: `${ASSET_BASE}assets/audio/sfx/footstep_walk.mp3`,
  footstep_crouch: `${ASSET_BASE}assets/audio/sfx/footstep_crouch.mp3`,
  melee_swing_blade: `${ASSET_BASE}assets/audio/sfx/melee_swing_blade.mp3`,
  melee_swing_blunt: `${ASSET_BASE}assets/audio/sfx/melee_swing_blunt.mp3`,
  melee_hit_blade: `${ASSET_BASE}assets/audio/sfx/melee_hit_blade.mp3`,
  melee_hit_blunt: `${ASSET_BASE}assets/audio/sfx/melee_hit_blunt.mp3`,
  dodge_roll: `${ASSET_BASE}assets/audio/sfx/dodge_roll.mp3`,
  stealth_kill: `${ASSET_BASE}assets/audio/sfx/stealth_kill.mp3`,
  gunshot_pistol: `${ASSET_BASE}assets/audio/sfx/gunshot_pistol.mp3`,
  gunshot_shotgun: `${ASSET_BASE}assets/audio/sfx/gunshot_shotgun.mp3`,
  empty_click: `${ASSET_BASE}assets/audio/sfx/empty_click.mp3`,
  reload: `${ASSET_BASE}assets/audio/sfx/reload.mp3`,
  door: `${ASSET_BASE}assets/audio/sfx/door.mp3`,
  search_tick: `${ASSET_BASE}assets/audio/sfx/search_tick.mp3`,
  crash_clatter: `${ASSET_BASE}assets/audio/sfx/crash_clatter.mp3`,
  zombie_groan: `${ASSET_BASE}assets/audio/sfx/zombie_groan.mp3`,
  screamer_shriek: `${ASSET_BASE}assets/audio/sfx/screamer_shriek.mp3`,
  bloater_pop: `${ASSET_BASE}assets/audio/sfx/bloater_pop.mp3`,
  firecracker: `${ASSET_BASE}assets/audio/sfx/firecracker.mp3`,
  molotov: `${ASSET_BASE}assets/audio/sfx/molotov.mp3`,
  deposit: `${ASSET_BASE}assets/audio/sfx/deposit.mp3`,
  hurt: `${ASSET_BASE}assets/audio/sfx/hurt.mp3`,
  tower_survey: `${ASSET_BASE}assets/audio/sfx/tower_survey.mp3`,
  attack_telegraph: `${ASSET_BASE}assets/audio/sfx/attack_telegraph.mp3`,
  parry_swing: `${ASSET_BASE}assets/audio/sfx/parry_swing.mp3`,
  parry_success: `${ASSET_BASE}assets/audio/sfx/parry_success.mp3`,
};

interface MusicChannel {
  source: AudioBufferSourceNode;
  gain: GainNode;
  targetGain: number;
}

interface PlaySfxOptions {
  volume?: number;
  pitchMin?: number;
  pitchMax?: number;
  cooldownMs?: number;
  lowpassHz?: number;
}

/**
 * Sample-based Web Audio engine for Deadfall Valley.
 * Plays real recorded CC0 music loops with smooth mood crossfading and
 * real recorded foley SFX with pitch jitter and cooldown throttling.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private rawMusic = new Map<MusicMood, ArrayBuffer>();
  private rawSfx = new Map<SfxKey, ArrayBuffer>();
  private musicBuffers = new Map<MusicMood, AudioBuffer>();
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private decodingMusic = new Set<MusicMood>();
  private decodingSfx = new Set<SfxKey>();

  private musicChannels: Partial<Record<MusicMood, MusicChannel>> = {};
  private lastPlayedMs = new Map<SfxKey, number>();

  public muted = false;
  public musicMuted = false;

  private activeMood: MusicMood = 'menu';

  constructor() {
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      void this.preloadAll();
    }
  }

  private async preloadAll(): Promise<void> {
    // Load menu music + all SFX immediately so first interaction plays at once
    const sfxEntries = Object.entries(SFX_FILES) as Array<[SfxKey, string]>;
    await Promise.allSettled([
      this.fetchMusic('menu', MUSIC_FILES.menu),
      ...sfxEntries.map(([key, url]) => this.fetchSfx(key, url)),
    ]);

    // Load remaining ambient/combat music loops
    await Promise.allSettled([
      this.fetchMusic('day', MUSIC_FILES.day),
      this.fetchMusic('night', MUSIC_FILES.night),
      this.fetchMusic('combat', MUSIC_FILES.combat),
    ]);
  }

  private async fetchMusic(mood: MusicMood, url: string): Promise<void> {
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      this.rawMusic.set(mood, buf);
      if (this.ctx) {
        await this.decodeMusic(mood);
      }
    } catch {
      // Ignore transient network errors
    }
  }

  private async fetchSfx(key: SfxKey, url: string): Promise<void> {
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      this.rawSfx.set(key, buf);
      if (this.ctx) {
        await this.decodeSfx(key);
      }
    } catch {
      // Ignore transient network errors
    }
  }

  private async decodeMusic(mood: MusicMood): Promise<void> {
    const ctx = this.ctx;
    const raw = this.rawMusic.get(mood);
    if (!ctx || !raw || this.musicBuffers.has(mood) || this.decodingMusic.has(mood)) return;
    this.decodingMusic.add(mood);
    try {
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      this.musicBuffers.set(mood, decoded);
    } catch {
      // Unsupported or incomplete audio data
    } finally {
      this.decodingMusic.delete(mood);
    }
  }

  private async decodeSfx(key: SfxKey): Promise<void> {
    const ctx = this.ctx;
    const raw = this.rawSfx.get(key);
    if (!ctx || !raw || this.sfxBuffers.has(key) || this.decodingSfx.has(key)) return;
    this.decodingSfx.add(key);
    try {
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      this.sfxBuffers.set(key, decoded);
    } catch {
      // Unsupported or incomplete audio data
    } finally {
      this.decodingSfx.delete(key);
    }
  }

  private decodeReadyBuffers(): void {
    for (const mood of this.rawMusic.keys()) {
      if (!this.musicBuffers.has(mood)) {
        void this.decodeMusic(mood);
      }
    }
    for (const key of this.rawSfx.keys()) {
      if (!this.sfxBuffers.has(key)) {
        void this.decodeSfx(key);
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -12;
      this.masterComp.knee.value = 16;
      this.masterComp.ratio.value = 3.5;
      this.masterComp.attack.value = 0.005;
      this.masterComp.release.value = 0.18;
      this.masterComp.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.95;
      this.sfxGain.connect(this.masterComp);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicMuted ? 0 : 0.55;
      this.musicGain.connect(this.masterComp);

      this.decodeReadyBuffers();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public setSfxMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : 0.95, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.setSfxMuted(!this.muted);
    return this.muted;
  }

  public setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    if (this.ctx && this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.musicMuted ? 0 : 0.55, this.ctx.currentTime, 0.12);
    }
  }

  public toggleMusicMute(): boolean {
    this.setMusicMuted(!this.musicMuted);
    return this.musicMuted;
  }

  private ensureMusicChannel(mood: MusicMood): MusicChannel | null {
    const existing = this.musicChannels[mood];
    if (existing) return existing;

    const ctx = this.ctx;
    const buffer = this.musicBuffers.get(mood);
    if (!ctx || !this.musicGain || !buffer) return null;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.connect(this.musicGain);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start(ctx.currentTime);

    const channel: MusicChannel = { source, gain, targetGain: -1 };
    this.musicChannels[mood] = channel;
    return channel;
  }

  /**
   * Smoothly crossfades between looping real music tracks by mood.
   */
  public updateMusic(_dt: number, mood: MusicMood): void {
    this.activeMood = mood;

    if (!this.ctx || this.ctx.state !== 'running') {
      return;
    }

    if (!this.musicMuted) {
      this.ensureMusicChannel(mood);
    }

    const now = this.ctx.currentTime;
    const moods: MusicMood[] = ['menu', 'day', 'night', 'combat'];
    for (const m of moods) {
      const ch = this.musicChannels[m];
      if (!ch) continue;
      const desired = m === this.activeMood ? MOOD_VOLUMES[m] : 0;
      if (ch.targetGain !== desired) {
        ch.targetGain = desired;
        ch.gain.gain.setTargetAtTime(desired, now, 0.75);
      }
    }
  }

  private playSfx(key: SfxKey, opts: PlaySfxOptions = {}): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const buffer = this.sfxBuffers.get(key);
    if (!buffer) return;

    const nowMs = performance.now();
    if (opts.cooldownMs !== undefined && opts.cooldownMs > 0) {
      const last = this.lastPlayedMs.get(key) ?? 0;
      if (nowMs - last < opts.cooldownMs) return;
    }
    this.lastPlayedMs.set(key, nowMs);

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    if (opts.pitchMin !== undefined && opts.pitchMax !== undefined) {
      const min = opts.pitchMin;
      const max = opts.pitchMax;
      src.playbackRate.value = min + Math.random() * (max - min);
    }

    const voiceGain = ctx.createGain();
    voiceGain.gain.value = opts.volume ?? 0.85;

    if (opts.lowpassHz !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = opts.lowpassHz;
      filter.Q.value = 0.8;
      src.connect(filter);
      filter.connect(voiceGain);
    } else {
      src.connect(voiceGain);
    }
    voiceGain.connect(this.sfxGain);
    src.start(ctx.currentTime);
  }

  // --- Gameplay Sound Effects ---

  public playFootstep(crouch: boolean): void {
    if (crouch) {
      this.playSfx('footstep_crouch', {
        volume: 0.38,
        pitchMin: 0.92,
        pitchMax: 1.08,
        cooldownMs: 140,
      });
    } else {
      this.playSfx('footstep_walk', {
        volume: 0.52,
        pitchMin: 0.93,
        pitchMax: 1.07,
        cooldownMs: 120,
      });
    }
  }

  public playMeleeSwing(blade: boolean): void {
    this.playSfx(blade ? 'melee_swing_blade' : 'melee_swing_blunt', {
      volume: 0.78,
      pitchMin: 0.94,
      pitchMax: 1.06,
      cooldownMs: 70,
    });
  }

  public playMeleeHit(blade: boolean): void {
    this.playSfx(blade ? 'melee_hit_blade' : 'melee_hit_blunt', {
      volume: 0.9,
      pitchMin: 0.93,
      pitchMax: 1.07,
      cooldownMs: 45,
    });
  }

  public playDodgeRoll(): void {
    this.playSfx('dodge_roll', {
      volume: 0.75,
      pitchMin: 0.95,
      pitchMax: 1.05,
      cooldownMs: 150,
    });
  }

  public playStealthKill(): void {
    this.playSfx('stealth_kill', {
      volume: 0.95,
      pitchMin: 0.96,
      pitchMax: 1.04,
      cooldownMs: 180,
    });
  }

  public playGunshot(isShotgun: boolean, suppressed = false): void {
    if (suppressed) {
      this.playSfx('gunshot_pistol', {
        volume: 0.42,
        pitchMin: 1.18,
        pitchMax: 1.28,
        cooldownMs: 50,
        lowpassHz: 1100,
      });
      return;
    }
    this.playSfx(isShotgun ? 'gunshot_shotgun' : 'gunshot_pistol', {
      volume: isShotgun ? 0.95 : 0.88,
      pitchMin: 0.95,
      pitchMax: 1.05,
      cooldownMs: 55,
    });
  }

  public playEmptyClick(): void {
    this.playSfx('empty_click', {
      volume: 0.78,
      pitchMin: 0.97,
      pitchMax: 1.03,
      cooldownMs: 110,
    });
  }

  public playReload(): void {
    this.playSfx('reload', {
      volume: 0.85,
      cooldownMs: 250,
    });
  }

  public playDoor(): void {
    this.playSfx('door', {
      volume: 0.82,
      pitchMin: 0.95,
      pitchMax: 1.05,
      cooldownMs: 140,
    });
  }

  public playSearchTick(fast: boolean): void {
    this.playSfx('search_tick', {
      volume: fast ? 0.65 : 0.45,
      pitchMin: fast ? 1.02 : 0.9,
      pitchMax: fast ? 1.14 : 1.02,
      cooldownMs: 120,
    });
  }

  public playCrashClatter(): void {
    this.playSfx('crash_clatter', {
      volume: 0.92,
      pitchMin: 0.95,
      pitchMax: 1.05,
      cooldownMs: 200,
    });
  }

  public playZombieGroan(): void {
    this.playSfx('zombie_groan', {
      volume: 0.68,
      pitchMin: 0.88,
      pitchMax: 1.12,
      cooldownMs: 260,
    });
  }

  public playScreamerShriek(): void {
    this.playSfx('screamer_shriek', {
      volume: 0.92,
      pitchMin: 0.96,
      pitchMax: 1.04,
      cooldownMs: 450,
    });
  }

  public playBloaterPop(): void {
    this.playSfx('bloater_pop', {
      volume: 0.95,
      pitchMin: 0.94,
      pitchMax: 1.06,
      cooldownMs: 200,
    });
  }

  public playFirecracker(): void {
    this.playSfx('firecracker', {
      volume: 0.88,
      pitchMin: 0.95,
      pitchMax: 1.05,
      cooldownMs: 180,
    });
  }

  public playMolotov(): void {
    this.playSfx('molotov', {
      volume: 0.94,
      pitchMin: 0.96,
      pitchMax: 1.04,
      cooldownMs: 200,
    });
  }

  public playDeposit(): void {
    this.playSfx('deposit', {
      volume: 0.85,
      cooldownMs: 160,
    });
  }

  public playHurt(): void {
    this.playSfx('hurt', {
      volume: 0.9,
      pitchMin: 0.94,
      pitchMax: 1.06,
      cooldownMs: 140,
    });
  }

  public playTowerSurvey(): void {
    this.playSfx('tower_survey', {
      volume: 0.9,
      cooldownMs: 600,
    });
  }

  public playAttackTelegraph(): void {
    this.playSfx('attack_telegraph', {
      volume: 0.78,
      pitchMin: 0.95,
      pitchMax: 1.06,
      cooldownMs: 140,
    });
  }

  public playParrySwing(): void {
    this.playSfx('parry_swing', {
      volume: 0.8,
      pitchMin: 0.96,
      pitchMax: 1.06,
      cooldownMs: 120,
    });
  }

  public playParrySuccess(): void {
    this.playSfx('parry_success', {
      volume: 0.96,
      pitchMin: 0.97,
      pitchMax: 1.04,
      cooldownMs: 120,
    });
  }
}
