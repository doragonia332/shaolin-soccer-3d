export class AudioEngine {
  constructor() {
    this.sfxEnabled = true;
    this.bgmEnabled = true;
    this.ctx = null;
    this.bgmTimer = null;
    this.step = 0;
    this.duck = 1.0;
    this.isRunningFn = () => false;
  }

  init() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.bgmEnabled && !this.bgmTimer) this.startBGM();
  }

  startBGM() {
    if (this.bgmTimer) return;
    const tempoMs = 138;
    const lead = [
      62, 0, 65, 67, 69, 0, 67, 65,
      62, 0, 69, 0, 74, 72, 69, 67,
      65, 0, 67, 69, 72, 0, 69, 67,
      69, 72, 74, 0, 76, 74, 72, 69,
      74, 0, 74, 72, 69, 0, 67, 65,
      62, 65, 67, 69, 74, 0, 72, 69,
      67, 0, 65, 62, 60, 0, 62, 65,
      69, 0, 67, 65, 62, 0, 0, 0,
    ];
    const bass = [
      38, 38, 0, 38, 41, 0, 43, 0,
      38, 38, 0, 45, 43, 0, 41, 0,
      41, 41, 0, 41, 43, 0, 45, 0,
      45, 45, 0, 45, 43, 0, 41, 0,
      38, 38, 0, 38, 45, 0, 43, 0,
      38, 38, 0, 41, 43, 0, 45, 0,
      43, 43, 0, 41, 36, 0, 38, 0,
      45, 0, 43, 41, 38, 38, 45, 0,
    ];
    const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

    this.bgmTimer = setInterval(() => {
      if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const idx = this.step % lead.length;
      this.step++;
      const now = this.ctx.currentTime;
      const volMul = this.duck * (this.isRunningFn() ? 1.0 : 0.45);

      const ln = lead[idx];
      if (ln > 0) {
        const osc = this.ctx.createOscillator();
        const filt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(midiToFreq(ln), now);
        filt.type = 'bandpass';
        filt.frequency.value = 1450;
        filt.Q.value = 1.6;
        g.gain.setValueAtTime(0.055 * volMul, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
        osc.start(now); osc.stop(now + 0.14);
      }

      const bn = bass[idx];
      if (bn > 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(midiToFreq(bn), now);
        g.gain.setValueAtTime(0.09 * volMul, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(g); g.connect(this.ctx.destination);
        osc.start(now); osc.stop(now + 0.13);
      }

      const beat = idx % 8;
      if (beat === 0 || beat === 3 || beat === 4) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(125, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.1);
        g.gain.setValueAtTime(0.11 * volMul, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(g); g.connect(this.ctx.destination);
        osc.start(now); osc.stop(now + 0.12);
      }
      if (beat === 2 || beat === 6) {
        this.playNoiseRaw(0.06, 0.045 * volMul, 1600);
      }
    }, tempoMs);
  }

  playNoiseRaw(dur, vol, highpass) {
    if (!this.ctx) return;
    const bufSize = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = highpass;
    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter); filter.connect(gain); gain.connect(this.ctx.destination);
    src.start(now);
  }

  playTone(freq, endFreq, dur, type = 'sawtooth', vol = 0.14) {
    if (!this.sfxEnabled) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(now); osc.stop(now + dur);
  }

  playNoise(dur, vol = 0.18, highpass = 400) {
    if (!this.sfxEnabled) return;
    this.init();
    this.playNoiseRaw(dur, vol, highpass);
  }

  hit(heavy = false) {
    this.playTone(heavy ? 180 : 260, 45, heavy ? 0.18 : 0.1, 'triangle', heavy ? 0.25 : 0.15);
    this.playNoise(heavy ? 0.16 : 0.08, heavy ? 0.22 : 0.12, heavy ? 350 : 900);
  }
  kick() {
    this.playTone(220, 60, 0.12, 'sine', 0.22);
    this.playNoise(0.07, 0.12, 1200);
  }
  superFreeze() {
    this.duck = 0.18;
    this.playTone(135, 30, 0.75, 'sawtooth', 0.28);
    this.playTone(540, 1500, 0.35, 'sine', 0.13);
    this.playNoise(0.35, 0.2, 600);
  }
  superUnleash() {
    this.duck = 1.0;
    this.playTone(90, 440, 0.26, 'sawtooth', 0.24);
    this.playNoise(0.45, 0.28, 300);
  }
  ko() {
    this.playTone(440, 110, 0.45, 'square', 0.2);
    this.playNoise(0.3, 0.22, 500);
  }
  goal() {
    this.playTone(523, 523, 0.12, 'square', 0.12);
    setTimeout(() => this.playTone(659, 659, 0.12, 'square', 0.12), 110);
    setTimeout(() => this.playTone(784, 1046, 0.35, 'square', 0.15), 220);
  }
  charge() {
    this.playTone(280, 560, 0.14, 'sine', 0.07);
  }
}
