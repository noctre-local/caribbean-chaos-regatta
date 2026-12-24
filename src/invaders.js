// Hallucination Invader : une armada de créatures de rhum, puis leur capitaine, le Kraken néon.
import { ArcadeGame, FW, FH } from './arcade.js';

const PY = FH - 50;
// # couleur · + reflet · o blanc · x noir — deux poses par créature
const SPR = {
  crabe: [['#..........#', '##..++++..##', '.#.######.#.', '..#ox##ox#..', '..########..', '...#xxxx#...', '..#.####.#..', '.#..#..#..#.'],
    ['............', '##..++++..##', '#..######..#', '#.#ox##ox#.#', '..########..', '...#x##x#...', '.#..####..#.', '..#.#..#.#..']],
  meduse: [['....++++....', '..++####++..', '.##########.', '.##xo##xo##.', '.##########.', '..#.#..#.#..', '.#..#..#..#.', '..#..##..#..'],
    ['....++++....', '..++####++..', '.##########.', '.##ox##ox##.', '.##########.', '..#.#..#.#..', '..#..##..#..', '.#..#..#..#.']],
  pirate: [['...xxxxxx...', '.xxxxooxxxx.', '..########..', '.##ox##xxx#.', '.##########.', '..##oooo##..', '.#.#.##.#.#.', '#..#.##.#..#'],
    ['...xxxxxx...', '.xxxxooxxxx.', '..########..', '.##xo##xxx#.', '.##########.', '..##o##o##..', '..##.##.##..', '.#.#....#.#.']]
};
const ROWS = [['pirate', '#ff4fc3', '#ffc1ec', 30], ['meduse', '#8f7bff', '#d9d2ff', 20], ['crabe', '#26e6d2', '#c4fff8', 10]];

function bake(rows, main, light, px, glow) {
  const pad = 12, k = document.createElement('canvas'), w = rows[0].length * px, h = rows.length * px;
  k.width = (w + pad * 2) * 2; k.height = (h + pad * 2) * 2;
  const c = k.getContext('2d'); c.scale(2, 2); c.translate(pad, pad);
  const cells = (blur) => rows.forEach((r, y) => [...r].forEach((ch, x) => {
    if (ch === '.') return;
    c.shadowBlur = blur; c.shadowColor = main;
    c.fillStyle = { '#': main, '+': light, o: '#ffffff', x: '#140a2a' }[ch];
    c.fillRect(x * px, y * px, px + 0.2, px + 0.2);
  }));
  if (glow) cells(glow); cells(0);
  return { k, w: w + pad * 2, h: h + pad * 2 };
}

export class InvadersMinigame extends ArcadeGame {
  constructor(canvas, audio, scoreEl) {
    super(canvas, audio, scoreEl, 'invaders');
    this.winText = 'HALLUCINATION VAINCUE'; this.loseText = 'LE RHUM A GAGNÉ';
    this.spr = {};
    for (const [k, m, l] of ROWS) this.spr[k] = SPR[k].map((f) => bake(f, m, l, 3, 9));
    this.stars = Array.from({ length: 90 }, () => ({ x: Math.random() * FW, y: Math.random() * FH, z: 0.3 + Math.random() }));
  }

  reset() {
    Object.assign(this, { px: FW / 2, tilt: 0, shots: [], bombs: [], drops: [], fire: 0, dir: 1, stepT: 0.5, pose: 0, drop: 0, kills: 0, pts: 0, lives: 3, safe: 0, triple: 0, bombT: 1.6, ghost: null, ghostT: 7, boss: null });
    this.foes = [];
    ROWS.forEach(([kind, , , pts], r) => { for (let c = 0; c < 8; c++) this.foes.push({ x: 40 + c * 50, y: 58 + r * 44, r, kind, pts, ph: Math.random() * 6 }); });
    this.barrels = [90, 240, 390].map((x) => ({ x, y: PY - 74, hp: 5 }));
    this.hud();
  }

  hud() {
    const left = this.boss ? `🐙 Kraken : ${'█'.repeat(Math.ceil(this.boss.hp / 3))}` : `👾 Restants : ${this.foes.length}`;
    this.scoreEl.innerHTML = `<span>${left}</span><span>${'❤️'.repeat(this.lives) || '💀'}</span><span>🏆 ${this.pts}</span>`;
  }

  hurt() {
    if (this.safe > 0) return;
    this.lives--; this.safe = 1.8; this.shake = 1; this.triple = 0;
    this.boom(this.px, PY - 12, ['#ffb703', '#ffffff', '#ff5d5d'], 34, 230); this.audio.bump(); this.hud();
    if (this.lives <= 0) this.end(false);
  }

  update(dt) {
    const K = this.keys, v = 290, old = this.px;
    if (K.has('ArrowLeft') || K.has('KeyA') || K.has('KeyQ')) this.px -= v * dt;
    if (K.has('ArrowRight') || K.has('KeyD')) this.px += v * dt;
    if (this.pointer) this.px += Math.max(-560 * dt, Math.min(560 * dt, this.pointer.x - this.px));
    this.px = Math.max(24, Math.min(FW - 24, this.px));
    this.tilt += (((this.px - old) / Math.max(dt, 0.001)) * 0.0011 - this.tilt) * Math.min(1, dt * 10);
    this.safe -= dt; this.triple -= dt; this.fire -= dt;
    if ((K.has('Space') || this.pointer) && this.fire <= 0) {
      this.fire = 0.3;
      for (const a of this.triple > 0 ? [-0.2, 0, 0.2] : [0]) this.shots.push({ x: this.px, y: PY - 30, vx: a * 440 });
      this.audio.invaderShoot();
    }
    for (const s of this.shots) { s.y -= 460 * dt; s.x += s.vx * dt; }
    for (const b of this.bombs) { b.y += b.vy * dt; b.x += (b.vx || 0) * dt; }
    for (const d of this.drops) d.y += 105 * dt;

    // Formation : avance par pas, au rythme de la musique, de plus en plus vite
    const done = 1 - this.foes.length / 24;
    this.chip.setIntensity(this.boss ? 1 : done * 0.9);
    this.stepT -= dt;
    if (this.stepT <= 0 && this.foes.length) {
      this.stepT = 0.5 - done * 0.36; this.pose ^= 1;
      const xs = this.foes.map((f) => f.x), lo = Math.min(...xs), hi = Math.max(...xs) + 36;
      if ((this.dir > 0 && hi >= FW - 12) || (this.dir < 0 && lo <= 12)) { this.dir *= -1; this.drop += 14; } else for (const f of this.foes) f.x += this.dir * 9;
      if (this.foes.some((f) => f.y + this.drop + 24 >= PY - 34)) { this.end(false); return; }
    }
    this.bombT -= dt;
    if (this.bombT <= 0 && this.foes.length && this.bombs.length < 4) {
      this.bombT = 1.25 - done * 0.5;
      const f = this.foes[Math.floor(Math.random() * this.foes.length)];
      this.bombs.push({ x: f.x + 18, y: f.y + this.drop + 26, vy: 165 + done * 60 });
    }
    // Vaisseau fantôme bonus
    this.ghostT -= dt;
    if (!this.ghost && this.ghostT <= 0 && !this.boss) { const s = Math.random() < 0.5 ? 1 : -1; this.ghost = { x: s > 0 ? -30 : FW + 30, s }; }
    if (this.ghost) { this.ghost.x += this.ghost.s * 95 * dt; if (Math.abs(this.ghost.x - FW / 2) > FW / 2 + 40) { this.ghost = null; this.ghostT = 9; } }
    // Kraken néon
    const B = this.boss;
    if (B) {
      B.t += dt; B.hit -= dt; B.y = Math.min(118, B.y + 90 * dt); B.x = FW / 2 + Math.sin(B.t * 0.95) * 130; B.gun -= dt;
      if (B.gun <= 0 && B.y > 100) {
        B.gun = B.hp < 9 ? 0.95 : 1.35;
        for (const a of [-1, 0, 1]) this.bombs.push({ x: B.x + a * 26, y: B.y + 44, vx: a * 62, vy: 175 });
      }
    }

    for (const s of this.shots) {
      const f = this.foes.find((q) => s.x > q.x - 2 && s.x < q.x + 38 && s.y > q.y + this.drop && s.y < q.y + this.drop + 26);
      if (f) {
        s.dead = true; this.foes.splice(this.foes.indexOf(f), 1); this.kills++; this.pts += f.pts;
        const [, m, l] = ROWS[f.r]; this.boom(f.x + 18, f.y + this.drop + 12, [m, l, '#fff']); this.say(f.x + 18, f.y + this.drop, '+' + f.pts, l);
        this.audio.invaderBoom(); this.shake = Math.max(this.shake, 0.22);
        if (Math.random() < 0.13) this.drops.push({ x: f.x + 18, y: f.y + this.drop });
        if (!this.foes.length) { this.boss = { x: FW / 2, y: -70, hp: 18, t: 0, gun: 1.5, hit: 0 }; this.bombs = []; this.say(FW / 2, FH / 2, 'LE KRAKEN SE RÉVEILLE !', '#ff7af0'); this.audio.mutiny(); }
        this.hud();
      } else if (B && !s.dead && B.y > 60 && Math.abs(s.x - B.x) < 50 && Math.abs(s.y - B.y) < 40) {
        s.dead = true; B.hp--; B.hit = 0.09; this.boom(s.x, s.y, ['#c08bff', '#fff'], 7, 110); this.audio.invaderBoom(); this.hud();
        if (B.hp <= 0) { for (let i = 0; i < 6; i++) this.boom(B.x + (Math.random() - 0.5) * 90, B.y + (Math.random() - 0.5) * 60, ['#c08bff', '#ff7af0', '#ffe14d', '#fff'], 26, 260); this.pts += 300; this.shake = 1.4; this.boss = null; this.hud(); this.end(true); return; }
      } else if (this.ghost && Math.abs(s.x - this.ghost.x) < 24 && s.y < 44 && s.y > 14) {
        s.dead = true; this.pts += 100; this.boom(this.ghost.x, 30, ['#fff', '#7dffce']); this.say(this.ghost.x, 40, '+100'); this.drops.push({ x: this.ghost.x, y: 34 }); this.ghost = null; this.ghostT = 12; this.audio.trick(); this.hud();
      }
      const b = !s.dead && this.barrels.find((q) => Math.abs(s.x - q.x) < 23 && Math.abs(s.y - q.y) < 16);
      if (b) s.dead = true; // tes propres tonneaux arrêtent tes boulets, sans s'abîmer
    }
    for (const q of this.bombs) {
      const b = this.barrels.find((k) => Math.abs(q.x - k.x) < 23 && Math.abs(q.y - k.y) < 17);
      if (b) { q.dead = true; b.hp--; this.boom(q.x, q.y, ['#b5712f', '#ffcf6b'], b.hp <= 0 ? 24 : 8, 120); } else if (Math.abs(q.x - this.px) < 17 && q.y > PY - 30 && q.y < PY + 8) { q.dead = true; this.hurt(); if (this.over) return; }
    }
    for (const d of this.drops) if (Math.abs(d.x - this.px) < 26 && d.y > PY - 34 && d.y < PY + 12) { d.dead = true; this.triple = 7; this.say(this.px, PY - 44, 'TRIPLE BORDÉE !'); this.audio.ring(); }
    this.shots = this.shots.filter((s) => !s.dead && s.y > -12); this.bombs = this.bombs.filter((s) => !s.dead && s.y < FH);
    this.drops = this.drops.filter((s) => !s.dead && s.y < FH); this.barrels = this.barrels.filter((b) => b.hp > 0);
  }

  draw(c) {
    const t = this.time;
    if (!this.bg) { const g = c.createLinearGradient(0, 0, 0, FH); g.addColorStop(0, '#0a0628'); g.addColorStop(0.55, '#2a0b4a'); g.addColorStop(0.86, '#7a1f63'); g.addColorStop(1, '#ff7a59'); this.bg = g; }
    c.fillStyle = this.bg; c.fillRect(-12, -12, FW + 24, FH + 24);
    for (const s of this.stars) { c.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(t * s.z + s.x)); c.fillStyle = '#fff'; const r = s.z * 1.7; c.fillRect(s.x, (s.y + t * 16 * s.z) % (FH - 40), r, r); }
    c.globalAlpha = 1;
    // Lune rayée et mer néon
    c.save(); c.beginPath(); c.arc(FW / 2, FH - 60, 92, 0, 7); c.clip(); const mg = c.createLinearGradient(0, FH - 150, 0, FH - 20); mg.addColorStop(0, '#ffe08a'); mg.addColorStop(1, '#ff4f9a'); c.fillStyle = mg; c.globalAlpha = 0.5; for (let y = 0; y < 14; y++) c.fillRect(100, FH - 152 + y * 11, 280, 10 - y * 0.55); c.restore();
    for (let i = 0; i < 4; i++) {
      const y0 = FH - 34 + i * 10; c.beginPath(); c.moveTo(-12, FH + 12);
      for (let x = -12; x <= FW + 12; x += 12) c.lineTo(x, y0 + Math.sin(x * 0.03 + t * (1.4 + i * 0.4) + i * 2) * 4);
      c.lineTo(FW + 12, FH + 12); c.fillStyle = ['#12306b', '#0f4f86', '#0b7a94', '#0a1c4a'][i]; c.fill(); c.strokeStyle = ['#ff7af0', '#8f7bff', '#26e6d2', '#35a7ff'][i]; c.globalAlpha = 0.75; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = 1;
    }
    for (const b of this.barrels) this.barrel(c, b);
    for (const f of this.foes) { const s = this.spr[f.kind][this.pose]; c.drawImage(s.k, f.x - 12, f.y + this.drop - 12 + Math.sin(t * 3 + f.ph) * 1.6, s.w, s.h); }
    if (this.ghost) this.ghostShip(c, this.ghost.x, 30);
    if (this.boss) this.kraken(c, this.boss);
    c.shadowBlur = 10;
    c.shadowColor = c.fillStyle = '#ffe14d'; for (const s of this.shots) { c.fillRect(s.x - 2, s.y - 8, 4, 15); }
    c.shadowColor = '#ff4f6d'; for (const b of this.bombs) { c.fillStyle = '#ff9aa9'; c.beginPath(); c.arc(b.x, b.y, 4.5, 0, 7); c.fill(); c.globalAlpha = 0.35; c.fillRect(b.x - 1.5, b.y - 17, 3, 14); c.globalAlpha = 1; }
    c.shadowBlur = 0;
    for (const d of this.drops) { c.save(); c.translate(d.x, d.y); c.rotate(Math.sin(t * 5) * 0.4); c.fillStyle = '#7dff9a'; c.fillRect(-5, -4, 10, 14); c.fillRect(-2, -11, 4, 8); c.fillStyle = '#fff'; c.fillRect(-5, 0, 10, 5); c.restore(); }
    if (this.lives > 0 && !(this.safe > 0 && Math.sin(t * 34) > 0.2)) this.ship(c);
  }

  ship(c) {
    c.save(); c.translate(this.px, PY + Math.sin(this.time * 2.4) * 2); c.rotate(this.tilt);
    c.shadowBlur = 12; c.shadowColor = this.triple > 0 ? '#7dff9a' : '#ffb703';
    c.fillStyle = '#8a4f22'; c.beginPath(); c.moveTo(-22, -7); c.lineTo(22, -7); c.quadraticCurveTo(18, 9, 9, 9); c.lineTo(-10, 9); c.quadraticCurveTo(-19, 8, -22, -7); c.fill(); c.shadowBlur = 0;
    c.fillStyle = '#ffcf6b'; c.fillRect(-21, -8, 42, 3); c.fillStyle = '#3a1f0c'; for (const x of [-11, -2, 7]) c.fillRect(x, -2, 5, 4);
    c.fillStyle = '#5a3416'; c.fillRect(-1.5, -40, 3, 33);
    c.fillStyle = '#1b1530'; c.beginPath(); c.moveTo(-14, -35); c.lineTo(14, -35); c.quadraticCurveTo(18, -23, 13, -11); c.quadraticCurveTo(0, -16, -13, -11); c.quadraticCurveTo(-18, -23, -14, -35); c.fill();
    c.strokeStyle = '#ff7af0'; c.lineWidth = 1.2; c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, -25, 4.6, 0, 7); c.fill(); c.fillRect(-2.5, -22, 5, 4); c.fillStyle = '#1b1530'; c.fillRect(-3, -26, 2, 2.4); c.fillRect(1, -26, 2, 2.4);
    c.restore();
  }

  barrel(c, b) {
    c.save(); c.translate(b.x, b.y); c.fillStyle = '#8a4f22'; c.beginPath(); c.ellipse(0, 0, 22, 14, 0, 0, 7); c.fill();
    c.fillStyle = '#b5712f'; c.fillRect(-20, -9, 40, 5); c.fillRect(-21, 1, 42, 4); c.fillStyle = '#ffcf6b'; c.fillRect(-13, -13, 3.5, 26); c.fillRect(10, -13, 3.5, 26);
    c.strokeStyle = '#1a0c04'; c.lineWidth = 1.6; for (let i = b.hp; i < 5; i++) { c.beginPath(); c.moveTo(-14 + i * 7, -11); c.lineTo(-10 + i * 7, -1); c.lineTo(-15 + i * 7, 9); c.stroke(); }
    c.restore();
  }

  ghostShip(c, x, y) {
    c.save(); c.translate(x, y + Math.sin(this.time * 4) * 3); c.scale(this.ghost.s, 1); c.globalAlpha = 0.85; c.shadowBlur = 14; c.shadowColor = c.fillStyle = '#7dffce';
    c.beginPath(); c.moveTo(-20, 3); c.lineTo(22, 1); c.lineTo(13, 12); c.lineTo(-14, 12); c.fill(); c.fillRect(-9, -13, 2, 16); c.fillRect(5, -15, 2, 18); c.globalAlpha = 0.55; c.fillRect(-15, -12, 13, 11); c.fillRect(-1, -14, 14, 12); c.restore();
  }

  kraken(c, B) {
    c.save(); c.translate(B.x, B.y); const main = B.hit > 0 ? '#ffffff' : '#a45bff', t = this.time, q = 5;
    c.shadowBlur = 0; const cell = (x, y, col) => { c.fillStyle = col; c.fillRect(Math.round(x / q) * q, Math.round(y / q) * q, q, q); };
    for (let k = -3; k <= 3; k++) { if (!k) continue; for (let i = 0; i < 13; i++) { const u = i / 12, x = k * (11 + u * 13) + Math.sin(t * 3 + k + u * 4) * 11 * u, y = 14 + u * 48 - Math.abs(k) * u * 6; cell(x, y, i % 3 ? main : '#ff7af0'); if (i < 9) cell(x + q, y, main); } }
    c.shadowBlur = 18; c.shadowColor = main;
    for (let y = -38; y <= 22; y += q) for (let x = -42; x <= 42; x += q) { const e = (x / 43) ** 2 + ((y + 8) / (y < -8 ? 33 : 30)) ** 2; if (e < 1) { cell(x, y, B.hit > 0 ? '#fff' : e < 0.35 && y < -10 ? '#d2a6ff' : main); c.shadowBlur = e > 0.72 ? 18 : 0; } }
    c.shadowBlur = 0;
    for (const s of [-1, 1]) { c.fillStyle = '#ffe14d'; c.fillRect(s * 20 - 9, -14, 18, 15); c.fillStyle = '#1a0830'; c.fillRect(s * 20 - 3 + Math.max(-4, Math.min(4, (this.px - B.x) * 0.04)), -11, 6, 11); c.fillStyle = '#4a1780'; c.fillRect(s * 20 - 11, -19 + (s > 0 ? 0 : 0), 22, 5); }
    c.fillStyle = '#1a0830'; c.fillRect(-12, 9, 24, 5); c.fillStyle = '#fff'; c.fillRect(-9, 9, 4, 4); c.fillRect(5, 9, 4, 4); c.restore();
  }
}
