// Bruitages 100 % synthétisés en WebAudio — zéro dépendance externe.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.waterGain = null;
    this.waterFilter = null;
    this.swellGain = null;
    this.swellFilter = null;
    this.hissGain = null;
    this.hissFilter = null;
    this.music = null;
    this.musicB = null;
    this.musicActive = null;
    this.ocean = null;
    this.oceanFailed = false;
    this.musicEnabled = true;
    this.tracks = [
      'assets/audio/music1.mp3',
      'assets/audio/music2.mp3',
      'assets/audio/music3.mp3',
      'assets/audio/music4.mp3'
    ];
    this.trackIndex = -1;
    this.sfxGain = null;
    const _loadVol = (key, def) => {
      try {
        const v = parseFloat(localStorage.getItem(key));
        return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : def;
      } catch (e) { return def; }
    };
    // Défaut musique abaissé (0,85 -> 0,55) : moins de craquements/clipping sur les
    // haut-parleurs Samsung à plein volume (la musique HTMLAudio est hors compresseur).
    // Une valeur réglée manuellement dans la Pause reste prioritaire (localStorage).
    this.musicLevel = _loadVol('ccr_vol_music', 0.55);
    this.sfxLevel = _loadVol('ccr_vol_sfx', 0.45);
    this.rigGain = null;
    this.rigFilter = null;
    this.rigOsc = null;
    this.rigOscGain = null;
    this.turboOsc = null;
    this.turboGain = null;
    this.turboSub = null;
    this.turboSubGain = null;
    this.creakTimer = 0;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        // Bus SFX (vagues, voiles, turbo…) : gain par défaut 0,45, réglable dans la Pause.
        // La musique (éléments HTMLAudio) passe hors graphe WebAudio : elle n'est donc
        // jamais écrasée par le compresseur des basses synthétisées.
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxLevel;
        this.sfxGain.connect(this.master);
        // Compresseur limiteur : évite toute saturation quand tous les sons jouent ensemble
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 18;
        comp.ratio.value = 8;
        comp.attack.value = 0.003;
        comp.release.value = 0.25;
        this.master.connect(comp).connect(this.ctx.destination);
      } catch (e) {
        this.ctx = null;
        return false;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(muted ? 0 : 0.5, this.ctx.currentTime);
    if (this.music) this.music.volume = muted ? 0 : this.musicLevel;
    if (this.musicB) this.musicB.volume = muted ? 0 : this.musicLevel;
    if (this.ocean) this.ocean.volume = muted ? 0 : this.sfxLevel;
  }

  setMusicVolume(v) {
    this.musicLevel = Math.max(0, Math.min(1, v));
    try { localStorage.setItem('ccr_vol_music', String(this.musicLevel)); } catch (e) { /* ignore */ }
    for (const el of [this.music, this.musicB]) {
      if (el) {
        clearInterval(el._fadeTimer);
        el.volume = this.muted ? 0 : this.musicLevel;
      }
    }
  }

  setSfxVolume(v) {
    this.sfxLevel = Math.max(0, Math.min(1, v));
    try { localStorage.setItem('ccr_vol_sfx', String(this.sfxLevel)); } catch (e) { /* ignore */ }
    if (this.sfxGain && this.ctx) this.sfxGain.gain.setTargetAtTime(this.sfxLevel, this.ctx.currentTime, 0.1);
    if (this.ocean) this.ocean.volume = this.muted ? 0 : this.sfxLevel;
  }

  _tone(freq, dur, type = 'sine', vol = 0.4, slideTo = null, delay = 0) {
    if (!this.ensure()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  _noise(dur, vol = 0.35, filterFreq = 800, delay = 0) {
    if (!this.ensure()) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter).connect(gain).connect(this.sfxGain);
    src.start(t0);
  }

  // Corne de brume : vrai enregistrement (assets/audio/foghorn.mp3) routé dans le bus SFX
  // avec gain puissant ; anti-superposition (pas de redémarrage tant qu'elle sonne) ;
  // repli sur la synthèse historique si le fichier est absent/en erreur.
  horn() {
    if (!this.ensure()) { this._synthHorn(); return; }
    try {
      if (!this._fogEl) {
        this._fogEl = new Audio('assets/audio/foghorn.mp3');
        this._fogEl.volume = 1;
        const src = this.ctx.createMediaElementSource(this._fogEl);
        const fogGain = this.ctx.createGain();
        fogGain.gain.value = 2.8; // corne renforcée (+~4 dB) : audible malgré la musique/mer, le limiteur évite la saturation
        src.connect(fogGain).connect(this.sfxGain);
        this._fogEl.addEventListener('error', () => { this._fogFailed = true; }, { once: true });
      }
      if (this._fogFailed) { this._synthHorn(); return; }
      if (!this._fogEl.paused && !this._fogEl.ended) return; // déjà en train de sonner : pas de superposition
      this._fogEl.currentTime = 0;
      this._fogEl.play().catch(() => { this._synthHorn(); });
    } catch (e) {
      this._synthHorn();
    }
  }

  _synthHorn() {
    this._tone(110, 1.1, 'sawtooth', 0.5);
    this._tone(165, 1.1, 'sawtooth', 0.32);
    this._tone(55, 1.1, 'sine', 0.5);
  }

  ring() { // Anneau de rhum ramassé : clink de bouteille + glouglou de fût + étincelle (significatif, zéro glissando boing)
    this._tone(1318, 0.18, 'sine', 0.26);
    this._tone(1975, 0.12, 'sine', 0.11, null, 0.02);
    this._tone(146, 0.1, 'sine', 0.24);
    this._tone(118, 0.09, 'sine', 0.16, null, 0.1);
    this._tone(1568, 0.14, 'sine', 0.15, null, 0.07);
    this._noise(0.05, 0.12, 4200);
  }

  splash() { this._noise(0.35, 0.3, 1200); }

  bump() { // Collision rocher : coup sourd de coque (grave fixe + craquement), zéro glissando
    this._tone(65, 0.16, 'sine', 0.34);
    this._noise(0.2, 0.32, 420);
    this._noise(0.06, 0.16, 1800, 0.01);
  }

  krakenBump() { // Choc de la coque contre le Kraken : masse molle et énorme
    this._tone(41, 0.5, 'sine', 0.5);
    this._tone(78, 0.18, 'triangle', 0.34);
    this._noise(0.35, 0.42, 300);
    this._noise(0.12, 0.24, 1400, 0.01);
    this._noise(0.7, 0.2, 700, 0.08);
  }

  trick() { // Figure réussie sur la vague
    this._tone(523, 0.12, 'triangle', 0.3);
    this._tone(659, 0.12, 'triangle', 0.3, null, 0.09);
    this._tone(784, 0.2, 'triangle', 0.32, null, 0.18);
    this._noise(0.3, 0.18, 1800, 0.05);
  }

  mutiny() { // Tintamarre de mutinerie
    for (let i = 0; i < 5; i++) {
      this._noise(0.12, 0.3, 2500, i * 0.14);
      this._tone(180 + Math.random() * 120, 0.12, 'square', 0.16, null, i * 0.14);
    }
  }

  kraken() { // Fin de partie : grondement grave constant sous le bruit de fond (zéro descente boing)
    this._tone(55, 1.2, 'sine', 0.3);
    this._tone(82.5, 1.1, 'sine', 0.14, null, 0.1);
    this._noise(1.2, 0.22, 220, 0.1);
  }

  thunder() {
    this._noise(1.4, 0.32, 220);
    this._tone(58, 0.8, 'sine', 0.26);
  }

  _pinkBuffer(seconds = 3) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.0990460;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.05) * 0.35;
    }
    return buffer;
  }

  // Bruit brun (intégration du bruit blanc) avec fondu de boucle sur 0,5 s : sans couture audible
  _brownBuffer(seconds = 6) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) * 0.998;
      data[i] = Math.max(-1, Math.min(1, last * 3.5));
    }
    const fade = Math.floor(this.ctx.sampleRate * 0.5);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      data[i] = data[i] * k + data[len - fade + i] * (1 - k);
    }
    return buffer;
  }

  // ---- Sillage continu : bruit rose filtré modulé par la vitesse (et les sauts) ----
  _startWater() {
    if (!this.ctx || this.waterGain) return;
    const buffer = this._pinkBuffer(3);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'lowpass';
    this.waterFilter.frequency.value = 420;
    this.waterFilter.Q.value = 0.5;
    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0;
    src.connect(this.waterFilter).connect(this.waterGain).connect(this.sfxGain);
    src.start();
  }

  // speedNorm : vitesse / vitesse max (0..~1,5) ; airborne01 : 1 en plein saut
  setWater(speedNorm = 0, airborne01 = 0) {
    if (!this.ctx || !this.master) return;
    this._startWater();
    const s = Math.max(0, Math.min(1.5, speedNorm));
    const target = s * 0.22 * (1 - airborne01 * 0.5);
    const t = this.ctx.currentTime;
    this.waterGain.gain.setTargetAtTime(this.muted ? 0 : target, t, 0.18);
    this.waterFilter.frequency.setTargetAtTime(260 + s * 560, t, 0.25);
  }

  // ---- Houle océanique longue : grondement grave + chuintement d'écume, respirant lentement ----
  // Deux LFO désynchronisés (0,11 Hz et 0,17 Hz → cycles de ~9 s et ~6 s) modulent
  // en permanence les gains et les fréquences de coupure des deux couches.
  _startSwell() {
    if (!this.ctx || this.swellGain) return;
    // Couche grave : bruit brun en boucle -> passe-bas profond
    const deep = this.ctx.createBufferSource();
    deep.buffer = this._brownBuffer(6);
    deep.loop = true;
    this.swellFilter = this.ctx.createBiquadFilter();
    this.swellFilter.type = 'lowpass';
    this.swellFilter.frequency.value = 210;
    this.swellFilter.Q.value = 0.4;
    this.swellGain = this.ctx.createGain();
    this.swellGain.gain.value = 0;
    deep.connect(this.swellFilter).connect(this.swellGain).connect(this.sfxGain);
    deep.start();
    // Couche écume : bruit rose -> passe-bande chuintant
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this._pinkBuffer(4);
    hiss.loop = true;
    this.hissFilter = this.ctx.createBiquadFilter();
    this.hissFilter.type = 'bandpass';
    this.hissFilter.frequency.value = 750;
    this.hissFilter.Q.value = 0.6;
    this.hissGain = this.ctx.createGain();
    this.hissGain.gain.value = 0;
    hiss.connect(this.hissFilter).connect(this.hissGain).connect(this.sfxGain);
    hiss.start();
    // LFO lents désynchronisés branchés sur les AudioParams (gain + fréquences)
    const lfo1 = this.ctx.createOscillator();
    lfo1.type = 'sine';
    lfo1.frequency.value = 0.11;
    const lfo2 = this.ctx.createOscillator();
    lfo2.type = 'sine';
    lfo2.frequency.value = 0.17;
    const link = (osc, depth, param) => {
      const g = this.ctx.createGain();
      g.gain.value = depth;
      osc.connect(g).connect(param);
    };
    link(lfo1, 0.030, this.swellGain.gain);
    link(lfo2, 0.018, this.swellGain.gain);
    link(lfo1, 40, this.swellFilter.frequency);
    link(lfo2, 25, this.swellFilter.frequency);
    link(lfo2, 0.012, this.hissGain.gain);
    link(lfo1, 150, this.hissFilter.frequency);
    lfo1.start();
    lfo2.start();
    this._swellLFOs = [lfo1, lfo2];
  }

  // Adaptation dynamique : plus ample et plus grave face au vent / bateau lent,
  // intensifiée en Tempête Électrique ou par vent fort (windNorm Open-Meteo).
  setSwell({ speedNorm = 0.5, headWind = 0, storm = false, windNorm = 0.6 } = {}) {
    if (!this.ctx || !this.master) return;
    this._startSwell();
    const s = Math.max(0, Math.min(1.5, speedNorm));
    const hw = Math.max(0, Math.min(1, headWind));
    const wn = Math.max(0, Math.min(1.8, windNorm));
    const t = this.ctx.currentTime;
    // Base grave : calme de fond, + face au vent (on entend l'océan respirer autour de la coque),
    // + tempête, + vent fort ; légèrement atténuée à pleine vitesse (le sillage prend le relais)
    const deepBase = 0.045 + hw * 0.13 + (storm ? 0.15 : 0) + wn * 0.05 - s * 0.015;
    const hissBase = 0.015 + hw * 0.05 + (storm ? 0.06 : 0) + wn * 0.02;
    this.swellGain.gain.setTargetAtTime(this.muted ? 0 : Math.max(0.02, deepBase), t, 0.6);
    this.hissGain.gain.setTargetAtTime(this.muted ? 0 : Math.max(0.006, hissBase), t, 0.6);
    // Plus grave et profond face au vent / en tempête : coupure abaissée ; vent fort l'élargit
    const deepFreq = 210 + wn * 70 + (storm ? 60 : 0) - hw * 70;
    this.swellFilter.frequency.setTargetAtTime(Math.max(110, deepFreq), t, 0.8);
  }

  // ---- Jukebox pirate : 4 pistes en boucle aléatoire, jamais deux fois la même à la suite ----
  _pickNextTrack() {
    if (this.tracks.length <= 1) return 0;
    let n = this.trackIndex;
    while (n === this.trackIndex) n = Math.floor(Math.random() * this.tracks.length);
    return n;
  }

  _ensureMusicElement() {
    if (this.music) return;
    const mk = () => {
      const el = new Audio();
      el.volume = 0;
      el.addEventListener('ended', () => {
        if (this.musicActive === el && this.musicEnabled) this._crossfadeNext();
      });
      return el;
    };
    this.music = mk();
    this.musicB = mk();
    this.musicActive = this.music;
  }

  _fadeTo(el, target, dur = 1.5) {
    if (!el) return;
    const from = el.volume;
    const steps = Math.max(1, Math.round(dur * 10));
    let i = 0;
    clearInterval(el._fadeTimer);
    el._fadeTimer = setInterval(() => {
      i++;
      el.volume = Math.max(0, Math.min(1, from + (target - from) * (i / steps)));
      if (i >= steps) clearInterval(el._fadeTimer);
    }, 100);
  }

  // Fondu enchaîné 1,5 s vers la piste suivante (jamais deux fois la même à la suite)
  _crossfadeNext() {
    const out = this.musicActive;
    const into = out === this.music ? this.musicB : this.music;
    this.musicActive = into;
    this.trackIndex = this._pickNextTrack();
    into.src = this.tracks[this.trackIndex];
    into.volume = 0;
    into.play().catch(() => {});
    this._fadeTo(into, this.muted ? 0 : this.musicLevel, 1.5);
    this._fadeTo(out, 0, 1.5);
    setTimeout(() => { try { out.pause(); } catch (e) { /* déjà arrêté */ } }, 1600);
  }

  _startCurrentTrack() {
    if (this.trackIndex < 0) this.trackIndex = this._pickNextTrack();
    const el = this.musicActive;
    el.src = this.tracks[this.trackIndex];
    el.volume = this.muted ? 0 : this.musicLevel;
    el.play().catch(() => { /* fichier absent : silence, le jeu continue */ });
  }

  playMusic() {
    if (!this.musicEnabled) return;
    this._ensureMusicElement();
    this._startOcean();
    const el = this.musicActive;
    if (el.paused) {
      if (!el.src || this.trackIndex < 0) this._startCurrentTrack();
      else el.play().catch(() => {});
    }
  }

  // Piste suivante immédiate (bouton ⏭️) en fondu enchaîné
  nextTrack() {
    this._ensureMusicElement();
    this._startOcean();
    if (this.trackIndex < 0) { this._startCurrentTrack(); return; }
    this._crossfadeNext();
  }

  // Boucle d'ambiance océanique dédiée (assets/audio/ocean.mp3, fallback doux si absent)
  _startOcean() {
    if (this.ocean) {
      if (!this.oceanFailed) this.ocean.play().catch(() => {});
      return;
    }
    if (this.oceanFailed) return;
    this.ocean = new Audio('assets/audio/ocean.mp3');
    this.ocean.loop = true;
    this.ocean.volume = this.sfxLevel;
    this.ocean.addEventListener('error', () => { this.oceanFailed = true; }, { once: true });
    this.ocean.play().catch(() => { this.oceanFailed = true; });
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = enabled;
    if (!enabled) {
      if (this.music) { this.music.pause(); clearInterval(this.music._fadeTimer); }
      if (this.musicB) { this.musicB.pause(); clearInterval(this.musicB._fadeTimer); }
      if (this.ocean) this.ocean.pause();
    } else {
      this.playMusic();
    }
  }

  // ---- Voiles & haubans : sifflement aérodynamique (gréés) / craquements (tiki) ----
  _whiteBuffer(seconds = 2) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  _startRigging() {
    if (!this.ctx || this.rigGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this._whiteBuffer(2);
    src.loop = true;
    this.rigFilter = this.ctx.createBiquadFilter();
    this.rigFilter.type = 'bandpass';
    this.rigFilter.frequency.value = 700;
    this.rigFilter.Q.value = 9;
    this.rigGain = this.ctx.createGain();
    this.rigGain.gain.value = 0;
    src.connect(this.rigFilter).connect(this.rigGain).connect(this.sfxGain);
    src.start();
    this.rigOsc = this.ctx.createOscillator();
    this.rigOsc.type = 'sine';
    this.rigOsc.frequency.value = 160;
    this.rigOscGain = this.ctx.createGain();
    this.rigOscGain.gain.value = 0;
    this.rigOsc.connect(this.rigOscGain).connect(this.sfxGain);
    this.rigOsc.start();
  }

  // Navires gréés (pearl/dutchman/penduick/tonnerre) : sifflement des haubans modulé
  // par vitesse et vent. Tiki : craquements de bambou aléatoires à la place.
  setRigging(speedNorm = 0, windNorm = 0.5, kind = 'pearl', dt = 0.016) {
    if (!this.ctx || !this.master) return;
    const s = Math.max(0, Math.min(1.5, speedNorm));
    const t = this.ctx.currentTime;
    if (kind === 'tiki') {
      if (this.rigGain) this.rigGain.gain.setTargetAtTime(0, t, 0.1);
      if (this.rigOscGain) this.rigOscGain.gain.setTargetAtTime(0, t, 0.1);
      this.creakTimer -= dt;
      if (s > 0.18 && this.creakTimer <= 0) {
        this._creak();
        this.creakTimer = 0.7 + Math.random() * 1.8;
      }
      return;
    }
    this._startRigging();
    this.rigGain.gain.setTargetAtTime(this.muted ? 0 : s * windNorm * 0.055, t, 0.2);
    this.rigFilter.frequency.setTargetAtTime(520 + s * 750 + windNorm * 260, t, 0.25);
    this.rigOsc.frequency.setTargetAtTime(118 + s * 60, t, 0.25);
    this.rigOscGain.gain.setTargetAtTime(this.muted ? 0 : s * windNorm * 0.014, t, 0.2);
  }

  _creak() {
    const f = 130 + Math.random() * 90;
    this._tone(f, 0.18, 'triangle', 0.09);
    this._noise(0.16, 0.13, 650);
  }

  // Mélodie éthérée de sirène : arpège cristallin pentatonique avec écho
  _ensureEcho() {
    if (this._echoIn) return this._echoIn;
    const input = this.ctx.createGain();
    const delay = this.ctx.createDelay(1);
    delay.delayTime.value = 0.28;
    const fb = this.ctx.createGain();
    fb.gain.value = 0.35;
    const wet = this.ctx.createGain();
    wet.gain.value = 0.6;
    input.connect(this.sfxGain);
    input.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(this.sfxGain);
    this._echoIn = input;
    return input;
  }

  _bell(freq, when, vol = 0.16, dur = 0.5) {
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = freq * 2;
    const g = this.ctx.createGain();
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.25;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    osc2.connect(g2).connect(g);
    g.connect(this.sfxGain);
    g.connect(this._ensureEcho());
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + dur + 0.05);
    osc2.stop(t0 + dur + 0.05);
  }

  // Fanfare caribéenne steelpan pour la traversée de Pigeon Point (3 000 m)
  steelpanFanfare() {
    if (!this.ctx || !this.master) return;
    this._ensureEcho();
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1318.5];
    scale.forEach((f, i) => this._bell(f, i * 0.09, 0.2, 0.8));
    scale.forEach((f) => this._bell(f, 0.75, 0.07, 1.6));
    this._tone(98, 0.3, 'sine', 0.26, 74, 0.05);
    this._tone(98, 0.3, 'sine', 0.2, 74, 0.42);
  }

  sirenMelody() {
    if (!this.ctx || !this.master) return;
    this._ensureEcho();
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const seq = [0, 2, 4, 5, 4, 2, 3, 5];
    seq.forEach((n, i) => this._bell(scale[n], i * 0.17, 0.3, 0.6));
    this._bell(scale[5], seq.length * 0.17 + 0.1, 0.38, 1.2);
    // Reprise envoûtante un ton plus haut tant que le charme dure
    [5, 4, 3, 4].forEach((n, i) => this._bell(scale[n] * 1.25, 2.1 + i * 0.19, 0.22, 0.7));
    this._bell(scale[0] / 2, 0, 0.1, 2.6);
  }

  // ---- Sons 8-bit du mini-jeu Invaders ----
  invaderShoot() {
    this._tone(740, 0.06, 'square', 0.09, 460);
  }

  invaderBoom() {
    this._noise(0.12, 0.3, 1400);
    this._tone(88, 0.12, 'sine', 0.24);
  }

  invaderWin() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.16, 'square', 0.16, null, i * 0.09));
  }

  invaderLose() {
    [392, 330, 262, 196].forEach((f, i) => this._tone(f, 0.2, 'square', 0.16, null, i * 0.12));
  }

  // Cri de mouette : vrai enregistrement (assets/audio/dammafra-seagulls-435999.mp3)
  // routé dans le bus SFX avec gain relevé, départ à un offset aléatoire de l'enregistrement,
  // anti-superposition ; repli sur la synthèse si le fichier est absent/en erreur.
  gullCry() {
    if (!this.ensure()) { this._synthGull(); return; }
    try {
      if (!this._gullEl) {
        this._gullEl = new Audio('assets/audio/dammafra-seagulls-435999.mp3');
        this._gullEl.volume = 1;
        const src = this.ctx.createMediaElementSource(this._gullEl);
        const gullGain = this.ctx.createGain();
        gullGain.gain.value = 1.6;
        src.connect(gullGain).connect(this.sfxGain);
        this._gullEl.addEventListener('error', () => { this._gullFailed = true; }, { once: true });
      }
      if (this._gullFailed) { this._synthGull(); return; }
      if (!this._gullEl.paused && !this._gullEl.ended) return; // déjà en train de crier
      const dur = this._gullEl.duration;
      this._gullEl.currentTime = Number.isFinite(dur) && dur > 10 ? Math.random() * (dur - 8) : 0;
      this._gullEl.play().catch(() => { this._synthGull(); });
    } catch (e) {
      this._synthGull();
    }
  }

  _synthGull() {
    for (let i = 0; i < 3; i++) {
      const f = 1500 - i * 140;
      this._tone(f, 0.2, 'sawtooth', 0.32, f * 0.62, i * 0.22);
      this._tone(f * 1.98, 0.18, 'sine', 0.12, f * 1.3, i * 0.22);
      this._noise(0.16, 0.18, 2400, i * 0.22);
    }
  }

  // Claquement sec de la voile qui faseye (passage face au vent)
  sailSnap() {
    this._noise(0.09, 0.5, 3000);
    this._tone(260, 0.045, 'square', 0.07);
  }

  // ---- Grondement sourd sous Turbo Rhum ----
  _startTurbo() {
    if (!this.ctx || this.turboOsc) return;
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'triangle';
    this.turboOsc.frequency.value = 52;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.sfxGain);
    this.turboOsc.start();
    this.turboSub = this.ctx.createOscillator();
    this.turboSub.type = 'sine';
    this.turboSub.frequency.value = 34;
    this.turboSubGain = this.ctx.createGain();
    this.turboSubGain.gain.value = 0;
    this.turboSub.connect(this.turboSubGain).connect(this.sfxGain);
    this.turboSub.start();
  }

  setTurbo(on, speedNorm = 0) {
    if (!this.ctx || !this.master) return;
    this._startTurbo();
    const s = Math.max(0, Math.min(1.5, speedNorm));
    const t = this.ctx.currentTime;
    this.turboGain.gain.setTargetAtTime(this.muted || !on ? 0 : 0.04 + s * 0.13, t, 0.3);
    this.turboOsc.frequency.setTargetAtTime(46 + s * 14, t, 0.3);
    this.turboSubGain.gain.setTargetAtTime(this.muted || !on ? 0 : 0.05 + s * 0.10, t, 0.3);
  }
}
