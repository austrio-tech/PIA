// The game's sounds, made on the spot with the browser's own synthesizer. Only the voices are files (public/game/voice).

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private on = true;
  private voice: HTMLAudioElement | null = null;
  private engines: AudioNode[] = [];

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
    if (this.voice) this.voice.muted = !on;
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

  private hiss(freq: number, secs: number, vol: number) {
    if (!this.ctx || !this.out || !this.noise) return;
    const t = this.ctx.currentTime;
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
    a.muted = !this.on;
    return new Promise((done) => {
      a.onended = a.onerror = a.onpause = () => done();
      a.play().catch(() => done());
    });
  }
  hush() {
    this.voice?.pause();
    this.voice = null;
  }

  good() { [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.22, 0.2, "triangle", i * 0.09)); }
  bad() { this.tone(200, 140, 0.25, 0.18, "square"); }
  use() { this.tone(660, 990, 0.09, 0.12, "triangle"); }
  notice() { this.tone(440, 620, 0.16, 0.2, "triangle"); }
  caught() { [0, 0.22, 0.44].forEach((d) => this.tone(740, 480, 0.2, 0.25, "square", d)); }

  close() {
    this.hush();
    void this.ctx?.close();
    this.ctx = null;
  }
}
