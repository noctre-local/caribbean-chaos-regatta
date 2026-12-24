// CALE EN VRAC : la cale prend l'eau. On arrime la cargaison qui tombe ; chaque rangée pleine
// actionne la pompe. Les pièces ralentissent dans l'eau, les fûts de rhum explosent.
import { ArcadeGame, FW, FH } from './arcade.js';

const COLS = 9, ROWS = 16, S = 31, BX = 24, BY = 40, GOAL = 5;
// Lots de cargaison de 2 à 5 caisses : [cases, couleur, reflet, ombre, motif]
const LOTS = [
  [['11'], '#ffb02e', '#ffe08a', '#b86a00', 'tonneau'],
  [['111'], '#2ec4d6', '#a5f3ff', '#0b7285', 'caisse'],
  [['10', '11'], '#ff6b6b', '#ffc2b8', '#a8323a', 'corail'],
  [['11', '11'], '#a5682a', '#e0a866', '#5f3810', 'coffre'],
  [['1111'], '#45c97a', '#b6f5cb', '#1b7a43', 'caisse'],
  [['010', '111'], '#a47bff', '#dccdff', '#5b35b5', 'perle'],
  [['100', '111'], '#ff8ac6', '#ffd3ea', '#b03f7c', 'corail'],
  [['001', '111'], '#4b8dff', '#bfd8ff', '#1c4bab', 'perle'],
  [['100', '100', '111'], '#e8dcc0', '#ffffff', '#9c8b62', 'caisse']
];
const turn = (m) => m[0].map((_, x) => m.map((r) => r[x]).reverse());

export class CaleEnVracMinigame extends ArcadeGame {
  constructor(canvas, audio, scoreEl) { super(canvas, audio, scoreEl, 'cale'); this.winText = 'CALE SAUVÉE !'; this.loseText = 'ON COULE !'; }

  reset() {
    this.grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    Object.assign(this, { water: 2.5, shown: 2.5, lines: 0, pts: 0, fall: 0, lock: 0, flash: null, side: 0, rep: 0, bag: [], level: 0, bubbles: [] });
    this.next = this.draw1(); this.spawn(); this.hud();
  }

  draw1() {
    if (!this.bag.length) this.bag = LOTS.map((_, i) => i).sort(() => Math.random() - 0.5);
    const id = this.bag.pop(), m = LOTS[id][0].map((r) => [...r].map((ch) => (ch === '1' ? { id } : null)));
    if (Math.random() < 0.24) { const cells = m.flat().filter(Boolean); cells[Math.floor(Math.random() * cells.length)].rum = true; }
    return m;
  }

  spawn() {
    this.m = this.next; this.next = this.draw1(); this.x = Math.floor((COLS - this.m[0].length) / 2); this.y = -this.m.length + 1; this.fall = 0; this.lock = 0;
    if (!this.fits(this.m, this.x, this.y)) this.end(false);
  }

  fits(m, px, py) { return m.every((r, y) => r.every((c, x) => !c || (px + x >= 0 && px + x < COLS && py + y < ROWS && (py + y < 0 || !this.grid[py + y][px + x])))); }
  move(d) { if (this.m && this.fits(this.m, this.x + d, this.y)) { this.x += d; this.lock = Math.min(this.lock, 0.15); return true; } return false; }
  rotate() {
    if (!this.m) return;
    const r = turn(this.m);
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, -1], [2, 0], [-2, 0]]) if (this.fits(r, this.x + dx, this.y + dy)) { this.m = r; this.x += dx; this.y += dy; this.lock = 0; this.audio._tone(520, 0.05, 'square', 0.1); return; }
  }
  down() { if (this.m && this.fits(this.m, this.x, this.y + 1)) { this.y++; return true; } return false; }
  slam() { if (!this.m) return; let n = 0; while (this.down()) n++; this.pts += n; this.shake = Math.max(this.shake, 0.3); this.place(); }

  hud() { this.scoreEl.innerHTML = `<span>🪣 Rangées : ${this.lines}/${GOAL}</span><span>🌊 Eau : ${Math.max(0, Math.round((this.water / ROWS) * 100))} %</span><span>🏆 ${this.pts}</span>`; }

  onKey(k) {
    if (this.over) return;
    if (k === 'ArrowUp' || k === 'KeyW' || k === 'KeyZ') this.rotate();
    else if (k === 'Space') this.slam();
    else if (k === 'ArrowLeft' || k === 'KeyA' || k === 'KeyQ') { this.move(-1); this.rep = 0.17; } else if (k === 'ArrowRight' || k === 'KeyD') { this.move(1); this.rep = 0.17; }
  }
  // Tactile : glisser = déplacer, toucher = tourner, balayer vers le bas = lâcher
  onDown(p) { this.g = { x: p.x, y: p.y, x0: p.x, y0: p.y, t: this.time, moved: false }; }
  onMove(p) {
    const g = this.g; if (!g || this.over) return;
    while (Math.abs(p.x - g.x) > 25) { const d = Math.sign(p.x - g.x); this.move(d); g.x += d * 25; g.moved = true; }
    if (this.time - g.t > 0.28 && Math.abs(p.y - g.y0) > Math.abs(p.x - g.x0)) while (p.y - g.y > 24) { this.down(); g.y += 24; g.moved = true; }
  }
  onUp(p) {
    const g = this.g; this.g = null; if (!g || this.over) return;
    if (p.y - g.y0 > 55 && this.time - g.t < 0.3 && Math.abs(p.x - g.x0) < 50) this.slam();
    else if (!g.moved && Math.hypot(p.x - g.x0, p.y - g.y0) < 14) this.rotate();
  }

  place() {
    let out = false;
    this.m.forEach((r, y) => r.forEach((c, x) => { if (!c) return; if (this.y + y < 0) out = true; else this.grid[this.y + y][this.x + x] = c; }));
    const cx = BX + (this.x + this.m[0].length / 2) * S, cy = BY + (this.y + this.m.length) * S, wet = this.y + this.m.length > ROWS - this.water;
    this.boom(cx, cy, wet ? ['#bff6ff', '#4fd8ea'] : ['#d8b27a', '#8a5a2b'], 9, 90); this.audio._tone(wet ? 130 : 95, 0.09, 'triangle', 0.3);
    this.m = null;
    if (out) { this.end(false); return; }
    if (!this.clear()) this.spawn();
  }

  clear() {
    const full = this.grid.map((r, y) => (r.every(Boolean) ? y : -1)).filter((y) => y >= 0);
    if (!full.length) return false;
    const gone = new Set(), rum = [];
    for (const y of full) for (let x = 0; x < COLS; x++) { gone.add(y * COLS + x); if (this.grid[y][x].rum) rum.push([x, y]); }
    for (const [x, y] of rum) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (y + j >= 0 && y + j < ROWS && x + i >= 0 && x + i < COLS && this.grid[y + j][x + i]) gone.add((y + j) * COLS + x + i);
    this.flash = { t: 0.34, full, gone, rum };
    if (rum.length) { this.shake = 1; this.audio.invaderBoom(); for (const [x, y] of rum) { this.boom(BX + (x + 0.5) * S, BY + (y + 0.5) * S, ['#ffb02e', '#ff5d2e', '#fff'], 30, 260); this.say(BX + (x + 0.5) * S, BY + y * S, 'BOUM !', '#ffb02e'); } }
    [523, 659, 784, 1047].slice(0, full.length + 1).forEach((f, i) => this.audio._tone(f, 0.12, 'square', 0.13, null, i * 0.06));
    return true;
  }

  settle() {
    const { full, gone, rum } = this.flash; this.flash = null;
    for (const i of gone) this.grid[Math.floor(i / COLS)][i % COLS] = null;
    for (const y of full) { this.grid.splice(y, 1); this.grid.unshift(Array(COLS).fill(null)); }
    if (rum.length) for (let x = 0; x < COLS; x++) { const col = this.grid.map((r) => r[x]).filter(Boolean); for (let y = ROWS - 1; y >= 0; y--) this.grid[y][x] = col.pop() || null; } // après l'explosion, tout retombe
    const n = full.length; this.lines += n; this.pts += [0, 100, 300, 600, 1000, 1500][n] + rum.length * 150; this.water = Math.max(0, this.water - 1.6 * n - rum.length);
    this.say(BX + (COLS * S) / 2, BY + full[0] * S, n > 1 ? `POMPE ×${n} !` : 'POMPE !', '#a5f3ff'); this.hud();
    if (this.lines >= GOAL) { this.end(true); return; }
    if (!this.clear()) this.spawn();
  }

  update(dt) {
    this.shown += (this.water - this.shown) * Math.min(1, dt * 3);
    if (this.flash) { this.flash.t -= dt; if (this.flash.t <= 0) this.settle(); return; }
    this.water += dt * (0.075 + 0.008 * this.lines);
    if (Math.floor(this.time * 2) !== this.tick) { this.tick = Math.floor(this.time * 2); this.hud(); }
    if (this.water >= ROWS - 0.4) { this.end(false); return; }
    this.chip.setIntensity(Math.max(this.lines / GOAL, (this.water - 5) / 9));
    const K = this.keys, d = (K.has('ArrowRight') || K.has('KeyD') ? 1 : 0) - (K.has('ArrowLeft') || K.has('KeyA') || K.has('KeyQ') ? 1 : 0);
    if (d) { this.rep -= dt; if (this.rep <= 0) { this.move(d); this.rep = 0.05; } }
    if (!this.m) return;
    const wet = this.y + this.m.length > ROWS - this.water; // l'eau freine la chute
    const soft = K.has('ArrowDown') || K.has('KeyS'), gap = soft ? 0.045 : Math.max(0.2, 0.62 - this.lines * 0.045) * (wet ? 1.55 : 1);
    this.fall += dt;
    if (this.fall >= gap) { this.fall = 0; this.down(); }
    if (!this.fits(this.m, this.x, this.y + 1)) { this.lock += dt; if (this.lock > 0.42) this.place(); } else this.lock = 0;
  }

  cell(c, x, y, q, a = 1, s = S) {
    const [, col, hi, lo, kind] = LOTS[q.id], z = s / 31; c.save(); c.globalAlpha = a; c.translate(x, y); c.scale(z, z);
    c.fillStyle = lo; c.beginPath(); c.roundRect(0.7, 0.7, 29.6, 29.6, 6); c.fill();
    c.fillStyle = col; c.beginPath(); c.roundRect(1.5, 1, 28, 26, 5.5); c.fill();
    c.fillStyle = hi; c.globalAlpha = a * 0.75; c.beginPath(); c.roundRect(4, 3, 23, 4, 2); c.fill(); c.globalAlpha = a; c.strokeStyle = lo; c.lineWidth = 2; c.fillStyle = lo;
    if (q.rum) { c.fillStyle = '#2a1206'; c.beginPath(); c.arc(15.5, 15, 9.5, 0, 7); c.fill(); c.fillStyle = Math.sin(this.time * 9) > 0 ? '#ffdf6b' : '#ff7a2e'; c.beginPath(); c.moveTo(15.5, 6.5); c.quadraticCurveTo(23, 15, 15.5, 22.5); c.quadraticCurveTo(8, 15, 15.5, 6.5); c.fill(); } else if (kind === 'caisse') { c.strokeRect(6.5, 9.5, 18, 13); c.beginPath(); c.moveTo(6.5, 22.5); c.lineTo(24.5, 9.5); c.stroke(); } else if (kind === 'tonneau') { c.fillRect(2, 10, 27, 2.5); c.fillRect(2, 19, 27, 2.5); } else if (kind === 'coffre') { c.fillRect(2, 13, 27, 2.5); c.fillStyle = '#ffd84d'; c.fillRect(12.5, 11, 6, 8); } else if (kind === 'perle') { c.beginPath(); c.arc(15.5, 15.5, 6.5, 0, 7); c.stroke(); c.fillStyle = hi; c.beginPath(); c.arc(13.5, 13.5, 2.4, 0, 7); c.fill(); } else for (const [i, j] of [[9, 13], [16, 18], [22, 12]]) { c.beginPath(); c.arc(i, j, 2.4, 0, 7); c.fill(); }
    c.restore();
  }

  piece(c, m, px, py, a, s = S) { m.forEach((r, y) => r.forEach((q, x) => { if (q) this.cell(c, px + x * s, py + y * s, q, a, s); })); }

  draw(c) {
    const t = this.time, W = COLS * S, H = ROWS * S;
    c.fillStyle = '#3a2110'; c.fillRect(-12, -12, FW + 24, FH + 24); // coque
    for (let i = 0; i < 15; i++) { c.fillStyle = i % 2 ? '#4a2b15' : '#432612'; c.fillRect(-12, i * 40, FW + 24, 37); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(((i * 137) % 400) + 20, i * 40, 2, 37); }
    c.fillStyle = '#1c0f07'; c.fillRect(BX - 8, BY - 8, W + 16, H + 16); c.strokeStyle = '#c98d4b'; c.lineWidth = 3; c.strokeRect(BX - 6, BY - 6, W + 12, H + 12);
    c.fillStyle = '#ffcf6b'; for (const [x, y] of [[-6, -6], [W + 6, -6], [-6, H + 6], [W + 6, H + 6]]) { c.beginPath(); c.arc(BX + x, BY + y, 5, 0, 7); c.fill(); }
    c.save(); c.beginPath(); c.rect(BX, BY, W, H); c.clip();
    const g = c.createLinearGradient(0, BY, 0, BY + H); g.addColorStop(0, '#0c1a33'); g.addColorStop(1, '#07304a'); c.fillStyle = g; c.fillRect(BX, BY, W, H);
    c.fillStyle = 'rgba(160,220,255,.05)'; for (let x = 0; x < COLS; x++) if (x % 2) c.fillRect(BX + x * S, BY, S, H);
    const wy = BY + H - this.shown * S, surf = (x, k) => wy + Math.sin(x * 0.045 + t * 2.2 + k) * 4 + Math.sin(x * 0.09 - t * 1.6) * 2;
    const wave = (k) => { c.beginPath(); c.moveTo(BX, BY + H); for (let x = 0; x <= W + 8; x += 8) c.lineTo(BX + x, surf(x, k)); c.lineTo(BX + W, BY + H); };
    wave(1.6); c.fillStyle = 'rgba(17,120,150,.75)'; c.fill();
    const F = this.flash;
    this.grid.forEach((r, y) => r.forEach((q, x) => { if (!q) return; const gone = F && F.gone.has(y * COLS + x); if (gone) { const k = F.t / 0.34; c.fillStyle = `rgba(255,255,255,${k})`; c.fillRect(BX + x * S, BY + y * S + (1 - k) * S * 0.5, S, S * k); } else this.cell(c, BX + x * S, BY + y * S, q); }));
    if (this.m) {
      let gy = this.y; while (this.fits(this.m, this.x, gy + 1)) gy++;
      this.m.forEach((r, y) => r.forEach((q, x) => { if (q) { c.strokeStyle = LOTS[q.id][2]; c.globalAlpha = 0.55; c.lineWidth = 2; c.setLineDash([5, 4]); c.strokeRect(BX + (this.x + x) * S + 3, BY + (gy + y) * S + 3, S - 6, S - 6); c.setLineDash([]); c.globalAlpha = 1; } }));
      this.piece(c, this.m, BX + this.x * S, BY + this.y * S, 1);
    }
    // L'eau passe devant la cargaison
    wave(0); const wg = c.createLinearGradient(0, wy, 0, BY + H); wg.addColorStop(0, 'rgba(70,225,235,.26)'); wg.addColorStop(1, 'rgba(6,70,120,.36)'); c.fillStyle = wg; c.fill(); c.strokeStyle = 'rgba(225,255,255,.9)'; c.lineWidth = 2.5; c.stroke();
    if (Math.random() < 0.2 && this.bubbles.length < 26) this.bubbles.push({ x: BX + Math.random() * W, y: BY + H, r: 1 + Math.random() * 3 });
    c.strokeStyle = 'rgba(220,255,255,.6)'; c.lineWidth = 1.2; for (const b of this.bubbles) { b.y -= 0.7 + b.r * 0.25; c.beginPath(); c.arc(b.x + Math.sin(b.y * 0.06) * 4, b.y, b.r, 0, 7); c.stroke(); } this.bubbles = this.bubbles.filter((b) => b.y > wy + 6);
    c.restore();
    if (this.shown > ROWS * 0.62) { c.globalAlpha = 0.35 + 0.35 * Math.sin(t * 8); c.strokeStyle = '#ff4f6d'; c.lineWidth = 6; c.strokeRect(BX - 4, BY - 4, W + 8, H + 8); c.globalAlpha = 1; }
    // Panneau : prochaine cargaison, objectif, pompe
    const X = BX + W + 20, w = FW - X - 12, cx = X + w / 2;
    const box = (y, h, s) => { c.fillStyle = 'rgba(10,28,44,.88)'; c.beginPath(); c.roundRect(X, y, w, h, 10); c.fill(); c.strokeStyle = '#c98d4b'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#ffcf6b'; c.font = '800 14px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText(s, cx, y + 22); };
    box(34, 128, 'Prochain lot'); const n = this.next, s = Math.min(27, (w - 22) / Math.max(n[0].length, 3)); this.piece(c, n, cx - (n[0].length * s) / 2, 106 - (n.length * s) / 2, 1, s);
    box(176, 84, 'Rangées'); c.fillStyle = '#fff'; c.font = '900 32px system-ui, sans-serif'; c.fillText(`${this.lines}/${GOAL}`, cx, 238);
    box(274, 148, 'Pompe'); c.save(); c.translate(cx, 354); c.rotate(this.flash ? t * 14 : t * 0.6); c.strokeStyle = '#ffb02e'; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, 29, 0, 7); c.stroke(); for (let i = 0; i < 6; i++) { c.rotate(Math.PI / 3); c.fillStyle = '#ffb02e'; c.fillRect(-3, 0, 6, 38); } c.fillStyle = '#5f3810'; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); c.restore();
    box(436, 100, 'Rhum'); this.cell(c, cx - 15, 466, { id: 0, rum: true }); c.fillStyle = '#ffe9c4'; c.font = '700 13px system-ui, sans-serif'; c.fillText('Explose !', cx, 520);
  }
}
