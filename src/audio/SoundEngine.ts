export type MusicMood = 'menu' | 'day' | 'night' | 'combat';

interface MoodConfig {
  stepSec: number;
  targetGain: number;
  filterHz: number;
}

const MOOD_CONFIG: Record<MusicMood, MoodConfig> = {
  menu: { stepSec: 0.21, targetGain: 0.30, filterHz: 950 },
  day: { stepSec: 0.178, targetGain: 0.25, filterHz: 1750 },
  night: { stepSec: 0.225, targetGain: 0.26, filterHz: 780 },
  combat: { stepSec: 0.119, targetGain: 0.36, filterHz: 2900 },
};

// Semitone helper around D (D3 = 146.83 Hz)
function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Procedural Web Audio synthesizer for Deadfall Valley:
 * - Master DynamicsCompressor prevents clipping during intense combat
 * - Procedural stereo ConvolverNode creates outdoor valley reverb for shots,
 *   tower surveys, parries, and music ambience
 * - Adaptive 4-mood music engine ('menu' | 'day' | 'night' | 'combat')
 * - Rich multi-layered SFX for weapons, zombie archetypes, and survival cues
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private reverbBuffer: AudioBuffer | null = null;

  private masterComp: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;

  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicGain: GainNode | null = null;

  public muted = false;
  public musicMuted = false;

  private activeMood: MusicMood = 'menu';
  private musicStep = 0;
  private musicAccum = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      // Master compressor
      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -14;
      this.masterComp.knee.value = 18;
      this.masterComp.ratio.value = 4;
      this.masterComp.attack.value = 0.005;
      this.masterComp.release.value = 0.18;
      this.masterComp.connect(this.ctx.destination);

      // SFX dry bus
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.88;
      this.sfxGain.connect(this.masterComp);

      // Shared white noise buffer (1.5s)
      const noiseLen = Math.floor(this.ctx.sampleRate * 1.5);
      const nBuf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
      const nData = nBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        nData[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = nBuf;

      // Procedural stereo valley reverb impulse (~1.5s warm tail)
      const revLen = Math.floor(this.ctx.sampleRate * 1.55);
      const rBuf = this.ctx.createBuffer(2, revLen, this.ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const chData = rBuf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < revLen; i++) {
          const t = i / revLen;
          const env = Math.pow(1 - t, 2.7);
          const white = Math.random() * 2 - 1;
          lp = lp * 0.72 + white * 0.28;
          chData[i] = lp * env * 0.55;
        }
      }
      this.reverbBuffer = rBuf;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.reverbBuffer;
      this.reverbReturn = this.ctx.createGain();
      this.reverbReturn.gain.value = 0.28;
      this.reverbNode.connect(this.reverbReturn);
      this.reverbReturn.connect(this.masterComp);

      // Music bus -> lowpass filter -> music gain -> master + reverb send
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 1;

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = MOOD_CONFIG[this.activeMood].filterHz;
      this.musicFilter.Q.value = 0.7;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicMuted ? 0 : MOOD_CONFIG[this.activeMood].targetGain;

      const musicReverbSend = this.ctx.createGain();
      musicReverbSend.gain.value = 0.34;

      this.musicBus.connect(this.musicFilter);
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(this.masterComp);
      this.musicGain.connect(musicReverbSend);
      musicReverbSend.connect(this.reverbNode);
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
      this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : 0.88, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.setSfxMuted(!this.muted);
    return this.muted;
  }

  public setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
    if (this.ctx && this.musicGain) {
      const target = this.musicMuted ? 0 : MOOD_CONFIG[this.activeMood].targetGain;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  public toggleMusicMute(): boolean {
    this.setMusicMuted(!this.musicMuted);
    return this.musicMuted;
  }

  /**
   * Advances procedural adaptive soundtrack smoothly based on current mood.
   */
  public updateMusic(dt: number, mood: MusicMood): void {
    if (mood !== this.activeMood) {
      this.activeMood = mood;
      this.musicAccum = 0;
      if (this.ctx && this.musicFilter && this.musicGain) {
        const cfg = MOOD_CONFIG[mood];
        const now = this.ctx.currentTime;
        this.musicFilter.frequency.setTargetAtTime(cfg.filterHz, now, 0.45);
        this.musicGain.gain.setTargetAtTime(this.musicMuted ? 0 : cfg.targetGain, now, 0.35);
      }
    }

    if (this.musicMuted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const cfg = MOOD_CONFIG[this.activeMood];
    this.musicAccum += Math.min(dt, 0.08);

    // Step at most twice per frame in case of tab hitch
    let steps = 0;
    while (this.musicAccum >= cfg.stepSec && steps < 2) {
      this.musicAccum -= cfg.stepSec;
      this.triggerMusicStep(this.musicStep, this.activeMood);
      this.musicStep = (this.musicStep + 1) % 64;
      steps++;
    }
  }

  private triggerMusicStep(step: number, mood: MusicMood): void {
    if (mood === 'menu') {
      this.playMenuStep(step);
    } else if (mood === 'day') {
      this.playDayStep(step);
    } else if (mood === 'night') {
      this.playNightStep(step);
    } else {
      this.playCombatStep(step);
    }
  }

  // Haunting acoustic Americana + warm drone in D minor (64 steps = 4 bars of 16ths)
  private playMenuStep(step: number): void {
    const bar = Math.floor(step / 16);
    const beatStep = step % 16;

    // Roots: Dm -> Bb -> Gm -> A7sus4
    const roots = [38, 34, 43, 45]; // D2, Bb1, G2, A2
    const chords = [
      [50, 53, 57, 62], // Dm9: D3, F3, A3, D4
      [46, 53, 57, 62], // Bbmaj7: Bb2, F3, A3, D4
      [43, 50, 55, 58], // Gm7: G2, D3, G3, Bb3
      [45, 52, 57, 60], // Am7/A: A2, E3, A3, C4
    ];

    if (beatStep === 0) {
      // Deep warm drone pad every bar
      this.musicPad(midiToHz(roots[bar]), 3.2, 0.24);
      this.musicPad(midiToHz(roots[bar] + 12), 3.0, 0.09);
    }

    // Sparse acoustic guitar pluck pattern on steps 0, 3, 6, 8, 11, 14
    const pattern = [0, 3, 6, 8, 11, 14];
    const pIdx = pattern.indexOf(beatStep);
    if (pIdx !== -1) {
      const chord = chords[bar];
      const note = chord[pIdx % chord.length];
      this.musicPluck(midiToHz(note), 0.72, 0.19);
    }

    // Distant lonely chime on bar 1 & 3
    if ((bar === 1 || bar === 3) && beatStep === 8) {
      this.musicBell(midiToHz(bar === 1 ? 69 : 72), 1.4, 0.09);
    }
  }

  // Hopeful yet cautious daytime D Dorian theme
  private playDayStep(step: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;

    // Dm -> C -> Gm -> Am
    const bass = [38, 36, 43, 45];
    const chords = [
      [50, 57, 60, 62], // D3, A3, C4, D4
      [48, 55, 57, 64], // C3, G3, A3, E4
      [43, 50, 53, 58], // G2, D3, F3, Bb3
      [45, 52, 57, 60], // A2, E3, A3, C4
    ];

    if (s === 0 || s === 8) {
      const freq = midiToHz(bass[bar]);
      this.musicBass(freq, s === 0 ? 0.9 : 0.55, s === 0 ? 0.22 : 0.14);
    }

    if (s === 0) {
      this.musicPad(midiToHz(bass[bar] + 12), 2.5, 0.11);
    }

    // Acoustic fingerpicking pattern
    if (s % 2 === 0 && s !== 14) {
      const chord = chords[bar];
      const pickOrder = [0, 1, 2, 3, 2, 1, 3, 2];
      const note = chord[pickOrder[(s / 2) % pickOrder.length]];
      this.musicPluck(midiToHz(note), 0.52, 0.15);
    }

    // Light brushed acoustic shaker
    if (s % 4 === 2) {
      this.musicHat(0.035, 0.045);
    }

    // Warm melody motif on bar 0 and bar 2
    if (bar === 0 && s === 6) this.musicBell(midiToHz(69), 0.7, 0.07);
    if (bar === 2 && s === 10) this.musicBell(midiToHz(65), 0.8, 0.07);
  }

  // Tense shadowy nighttime survival drone + sonar pings + heartbeat
  private playNightStep(step: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;

    // Heartbeat thump on step 0 and 3
    if (s === 0 || s === 3) {
      this.musicKick(s === 0 ? 0.18 : 0.11, 56);
    }

    // Subterranean drone shift every 2 bars (D1 -> C#1 tension)
    if ((bar === 0 || bar === 2) && s === 0) {
      const root = bar === 0 ? 38 : 37;
      this.musicPad(midiToHz(root), 3.6, 0.24);
    }

    // Eerie sparse horror bells (minor 2nd & tritone intervals)
    if (bar === 0 && s === 8) this.musicBell(midiToHz(62), 1.6, 0.08);
    if (bar === 1 && s === 4) this.musicBell(midiToHz(63), 1.8, 0.085); // Eb4 tension
    if (bar === 2 && s === 12) this.musicBell(midiToHz(68), 1.7, 0.075); // Ab4 tritone
    if (bar === 3 && s === 6) this.musicBell(midiToHz(69), 1.9, 0.07);

    // Occasional distant wind gust swell
    if (bar % 2 === 1 && s === 10) {
      this.musicWindSwell(1.4, 0.06);
    }
  }

  // Driving high-intensity survival combat rhythm (126 BPM)
  private playCombatStep(step: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;

    // Punchy industrial kick on 0, 6, 8, 14
    if (s === 0 || s === 6 || s === 8 || (bar % 2 === 1 && s === 14)) {
      this.musicKick(0.32, 115);
    }
    // Crisp snare/clap on 4 & 12
    if (s === 4 || s === 12) {
      this.musicSnare(0.18);
    }
    // Tight driving hi-hat on 16ths/8ths
    if (s % 2 === 0) {
      this.musicHat(0.03, s % 4 === 2 ? 0.085 : 0.045);
    }

    // Chugging bass ostinato (D minor / Phrygian)
    const bassPattern =
      bar < 2
        ? [38, 38, 38, 41, 38, 38, 43, 41] // D-D-D-F-D-D-G-F
        : [39, 39, 39, 43, 37, 37, 45, 43]; // Eb-Eb-Eb-G-C#-C#-A-G
    if (s % 2 === 0) {
      const note = bassPattern[(s / 2) % bassPattern.length];
      this.musicBass(midiToHz(note), 0.16, 0.25, true);
    }

    // Sharp tension synth stabs on bar starts
    if (s === 0 || s === 10) {
      const top = bar < 2 ? 62 : bar === 2 ? 63 : 61;
      this.musicPluck(midiToHz(top), 0.22, 0.17);
      this.musicPluck(midiToHz(top + 7), 0.20, 0.12);
    }
  }

  // --- Music Synth Voices (all routed through musicBus) ---

  private musicPad(freq: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.8, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime(detune, now);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }
    g.connect(this.musicBus);
  }

  private musicPluck(freq: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.5, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.1), now + dur * 0.7);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private musicBass(freq: number, dur: number, vol: number, gritty = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = gritty ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(gritty ? 480 : 280, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + dur);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private musicBell(freq: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2.003, now);

    const g2 = ctx.createGain();
    g2.gain.value = 0.25;

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc1.connect(g);
    osc2.connect(g2);
    g2.connect(g);
    g.connect(this.musicBus);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.04);
    osc2.stop(now + dur + 0.04);
  }

  private musicKick(vol: number, startHz = 110): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);

    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private musicSnare(vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.musicBus) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.Q.value = 0.9;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    src.start(now);
    src.stop(now + 0.15);
  }

  private musicHat(dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.musicBus) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6200, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  private musicWindSwell(dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.musicBus) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.linearRampToValueAtTime(520, now + dur * 0.5);
    filter.frequency.linearRampToValueAtTime(220, now + dur);
    filter.Q.value = 2.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    src.start(now);
    src.stop(now + dur + 0.05);
  }

  // --- Shared SFX Primitives ---

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    reverbSend = 0,
  ): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.008, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain);

    if (reverbSend > 0 && this.reverbNode) {
      const send = ctx.createGain();
      send.gain.value = reverbSend;
      gain.connect(send);
      send.connect(this.reverbNode);
    }

    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private playNoise(
    duration: number,
    filterHz: number,
    endFilterHz: number,
    volume: number,
    filterType: BiquadFilterType = 'bandpass',
    q = 1.1,
    delay = 0,
    reverbSend = 0,
  ): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.sfxGain) return;

    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, filterHz), start);
    if (endFilterHz !== filterHz) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFilterHz), start + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, volume), start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);

    if (reverbSend > 0 && this.reverbNode) {
      const send = ctx.createGain();
      send.gain.value = reverbSend;
      gain.connect(send);
      send.connect(this.reverbNode);
    }

    src.start(start);
    src.stop(start + duration + 0.02);
  }

  // --- Gameplay Sound Effects ---

  public playFootstep(crouch: boolean): void {
    const jitter = 0.88 + Math.random() * 0.24;
    if (crouch) {
      this.playNoise(0.045, 580 * jitter, 320, 0.022, 'bandpass', 1.4);
      this.playTone(72 * jitter, 46, 0.04, 'sine', 0.015);
    } else {
      this.playNoise(0.065, 920 * jitter, 420, 0.048, 'bandpass', 1.1);
      this.playTone(95 * jitter, 52, 0.055, 'sine', 0.036);
    }
  }

  public playMeleeSwing(blade: boolean): void {
    if (blade) {
      this.playNoise(0.11, 1850, 520, 0.14, 'bandpass', 1.6);
      this.playTone(540, 220, 0.09, 'sine', 0.05);
    } else {
      this.playNoise(0.15, 760, 210, 0.16, 'bandpass', 1.2);
      this.playTone(230, 88, 0.13, 'triangle', 0.09);
    }
  }

  public playMeleeHit(blade: boolean): void {
    if (blade) {
      // Crisp wet slice + sub punch
      this.playNoise(0.09, 2400, 620, 0.22, 'highpass', 0.8);
      this.playNoise(0.11, 720, 240, 0.18, 'bandpass', 1.3);
      this.playTone(155, 52, 0.09, 'triangle', 0.2);
    } else {
      // Heavy blunt crunch + deep skull thud
      this.playTone(145, 42, 0.14, 'triangle', 0.28);
      this.playTone(95, 36, 0.12, 'sine', 0.22);
      this.playNoise(0.11, 950, 260, 0.22, 'bandpass', 1.1);
    }
  }

  public playDodgeRoll(): void {
    // Gear/cloth brush + boots scrape + landing thud
    this.playNoise(0.14, 1100, 380, 0.12, 'bandpass', 0.9);
    this.playNoise(0.12, 680, 260, 0.09, 'bandpass', 1.3, 0.09);
    this.playTone(115, 52, 0.11, 'sine', 0.12, 0.12);
  }

  public playStealthKill(): void {
    // Fast silent slice + visceral drop
    this.playNoise(0.14, 2100, 420, 0.22, 'bandpass', 1.4);
    this.playTone(185, 44, 0.18, 'sawtooth', 0.18, 0, 0.12);
    this.playTone(92, 34, 0.2, 'sine', 0.22, 0.03);
  }

  public playGunshot(isShotgun: boolean): void {
    if (isShotgun) {
      // Boom chest kick + roaring scatter blast + valley reverb
      this.playTone(210, 40, 0.22, 'sawtooth', 0.34, 0, 0.45);
      this.playTone(110, 32, 0.24, 'sine', 0.32, 0, 0.35);
      this.playNoise(0.36, 2600, 260, 0.44, 'lowpass', 0.7, 0, 0.55);
    } else {
      // Supersonic rifle/pistol crack + powder tail + valley echo
      this.playTone(620, 95, 0.1, 'sawtooth', 0.22, 0, 0.35);
      this.playTone(170, 52, 0.12, 'triangle', 0.2, 0, 0.28);
      this.playNoise(0.24, 3400, 360, 0.34, 'lowpass', 0.8, 0, 0.52);
    }
  }

  public playEmptyClick(): void {
    this.playTone(1950, 980, 0.028, 'triangle', 0.09);
    this.playNoise(0.022, 3200, 1800, 0.06, 'highpass', 1.0, 0.008);
  }

  public playReload(): void {
    // Magazine release -> insert click -> slide rack
    this.playNoise(0.045, 2200, 1100, 0.09, 'bandpass', 2.0, 0);
    this.playTone(460, 620, 0.06, 'triangle', 0.08, 0.14);
    this.playNoise(0.075, 2800, 1400, 0.13, 'bandpass', 2.2, 0.28);
    this.playTone(740, 980, 0.06, 'triangle', 0.1, 0.32);
  }

  public playDoor(): void {
    // Wooden creak + solid deadbolt latch
    this.playTone(185, 132, 0.14, 'triangle', 0.11);
    this.playNoise(0.09, 520, 280, 0.08, 'bandpass', 3.0);
    this.playTone(125, 68, 0.06, 'sine', 0.12, 0.08);
  }

  public playSearchTick(fast: boolean): void {
    const jitter = 0.88 + Math.random() * 0.25;
    if (fast) {
      this.playNoise(0.065, 1900 * jitter, 850, 0.075, 'bandpass', 1.2);
    } else {
      this.playNoise(0.055, 1150 * jitter, 620, 0.042, 'bandpass', 1.5);
    }
  }

  public playCrashClatter(): void {
    this.playNoise(0.32, 2600, 440, 0.28, 'bandpass', 0.7, 0, 0.35);
    this.playTone(860, 320, 0.16, 'triangle', 0.15, 0, 0.25);
    this.playTone(1340, 520, 0.14, 'square', 0.08, 0.03, 0.25);
    this.playTone(580, 210, 0.22, 'sawtooth', 0.11, 0.06, 0.25);
  }

  public playZombieGroan(): void {
    const pitch = 0.86 + Math.random() * 0.28;
    // Dual vocal formant rasp
    this.playTone(108 * pitch, 72 * pitch, 0.36, 'sawtooth', 0.065, 0, 0.18);
    this.playTone(158 * pitch, 112 * pitch, 0.32, 'triangle', 0.05, 0.02, 0.15);
    this.playNoise(0.28, 420 * pitch, 240, 0.045, 'bandpass', 2.4, 0.02);
  }

  public playScreamerShriek(): void {
    // Piercing eerie shriek + valley echo
    this.playTone(620, 1240, 0.2, 'sawtooth', 0.16, 0, 0.5);
    this.playTone(1240, 740, 0.42, 'sawtooth', 0.14, 0.18, 0.55);
    this.playTone(910, 590, 0.45, 'triangle', 0.11, 0.1, 0.45);
    this.playNoise(0.42, 2400, 1100, 0.12, 'bandpass', 2.2, 0.05, 0.45);
  }

  public playBloaterPop(): void {
    // Wet toxic rupture + gas hiss
    this.playTone(150, 34, 0.28, 'sine', 0.32, 0, 0.25);
    this.playNoise(0.24, 900, 220, 0.26, 'bandpass', 1.8, 0, 0.2);
    this.playNoise(0.38, 1800, 520, 0.18, 'highpass', 0.8, 0.08, 0.2);
  }

  public playFirecracker(): void {
    this.playNoise(0.085, 3200, 950, 0.24, 'bandpass', 0.8, 0, 0.35);
    this.playNoise(0.075, 2900, 880, 0.2, 'bandpass', 0.9, 0.09, 0.3);
    this.playNoise(0.08, 3400, 1020, 0.22, 'bandpass', 0.8, 0.19, 0.35);
  }

  public playMolotov(): void {
    // Shattering bottle + igniting fire bloom
    this.playTone(1950, 1250, 0.08, 'triangle', 0.15, 0, 0.25);
    this.playTone(2780, 1640, 0.09, 'sine', 0.12, 0.02, 0.25);
    this.playNoise(0.11, 3600, 1400, 0.2, 'highpass', 1.0, 0, 0.25);
    this.playNoise(0.55, 1100, 260, 0.28, 'lowpass', 0.7, 0.05, 0.35);
  }

  public playDeposit(): void {
    // Heavy supply crate drop + reassuring survival chime
    this.playTone(120, 58, 0.12, 'triangle', 0.18);
    this.playTone(293.66, 293.66, 0.18, 'sine', 0.11, 0.04, 0.25); // D4
    this.playTone(440, 440, 0.26, 'sine', 0.12, 0.13, 0.3); // A4
  }

  public playHurt(): void {
    this.playTone(145, 48, 0.18, 'sawtooth', 0.22);
    this.playTone(90, 38, 0.18, 'sine', 0.24);
    this.playNoise(0.14, 720, 220, 0.16, 'bandpass', 1.2);
  }

  public playTowerSurvey(): void {
    // Resonant lookout survey chord (D4 - F#4 - A4 - D5)
    this.playTone(293.66, 293.66, 0.45, 'triangle', 0.12, 0, 0.45);
    this.playTone(369.99, 369.99, 0.5, 'triangle', 0.12, 0.09, 0.45);
    this.playTone(440.0, 440.0, 0.55, 'triangle', 0.13, 0.18, 0.5);
    this.playTone(587.33, 587.33, 0.75, 'sine', 0.15, 0.28, 0.6);
  }

  public playAttackTelegraph(): void {
    // Distinct combat warning cue: taut high glint + throat snarl
    this.playTone(640, 1280, 0.09, 'triangle', 0.11, 0, 0.12);
    this.playTone(165, 220, 0.09, 'sawtooth', 0.08, 0.01);
  }

  public playParrySwing(): void {
    this.playNoise(0.085, 1650, 720, 0.13, 'bandpass', 1.5);
    this.playTone(380, 760, 0.075, 'triangle', 0.09);
  }

  public playParrySuccess(): void {
    // Crisp metallic clash + valley echo + counter-impact thud
    this.playTone(1180, 1080, 0.18, 'triangle', 0.22, 0, 0.45);
    this.playTone(1775, 1690, 0.22, 'sine', 0.18, 0.01, 0.45);
    this.playTone(2640, 2420, 0.16, 'sine', 0.11, 0.01, 0.4);
    this.playTone(160, 52, 0.14, 'triangle', 0.22);
  }
}
