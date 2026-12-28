// Lightweight procedural Web Audio engine for rally soundscape (engine, snow/ice hiss, wind, countdown, finish)
export class RallyAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.started = false;
    this.master = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.surfaceFilter = null;
    this.surfaceGain = null;
  }

  init() {
    if (this.started) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.34 : 0.0;
      this.master.connect(this.ctx.destination);

      // Engine harmonic pair (boxer-like rally purr)
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      const engFilter = this.ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 340;
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 62;
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 124;
      this.engineOsc1.connect(engFilter);
      this.engineOsc2.connect(engFilter);
      engFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Shared white noise buffer for wind & snow/ice tire hiss
      const bufLen = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 500;
      this.windFilter.Q.value = 0.9;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.0;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.master);
      windSrc.start();

      const surfSrc = this.ctx.createBufferSource();
      surfSrc.buffer = buf;
      surfSrc.loop = true;
      this.surfaceFilter = this.ctx.createBiquadFilter();
      this.surfaceFilter.type = 'bandpass';
      this.surfaceFilter.frequency.value = 950;
      this.surfaceFilter.Q.value = 0.7;
      this.surfaceGain = this.ctx.createGain();
      this.surfaceGain.gain.value = 0.0;
      surfSrc.connect(this.surfaceFilter);
      this.surfaceFilter.connect(this.surfaceGain);
      this.surfaceGain.connect(this.master);
      surfSrc.start();

      this.started = true;
    } catch {
      this.started = false;
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.34 : 0.0, this.ctx.currentTime, 0.06);
    }
    return this.enabled;
  }

  update(speedNorm, drifting, surface, boosting, active) {
    if (!this.started || !this.ctx) return;
    if (this.ctx.state === 'suspended' && this.enabled) {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;
    const gearMod = ((speedNorm * 4.2) % 1.0);
    const pitch = active ? 56 + speedNorm * 145 + gearMod * 36 + (boosting ? 40 : 0) : 44;

    this.engineOsc1.frequency.setTargetAtTime(pitch, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(pitch * 1.98, now, 0.05);
    this.engineGain.gain.setTargetAtTime(active ? 0.14 + speedNorm * 0.18 + (boosting ? 0.08 : 0) : 0.04, now, 0.08);

    this.windFilter.frequency.setTargetAtTime(320 + speedNorm * 1100, now, 0.1);
    this.windGain.gain.setTargetAtTime(active ? speedNorm * speedNorm * 0.22 : 0.02, now, 0.1);

    const onIce = surface === 'ICE RUT' || surface === 'MELTWATER';
    this.surfaceFilter.frequency.setTargetAtTime(onIce ? 2100 : 760, now, 0.08);
    const surfAmt = active ? speedNorm * (drifting ? 0.32 : onIce ? 0.14 : 0.09) : 0.0;
    this.surfaceGain.gain.setTargetAtTime(surfAmt, now, 0.08);
  }

  beep(freq = 520, dur = 0.16) {
    if (!this.started || !this.enabled || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.18, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start();
    osc.stop(this.ctx.currentTime + dur + 0.02);
  }

  finishChord() {
    if (!this.started || !this.enabled || !this.ctx) return;
    const freqs = [392, 493.88, 587.33, 783.99];
    freqs.forEach((f, i) => {
      setTimeout(() => this.beep(f, 0.65), i * 85);
    });
  }
}
