export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainVal: number,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);

    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  }

  private playNoise(
    duration: number,
    filterFreq: number,
    filterType: BiquadFilterType,
    gainVal: number,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + duration);
  }

  public playFootstep(crouch: boolean): void {
    this.playNoise(0.055, crouch ? 340 : 620, 'lowpass', crouch ? 0.025 : 0.06);
  }

  public playMeleeSwing(blade: boolean): void {
    this.playNoise(0.11, blade ? 2200 : 1100, 'bandpass', 0.14);
    this.playTone(blade ? 320 : 210, 90, 0.1, 'triangle', 0.06);
  }

  public playMeleeHit(blade: boolean): void {
    this.playTone(150, 48, 0.12, 'sawtooth', 0.18);
    this.playNoise(0.09, blade ? 1900 : 750, 'lowpass', 0.22);
  }

  public playStealthKill(): void {
    this.playTone(180, 52, 0.14, 'triangle', 0.22);
    this.playNoise(0.08, 1200, 'bandpass', 0.14);
  }

  public playGunshot(isShotgun: boolean): void {
    if (isShotgun) {
      this.playNoise(0.28, 1100, 'lowpass', 0.36);
      this.playTone(170, 38, 0.2, 'sawtooth', 0.26);
    } else {
      this.playNoise(0.16, 1750, 'bandpass', 0.28);
      this.playTone(260, 55, 0.12, 'square', 0.16);
    }
  }

  public playEmptyClick(): void {
    this.playTone(920, 480, 0.04, 'square', 0.08);
  }

  public playReload(): void {
    this.playTone(540, 740, 0.05, 'triangle', 0.08, 0);
    this.playTone(720, 920, 0.06, 'triangle', 0.09, 0.18);
  }

  public playDoor(): void {
    this.playTone(220, 140, 0.09, 'triangle', 0.09);
  }

  public playSearchTick(fast: boolean): void {
    this.playNoise(0.045, fast ? 1500 : 850, 'bandpass', fast ? 0.07 : 0.035);
  }

  public playCrashClatter(): void {
    this.playNoise(0.32, 2400, 'highpass', 0.32);
    this.playTone(460, 110, 0.24, 'sawtooth', 0.2);
    this.playTone(320, 85, 0.28, 'square', 0.14, 0.06);
  }

  public playZombieGroan(): void {
    const base = 110 + Math.random() * 45;
    this.playTone(base, base * 0.72, 0.34, 'sawtooth', 0.09);
  }

  public playScreamerShriek(): void {
    this.playTone(520, 1180, 0.35, 'sawtooth', 0.24);
    this.playTone(1180, 680, 0.55, 'sawtooth', 0.2, 0.32);
  }

  public playBloaterPop(): void {
    this.playTone(140, 42, 0.32, 'sawtooth', 0.26);
    this.playNoise(0.38, 650, 'lowpass', 0.28);
  }

  public playFirecracker(): void {
    this.playNoise(0.05, 2900, 'highpass', 0.24);
    this.playTone(780, 190, 0.05, 'square', 0.12);
  }

  public playMolotov(): void {
    this.playNoise(0.24, 2600, 'highpass', 0.24);
    this.playNoise(0.45, 550, 'lowpass', 0.2, 0.06);
  }

  public playDeposit(): void {
    this.playTone(440, 660, 0.1, 'sine', 0.12, 0);
    this.playTone(660, 880, 0.16, 'sine', 0.14, 0.09);
  }

  public playHurt(): void {
    this.playTone(190, 65, 0.18, 'sawtooth', 0.22);
  }

  public playTowerSurvey(): void {
    this.playTone(330, 440, 0.14, 'triangle', 0.13, 0);
    this.playTone(440, 587, 0.16, 'triangle', 0.14, 0.12);
    this.playTone(587, 880, 0.28, 'sine', 0.16, 0.25);
  }

  public playAttackTelegraph(): void {
    this.playTone(230, 390, 0.14, 'sawtooth', 0.08);
    this.playNoise(0.11, 1400, 'bandpass', 0.06);
  }

  public playParrySwing(): void {
    this.playNoise(0.08, 1900, 'bandpass', 0.1);
    this.playTone(360, 540, 0.07, 'triangle', 0.08);
  }

  public playParrySuccess(): void {
    this.playTone(980, 1420, 0.12, 'triangle', 0.22, 0);
    this.playTone(1480, 740, 0.22, 'sine', 0.18, 0.03);
    this.playNoise(0.12, 2600, 'highpass', 0.2);
  }
}
