// Musiques 8-bits composées pour les mini-jeux, jouées en direct par WebAudio (aucun fichier).
// Le tempo monte avec setIntensity(0..1).
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
// "note:durée" en pas ; "-" = silence
const line = (s) => s.trim().split(/\s+/).flatMap((tok) => {
  const [n, d] = tok.split(':'); const len = +(d || 1);
  return [n === '-' ? 0 : { m: +n, len }, ...Array(len - 1).fill(0)];
});

export const SONGS = {
  // Hallucination Invader : basse têtue, menace qui s'emballe (mi mineur)
  invaders: {
    bpm: [126, 196], stepsPerBeat: 4,
    bass: line(`40 - 40 52 - 40 47 - 40 - 40 52 - 50 47 43
                40 - 40 52 - 40 47 - 40 - 40 52 - 50 47 43
                36 - 36 48 - 36 43 - 36 - 36 48 - 47 43 41
                38 - 38 50 - 38 45 - 35 - 35 47 - 45 42 39`),
    lead: line(`- - 71:2 76 - 79:3 78 76 - 74 - 71:2
                - - 71:2 76 - 83:3 81 79 - 78 - 76:2
                - - 72:2 76 - 79:3 78 79 - 81 - 84:2
                83:2 81 78 - 74:2 78 75:4 71:2 - -`),
    arp: [[64, 67, 71], [64, 67, 71], [60, 64, 67], [62, 66, 69]],
    drums: 'k.h.s.hkk.h.s.hh'
  },
  // Cale en vrac : chant de marin en 6/8 (ré dorien)
  cale: {
    bpm: [104, 150], stepsPerBeat: 6,
    bass: line(`38:3 45:3 38:3 45:3  36:3 43:3 36:3 43:3  38:3 45:3 41:3 45:3  33:3 40:3 45:3 40:3
                41:3 48:3 41:3 48:3  36:3 43:3 40:3 43:3  34:3 41:3 36:3 43:3  38:3 45:3 38:6`),
    lead: line(`74:2 76 77:2 74 81:3 77:2 76  79:2 76 72:2 74 76:3 72:3  74:2 77 81:2 84 83:2 81 79:2 77  76:2 73 76:2 79 81:6
                84:2 81 77:2 81 84:3 86:2 84  83:2 79 76:2 79 83:3 79:3  82:2 77 74:2 77 79:2 76 72:2 76  74:3 69:2 72 74:6`),
    arp: [[62, 65, 69], [60, 64, 67], [62, 65, 69], [61, 64, 69], [65, 69, 72], [60, 64, 67], [62, 65, 70], [62, 65, 69]],
    drums: 'k..h.hs..h.h'
  }
};

export class ChipTune {
  constructor(audio) { this.audio = audio; this.timer = null; this.intensity = 0; }

  play(name) {
    this.stop();
    const A = this.audio;
    if (!A || !A.musicEnabled || !A.ensure()) return;
    const ctx = A.ctx;
    this.song = SONGS[name]; this.ctx = ctx; this.step = 0; this.intensity = 0;
    this.out = ctx.createGain();
    this.out.gain.value = Math.max(0.0001, A.musicLevel * 0.95);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6800;
    this.out.connect(lp).connect(A.master);
    if (!this.noise || this.noise.sampleRate !== ctx.sampleRate) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    this.next = ctx.currentTime + 0.08;
    this.timer = setInterval(() => this._fill(), 40);
  }

  setIntensity(v) { this.intensity = Math.max(0, Math.min(1, v)); }

  stop() {
    clearInterval(this.timer); this.timer = null;
    if (this.out) {
      const o = this.out, t = this.ctx.currentTime;
      o.gain.cancelScheduledValues(t); o.gain.setTargetAtTime(0.0001, t, 0.05);
      setTimeout(() => o.disconnect(), 400);
      this.out = null;
    }
  }

  _voice(type, m, t, dur, vol, slide = 0) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(hz(m), t);
    if (slide) o.frequency.exponentialRampToValueAtTime(hz(m + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.setValueAtTime(vol * 0.75, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02);
  }

  _hit(t, dur, vol, freq, type) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t); s.stop(t + dur + 0.02);
  }

  _fill() {
    const S = this.song, now = this.ctx.currentTime;
    if (this.next < now - 0.3) this.next = now + 0.05; // retour d'un onglet en veille
    while (this.next < now + 0.16) {
      const bpm = S.bpm[0] + (S.bpm[1] - S.bpm[0]) * this.intensity;
      const d = 60 / bpm / S.stepsPerBeat, t = this.next, i = this.step;
      const b = S.bass[i % S.bass.length], l = S.lead[i % S.lead.length], dr = S.drums[i % S.drums.length];
      if (b) this._voice('triangle', b.m, t, Math.max(0.09, b.len * d * 0.92), 0.34);
      if (l) this._voice('square', l.m, t, Math.max(0.07, l.len * d * 0.94), 0.095);
      if (this.intensity > 0.3) { // l'arpège entre quand la tension monte
        const bar = S.arp[Math.floor((i % S.bass.length) / S.drums.length) % S.arp.length];
        this._voice('square', bar[i % 3] + 12, t, d * 0.8, 0.028 + 0.03 * this.intensity);
      }
      if (dr === 'k') this._voice('sine', 45, t, 0.13, 0.42, -22);
      else if (dr === 's') this._hit(t, 0.12, 0.2, 1500, 'highpass');
      else if (dr === 'h') this._hit(t, 0.035, 0.08, 6500, 'highpass');
      this.next += d; this.step++;
    }
  }
}
