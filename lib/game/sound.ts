// The game's sounds, made on the spot with the browser's own synthesizer. Only the voices are files (public/game/voice).

/** What a mouth does right now, each 0..1: open (a), wide (e, i, s), round (o, u). */
export type Mouth = { open: number; wide: number; round: number };

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private on = true;
  private voice: HTMLAudioElement | null = null;
  private engines: AudioNode[] = [];
  private ear: AnalyserNode | null = null; // listens to the voice that is speaking: lips follow it
  private bins = new Uint8Array(512);
  private loud = 90;
  private silent = 0; // until when somebody speaks whose voice can't be played

  /** Browsers only allow sound after a click or a key press, so this is called from one. */
  wake() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      this.out = this.ctx.createGain();
      this.out.gain.value = this.on ? 0.5 : 0;
      this.out.connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      for (const [f, v] of [[55, 0.035], [82.6, 0.018]]) {
        const o = this.ctx.createOscillator(); // the building's hum
        const g = this.ctx.createGain();
        o.frequency.value = f;
        g.gain.value = v;
        o.connect(g).connect(this.out);
        o.start();
      }
    }
    void this.ctx.resume();
  }

  set(on: boolean) {
    this.on = on;
    if (this.voice && !this.ear) this.voice.muted = !on;
    if (this.speaker) this.speaker.gain.value = on ? 1 : 0;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.05);
  }

  private tone(from: number, to: number, secs: number, vol: number, type: OscillatorType = "sine", delay = 0) {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + secs);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + secs + 0.05);
  }

  private hiss(freq: number, secs: number, vol: number, delay = 0) {
    if (!this.ctx || !this.out || !this.noise) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    s.buffer = this.noise;
    s.loop = secs > 1;
    f.type = "lowpass";
    f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.5, secs);
  }

  step(loud: number) { this.hiss(320, 0.09, 0.3 * loud); }
  door() { this.hiss(900, 0.9, 0.35); this.tone(70, 130, 0.8, 0.25, "sawtooth"); }
  vault() { this.hiss(400, 2.2, 0.5); this.tone(40, 70, 2.2, 0.4, "sawtooth"); this.tone(900, 700, 0.12, 0.2, "square"); }
  /** Seven steps going away, and a door far off: somebody has gone to lunch. Takes about 4 seconds. */
  leaves() {
    for (let i = 0; i < 7; i++) this.hiss(320 - i * 18, 0.1, 0.5 * (0.08 / 0.5) ** (i / 6), i * 0.45);
    this.hiss(500, 0.7, 0.07, 3.3);
    this.tone(70, 110, 0.6, 0.05, "sawtooth", 3.3);
  }
  /** The big switch of a whole building. */
  blackout() { this.hiss(700, 0.16, 0.5); this.tone(120, 36, 0.35, 0.4, "square"); this.hiss(220, 1, 0.25, 0.05); }
  /** One slow breath of somebody who sleeps. */
  breath() {
    if (!this.ctx || !this.out || !this.noise) return;
    for (const [from, secs, freq, vol] of [[0, 0.5, 520, 0.07], [0.6, 0.7, 340, 0.1]]) {
      const t = this.ctx.currentTime + from;
      const [s, f, g] = [this.ctx.createBufferSource(), this.ctx.createBiquadFilter(), this.ctx.createGain()];
      s.buffer = this.noise;
      s.loop = true;
      f.type = "bandpass";
      f.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + secs * 0.45);
      g.gain.linearRampToValueAtTime(0.0001, t + secs);
      s.connect(f).connect(g).connect(this.out);
      s.start(t);
      s.stop(t + secs);
    }
  }
  /** A heavy part comes to rest, behind glass. */
  settle() { this.tone(120, 38, 0.45, 0.28, "square"); this.hiss(900, 0.4, 0.3); }
  /** Something from outside knocks, twice. */
  signal() { for (const d of [0, 0.2]) this.tone(1320, 1320, 0.09, 0.14, "square", d); }
  laser() { this.tone(1400, 90, 0.7, 0.2, "sawtooth"); }
  print() { this.tone(210, 190, 0.09, 0.09, "square"); this.hiss(2600, 0.1, 0.16); }
  beep() { this.tone(880, 880, 0.12, 0.16, "square"); }
  clank() { this.tone(180, 42, 0.5, 0.5, "square"); this.hiss(1800, 0.5, 0.7); }

  /** The engines: a roar that grows thinner with the air, `secs` long. */
  launch(secs: number) {
    if (!this.ctx || !this.out || !this.noise) return;
    const t = this.ctx.currentTime;
    for (const [freq, vol] of [[620, 0.75], [150, 1]]) {
      const s = this.ctx.createBufferSource();
      const f = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      s.buffer = this.noise;
      s.loop = true;
      f.type = "lowpass";
      f.frequency.setValueAtTime(freq, t);
      f.frequency.linearRampToValueAtTime(freq * 0.35, t + secs);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 1.2);
      g.gain.linearRampToValueAtTime(vol * 0.28, t + secs - 0.4);
      g.gain.linearRampToValueAtTime(0.0001, t + secs);
      s.connect(f).connect(g).connect(this.out);
      s.start(t);
      s.stop(t + secs + 0.1);
      this.engines.push(g);
    }
  }
  quiet() {
    for (const n of this.engines) n.disconnect();
    this.engines = [];
  }

  /** The click of the radio in the agent's ear. */
  squelch() { this.hiss(3800, 0.09, 0.1); this.tone(1900, 1500, 0.05, 0.05, "square"); }

  /** A recorded voice. Resolves when it has finished, at once if it can't be played: the words are on the page too. */
  say(lang: string, clip: string): Promise<void> {
    this.hush();
    const a = (this.voice = new Audio(`/game/voice/${lang}/${clip}.mp3`));
    this.silent = 0;
    this.loud = 90;
    if (this.ctx) {
      if (!this.ear) {
        this.ear = this.ctx.createAnalyser();
        this.ear.fftSize = 1024;
        this.ear.smoothingTimeConstant = 0.45;
        this.speaker = this.ctx.createGain(); // sound off is after the ear: lips still move
        this.speaker.gain.value = this.on ? 1 : 0;
        this.ear.connect(this.speaker).connect(this.ctx.destination);
      }
      this.ctx.createMediaElementSource(a).connect(this.ear);
    } else a.muted = !this.on;
    const lost = () => void (this.voice === a && (this.silent = performance.now() + 5000));
    return new Promise((done) => {
      a.onended = a.onpause = () => done();
      a.onerror = () => (lost(), done());
      a.play().catch(() => (lost(), done()));
    });
  }
  private speaker: GainNode | null = null;

  /** How far the voice is, 0..1. null: nobody speaks, or the clip can't be played. */
  spoken(): number | null {
    const v = this.voice;
    return v && v.duration > 0 && !v.paused ? v.currentTime / v.duration : null;
  }

  /** The mouth of whoever is speaking, from the sound itself. */
  mouth(): Mouth {
    const now = performance.now();
    if (now < this.silent) {
      const s = now / 1000;
      return { open: Math.max(0, 0.3 + 0.35 * Math.sin(s * 11.3) + 0.35 * Math.sin(s * 17.9 + 1)), wide: Math.max(0, Math.sin(s * 5.1)) * 0.6, round: Math.max(0, -Math.sin(s * 5.1)) * 0.5 };
    }
    if (!this.ear || !this.ctx || !this.voice || this.voice.paused || this.voice.ended) return { open: 0, wide: 0, round: 0 };
    this.ear.getByteFrequencyData(this.bins);
    const band = (from: number, to: number) => {
      const [a, b] = [from, to].map((f) => Math.round((f * this.ear!.fftSize) / this.ctx!.sampleRate));
      let sum = 0;
      for (let i = a; i <= b; i++) sum += this.bins[i];
      return sum / (b - a + 1);
    };
    const [low, first, second, hiss] = [band(180, 420), band(480, 1000), band(1700, 2800), band(3600, 6500)];
    const all = Math.max(low, first, second);
    this.loud = Math.max(all, this.loud * 0.996, 60);
    const level = Math.max(0, all / this.loud - 0.35) / 0.65;
    const share = (x: number) => Math.max(0, Math.min(1, x));
    return {
      open: level * share(0.95 + (first - low) / 80),
      wide: Math.min(1, level * share((second - first) / 50 + 0.7) + 0.5 * share((hiss - first) / 50)),
      round: level * share((low - Math.max(first, second)) / 45 - 0.35),
    };
  }
  hush() {
    this.voice?.pause();
    this.voice = null;
  }

  good() { [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.22, 0.2, "triangle", i * 0.09)); }
  bad() { this.tone(200, 140, 0.25, 0.18, "square"); }
  use() { this.tone(660, 990, 0.09, 0.12, "triangle"); }
  /** The sleep patch goes on. */
  patch() { this.hiss(2400, 0.22, 0.22); this.tone(520, 180, 0.3, 0.08, "sine", 0.05); }
  /** Somebody sinks to the floor: knees first, then the rest. */
  fall() { this.hiss(260, 0.18, 0.55); this.tone(95, 48, 0.2, 0.3); }
  /** A tape winds itself into place. */
  tape() { this.hiss(3000, 0.5, 0.08); this.tone(300, 1500, 0.45, 0.06, "sawtooth"); this.tone(1200, 1200, 0.06, 0.12, "square", 0.5); }
  notice() { this.tone(440, 620, 0.16, 0.2, "triangle"); }
  caught() { [0, 0.22, 0.44].forEach((d) => this.tone(740, 480, 0.2, 0.25, "square", d)); }

  close() {
    this.hush();
    void this.ctx?.close();
    this.ctx = this.ear = null;
  }
}
