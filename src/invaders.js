// Mini-jeu Space Invaders 2D (Easter egg "Hallucination Invader").
// Canvas 2D pur : ton bateau tire des boulets sur 3 rangées d'invaders rétro.
// Contrôles : flèches/ZQSD ou glisser (tactile) pour piloter, Espace ou toucher pour tirer.

const INVADER_PATTERN = [
  '..#.....#..',
  '...#...#...',
  '..#######..',
  '.##.###.##.',
  '###########',
  '#.#######.#',
  '#.#.....#.#',
  '...##.##...'
];

const ROW_COLORS = ['#ff3df0', '#39ff14', '#35e0ff'];
const CELL = 3;
const FW = 480;
const FH = 560;
const PLAYER_Y = FH - 52;

export class InvadersMinigame {
  constructor(canvas, audio, scoreEl = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audio = audio;
    this.scoreEl = scoreEl;
    this.running = false;
    this.onEnd = null;
    this.keys = new Set();
    this.touchX = null;
    this.firingTouch = false;
    this._bindInput();
    this._stars = Array.from({ length: 70 }, () => ({ x: Math.random() * FW, y: Math.random() * FH, s: Math.random() * 1.8 + 0.4 }));
  }

  _bindInput() {
    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (['ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    const toGameX = (clientX) => {
      const rect = this.canvas.getBoundingClientRect();
      return ((clientX - rect.left) / rect.width) * FW;
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.running) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.touchX = toGameX(e.clientX);
      this.firingTouch = true;
      e.preventDefault();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.running || this.touchX === null) return;
      this.touchX = toGameX(e.clientX);
    });
    const release = () => { this.firingTouch = false; this.touchX = null; };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.style.touchAction = 'none';
  }

  start(onEnd) {
    this.onEnd = onEnd;
    this.playerX = FW / 2;
    this.bullets = [];
    this.fireTimer = 0;
    this.dir = 1;
    this.stepTimer = 0;
    this.stepInterval = 0.55;
    this.dropY = 0;
    this.kills = 0;
    this.invaders = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 8; c++) {
        this.invaders.push({ x: 44 + c * 49, y: 62 + r * 46, alive: true, row: r });
      }
    }
    this._updateScore();
    this.running = true;
    this._lastTs = performance.now();
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame((ts) => this._loop(ts));
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  quit() {
    if (this.running) this._end(false);
  }

  _updateScore() {
    if (this.scoreEl) {
      const alive = this.invaders.filter((i) => i.alive).length;
      this.scoreEl.innerHTML = `<span>👾 Invaders restants : ${alive}</span><span>🏆 Détruits : ${this.kills}</span>`;
    }
  }

  _loop(ts) {
    if (!this.running) return;
    const dt = Math.min((ts - this._lastTs) / 1000, 0.05);
    this._lastTs = ts;
    this._update(dt);
    if (this.running) this._draw();
    if (this.running) this._raf = requestAnimationFrame((t2) => this._loop(t2));
  }

  _end(won) {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this._raf);
    if (this.audio) {
      if (won) this.audio.invaderWin();
      else this.audio.invaderLose();
    }
    const cb = this.onEnd;
    this.onEnd = null;
    if (cb) cb(won);
  }

  _update(dt) {
    const speed = 270;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.keys.has('KeyQ')) this.playerX -= speed * dt;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) this.playerX += speed * dt;
    if (this.touchX !== null) {
      const diff = this.touchX - this.playerX;
      this.playerX += Math.max(-speed * 1.8 * dt, Math.min(speed * 1.8 * dt, diff));
    }
    this.playerX = Math.max(24, Math.min(FW - 24, this.playerX));

    this.fireTimer -= dt;
    const wantFire = this.keys.has('Space') || this.firingTouch;
    if (wantFire && this.fireTimer <= 0) {
      this.bullets.push({ x: this.playerX, y: PLAYER_Y - 16 });
      this.fireTimer = 0.34;
      if (this.audio) this.audio.invaderShoot();
    }
    for (const b of this.bullets) b.y -= 430 * dt;
    this.bullets = this.bullets.filter((b) => b.y > -12);

    // Déplacement de la formation par pas, de plus en plus rapide à mesure des pertes
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      const alive = this.invaders.filter((i) => i.alive);
      if (alive.length) {
        const minX = Math.min(...alive.map((i) => i.x));
        const maxX = Math.max(...alive.map((i) => i.x));
        const w = 33;
        if (this.dir > 0 && maxX + w >= FW - 8) { this.dir = -1; this.dropY += 16; }
        else if (this.dir < 0 && minX <= 8) { this.dir = 1; this.dropY += 16; }
        for (const inv of alive) inv.x += this.dir * 10;
        if (alive.some((i) => i.y + this.dropY + 24 >= PLAYER_Y - 6)) {
          this._end(false);
          return;
        }
      }
      this.stepTimer = this.stepInterval;
    }

    // Collisions boulets / invaders
    for (const b of this.bullets) {
      for (const inv of this.invaders) {
        if (!inv.alive) continue;
        const iy = inv.y + this.dropY;
        if (b.x >= inv.x && b.x <= inv.x + 33 && b.y >= iy && b.y <= iy + 24) {
          inv.alive = false;
          b.y = -999;
          this.kills++;
          if (this.audio) this.audio.invaderBoom();
          this.stepInterval = Math.max(0.16, 0.55 - this.kills * 0.016);
          this._updateScore();
          break;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => b.y > -100);
    if (this.invaders.every((i) => !i.alive)) this._end(true);
  }

  _drawInvader(x, y, color) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    for (let r = 0; r < INVADER_PATTERN.length; r++) {
      const row = INVADER_PATTERN[r];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === '#') ctx.fillRect(x + c * CELL, y + r * CELL, CELL - 0.5, CELL - 0.5);
      }
    }
  }

  _draw() {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, FH);
    grad.addColorStop(0, '#05020f');
    grad.addColorStop(1, '#12041f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, FW, FH);

    ctx.fillStyle = '#ffffff';
    for (const s of this._stars) {
      ctx.globalAlpha = 0.35 + (s.s % 1) * 0.4;
      ctx.fillRect(s.x, (s.y + performance.now() * 0.008 * s.s) % FH, s.s, s.s);
    }
    ctx.globalAlpha = 1;

    for (const inv of this.invaders) {
      if (inv.alive) this._drawInvader(inv.x, inv.y + this.dropY, ROW_COLORS[inv.row]);
    }

    // Boulets
    ctx.fillStyle = '#ffe14d';
    ctx.shadowColor = '#ffe14d';
    ctx.shadowBlur = 8;
    for (const b of this.bullets) ctx.fillRect(b.x - 2, b.y - 7, 4, 14);
    ctx.shadowBlur = 0;

    // Ton bateau (pixel-art simplifié)
    const px = this.playerX;
    ctx.fillStyle = '#ffb703';
    ctx.fillRect(px - 3, PLAYER_Y - 22, 6, 14);
    ctx.fillStyle = '#f5ead6';
    ctx.beginPath();
    ctx.moveTo(px, PLAYER_Y - 34);
    ctx.lineTo(px - 13, PLAYER_Y - 4);
    ctx.lineTo(px + 13, PLAYER_Y - 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(px - 17, PLAYER_Y - 6, 34, 7);
    ctx.fillStyle = '#111111';
    ctx.fillRect(px - 2, PLAYER_Y - 20, 4, 6);
  }
}
