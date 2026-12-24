// Base commune des mini-jeux : boucle, écran net, entrées clavier / tactile, particules, tube cathodique.
import { ChipTune } from './chiptune.js';

export const FW = 480;
export const FH = 560;

export class ArcadeGame {
  constructor(canvas, audio, scoreEl, song) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.audio = audio; this.scoreEl = scoreEl; this.song = song;
    this.chip = new ChipTune(audio);
    this.running = false; this.onEnd = null; this.keys = new Set(); this.pointer = null;
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.onKey(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * FW, y: ((e.clientY - r.top) / r.height) * FH }; };
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.running) return;
      canvas.setPointerCapture(e.pointerId); this.pointer = at(e); this.onDown(this.pointer); e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => { if (this.running && this.pointer) { this.pointer = at(e); this.onMove(this.pointer); } });
    const up = () => { if (this.running && this.pointer) this.onUp(this.pointer); this.pointer = null; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', () => { this.pointer = null; });
    canvas.style.touchAction = 'none';
  }

  onKey() {} onDown() {} onMove() {} onUp() {}

  start(onEnd) {
    this.onEnd = onEnd; this.keys.clear(); this.pointer = null;
    if (document.activeElement) document.activeElement.blur(); // Espace ne doit pas cliquer sur « Quitter »
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = FW * this.dpr; this.canvas.height = FH * this.dpr;
    this.time = 0; this.parts = []; this.texts = []; this.shake = 0; this.over = 0;
    this.reset();
    this.running = true; this.last = performance.now();
    this.chip.play(this.song);
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame((ts) => this._loop(ts));
  }

  stop() { this.running = false; this.chip.stop(); cancelAnimationFrame(this._raf); }
  quit() { if (this.running) this._finish(false); }

  // Petite respiration avant de rendre la main à la course
  end(won) { if (!this.over) { this.over = 1.1; this.won = won; this.chip.stop(); if (won) this.audio.invaderWin(); else this.audio.invaderLose(); } }
  _finish(won) {
    if (!this.running) return;
    this.stop();
    const cb = this.onEnd; this.onEnd = null;
    if (cb) cb(won);
  }

  _loop(ts) {
    if (!this.running) return;
    const dt = Math.min(Math.max((ts - this.last) / 1000, 0), 0.05); this.last = ts; this.time += dt;
    if (this.over) { this.over -= dt; if (this.over <= 0) { this._finish(this.won); return; } } else this.update(dt);
    for (const p of this.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g ?? 240) * dt; }
    this.parts = this.parts.filter((p) => p.t < p.life);
    for (const p of this.texts) { p.t += dt; p.y -= 34 * dt; }
    this.texts = this.texts.filter((p) => p.t < 0.9);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const c = this.ctx, s = this.calm ? 0 : this.shake * 9;
    c.setTransform(this.dpr, 0, 0, this.dpr, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    this.draw(c);
    for (const p of this.parts) { c.globalAlpha = 1 - p.t / p.life; c.fillStyle = p.c; c.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
    c.globalAlpha = 1; c.textAlign = 'center';
    for (const p of this.texts) { c.globalAlpha = 1 - p.t / 0.9; c.fillStyle = p.c; c.font = '900 17px system-ui, sans-serif'; c.fillText(p.s, p.x, p.y); }
    c.globalAlpha = 1;
    if (this.over) {
      c.fillStyle = 'rgba(3,6,20,.62)'; c.fillRect(-10, FH / 2 - 46, FW + 20, 92);
      c.fillStyle = this.won ? '#7dffb0' : '#ff7a8a'; c.font = '900 34px system-ui, sans-serif'; c.fillText(this.won ? this.winText : this.loseText, FW / 2, FH / 2 + 12);
    }
    this._tube(c);
    this._raf = requestAnimationFrame((t) => this._loop(t));
  }

  _tube(c) {
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!this.scan) {
      const k = document.createElement('canvas'); k.width = 1; k.height = 3;
      const x = k.getContext('2d'); x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(0, 2, 1, 1);
      this.scan = c.createPattern(k, 'repeat');
      this.vig = c.createRadialGradient(FW / 2, FH / 2, FH * 0.36, FW / 2, FH / 2, FH * 0.72);
      this.vig.addColorStop(0, 'rgba(0,0,0,0)'); this.vig.addColorStop(1, 'rgba(0,0,10,.55)');
    }
    c.fillStyle = this.scan; c.fillRect(0, 0, FW, FH); c.fillStyle = this.vig; c.fillRect(0, 0, FW, FH);
  }

  boom(x, y, colors, n = 18, sp = 170) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = sp * (0.25 + Math.random() * 0.9);
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.35 + Math.random() * 0.45, s: 2 + Math.random() * 4, c: colors[i % colors.length] });
    }
  }
  say(x, y, s, c = '#ffe14d') { this.texts.push({ x, y, s, c, t: 0 }); }
}
