// HUD arcade + Journal de Bord absurde (généré au Game Over).
import { clamp, angleDiff } from './config.js';

const $ = (id) => document.getElementById(id);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Jauges : la couleur glisse en continu de l'état plein à l'orange, puis au rouge critique.
// Pour chaque jauge : [niveau %, couleur de gauche, couleur de droite]
const GAUGE = {
  morale: [[75, [255, 93, 143], [255, 179, 200]], [45, [255, 140, 66], [255, 200, 110]], [15, [214, 24, 31], [255, 84, 60]]],
  hull: [[75, [87, 200, 75], [182, 240, 154]], [45, [240, 160, 20], [255, 214, 70]], [15, [214, 24, 31], [255, 84, 60]]],
  turbo: [[75, [255, 154, 31], [255, 210, 62]], [45, [255, 122, 26], [255, 170, 48]], [15, [200, 30, 30], [255, 84, 50]]]
};
function gaugeColors(stops, v) {
  if (v >= stops[0][0]) return stops[0].slice(1);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (v >= b[0]) {
      const k = (a[0] - v) / (a[0] - b[0]);
      return [1, 2].map((c) => a[c].map((x, n) => Math.round(x + (b[c][n] - x) * k)));
    }
  }
  return stops[stops.length - 1].slice(1);
}
function paintGauge(bar, label, kind, value, override) {
  const v = Math.round(value);
  const key = override ? 'x' : v;
  if (bar._gauge === key) return; // rien à repeindre
  bar._gauge = key;
  const [l, r] = gaugeColors(GAUGE[kind], v);
  bar.style.background = override ? '' : `linear-gradient(90deg, rgb(${l}), rgb(${r}))`;
  if (label) label.style.color = v < 45 ? `rgb(${r})` : '';
  bar.classList.toggle('critical', !override && kind !== 'turbo' && v <= 15);
}

export class Hud {
  constructor() {
    this.moraleBar = $('moraleBar'); this.moraleVal = $('moraleVal');
    this.hullBar = $('hullBar'); this.hullVal = $('hullVal');
    this.turboBar = $('turboBar'); this.turboVal = $('turboVal');
    this.scoreVal = $('scoreVal'); this.comboVal = $('comboVal');
    this.distanceVal = $('distanceVal'); this.speedVal = $('speedVal');
    this.needle = $('compassNeedle'); this.warning = $('warning');
    this.windArrow = $('windArrow'); this.windSpeed = $('windSpeed');
    this.wheelSvg = $('wheelSvg');
    this.timeVal = $('timeVal');
    this.finishVal = $('finishVal');
    this.finishBarFill = $('finishBarFill');
    this.rumVal = $('rumVal');
    this.pirateBarFill = $('pirateBarFill');
    this.pirateRank = $('pirateRank');
    this.trimSlider = $('trimSlider');
    this.volMusic = $('volMusic');
    this.volMusicVal = $('volMusicVal');
    this.volSfx = $('volSfx');
    this.volSfxVal = $('volSfxVal');
    this.radar = $('radar');
    this.rctx = this.radar ? this.radar.getContext('2d') : null;
    this.bannerEl = $('banner'); this.bannerTitle = $('bannerTitle'); this.bannerSub = $('bannerSub');
    this.popups = $('popups'); this.weatherBadge = $('weatherBadge');
    this.welcomeWeather = $('welcomeWeather');
    this._bannerTimer = null;
  }

  setWeather(text) {
    if (this.weatherBadge) this.weatherBadge.textContent = text;
    if (this.welcomeWeather) this.welcomeWeather.textContent = text;
  }

  update(o) {
    this.moraleBar.style.width = o.morale + '%';
    paintGauge(this.moraleBar, this.moraleVal, 'morale', o.morale, !!o.mutiny);
    this.moraleVal.textContent = Math.round(o.morale) + '%';
    this.hullBar.style.width = o.hull + '%';
    paintGauge(this.hullBar, this.hullVal, 'hull', o.hull, false);
    this.hullVal.textContent = Math.round(o.hull) + '%';
    this.turboBar.style.width = o.turbo + '%';
    paintGauge(this.turboBar, this.turboVal, 'turbo', o.turbo, false);
    this.turboVal.textContent = Math.round(o.turbo) + '%';
    this.scoreVal.textContent = o.score.toLocaleString('fr-FR');
    this.comboVal.textContent = 'COMBO ×' + o.combo;
    this.comboVal.classList.toggle('hot', o.combo >= 3);
    this.distanceVal.textContent = o.distance >= 1000
      ? (o.distance / 1000).toFixed(2).replace('.', ',') + ' km'
      : Math.round(o.distance) + ' m';
    this.speedVal.textContent = Math.round(o.speedKnots);

    if (o.compassCrazy) {
      this.needle.style.transform = `rotate(${(Math.random() * 720 - 360).toFixed(0)}deg)`;
      document.body.classList.add('compass-crazy');
    } else {
      docBodyRemoveCrazy();
      this.needle.style.transform = `rotate(${o.headingDeg.toFixed(0)}deg)`;
    }

    // Vent à côté de la boussole + barre à roue qui tourne avec le cap
    if (this.windArrow && o.windRelDeg !== undefined) {
      this.windArrow.style.transform = `rotate(${o.windRelDeg.toFixed(0)}deg)`;
    }
    if (this.windSpeed && o.windLabel) this.windSpeed.textContent = o.windLabel;
    if (this.wheelSvg) this.wheelSvg.style.transform = `rotate(${o.headingDeg.toFixed(0)}deg)`;
    if (this.finishVal && o.finishProgress !== undefined) {
      if (o.finishDone) {
        this.finishVal.textContent = '🏁 Pigeon Point atteint ! Mode Infini';
        if (this.finishBarFill) this.finishBarFill.style.width = '100%';
      } else {
        const m = Math.min(3000, Math.max(0, Math.round(o.finishProgress * 3000)));
        this.finishVal.textContent = `🏁 Pigeon Point · ${m.toLocaleString('fr-FR')} / 3 000 m`;
        if (this.finishBarFill) this.finishBarFill.style.width = `${Math.round(o.finishProgress * 100)}%`;
      }
    }
    if (this.rumVal && o.rumCount !== undefined) {
      this.rumVal.textContent = `🛢️ Fûts de rhum : ${o.rumCount}`;
      if (this.pirateBarFill) this.pirateBarFill.style.width = `${Math.round((o.pirateProgress || 0) * 100)}%`;
      if (this.pirateRank) this.pirateRank.textContent = o.pirateRank || '';
    }
    if (this.timeVal && o.timeSec !== undefined) {
      const ts = Math.max(0, Math.floor(o.timeSec));
      this.timeVal.textContent = `⏱️ ${Math.floor(ts / 60)}:${String(ts % 60).padStart(2, '0')}`;
    }
    if (this.trimSlider && o.trimOpt !== undefined) {
      const lo = Math.max(0, (o.trimOpt - 0.09) * 100);
      const hi = Math.min(100, (o.trimOpt + 0.09) * 100);
      this.trimSlider.style.background = `linear-gradient(90deg, #2b3f52 0%, #2b3f52 ${lo}%, #4ade80 ${lo}%, #4ade80 ${hi}%, #2b3f52 ${hi}%)`;
    }
    if (o.radar && this.rctx) this._drawRadar(o.radar);

    if (o.warning) {
      this.warning.textContent = o.warning;
      this.warning.classList.remove('hidden');
    } else {
      this.warning.classList.add('hidden');
    }
    document.body.classList.toggle('mutiny', !!o.mutiny);
    document.body.classList.toggle('siren-active', !!o.inSiren);
    document.body.classList.toggle('turbo-on', !!o.turboActive);
  }

  // Radar head-up 130×130 : le haut du cadran = le cap du bateau, gradué 0-360°.
  _drawRadar(r) {
    const ctx = this.rctx;
    if (!ctx) return;
    const S = 130, C = S / 2, R = S / 2;
    const range = r.range || 260;
    const scale = (R - 4) / range;
    const crazy = !!r.compassCrazy;
    const jit = () => (crazy ? (Math.random() - 0.5) * 10 : 0);
    const wob = crazy ? (Math.random() - 0.5) * 0.8 : 0;
    const proj = (x, z) => {
      const dx = x - r.x, dz = z - r.z;
      const fwd = dx * Math.sin(r.yaw) + dz * (-Math.cos(r.yaw));
      const right = dx * Math.cos(r.yaw) + dz * Math.sin(r.yaw);
      return [C + right * scale + jit(), C - fwd * scale + jit(), Math.hypot(right, fwd)];
    };

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(C, C, R - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(6, 38, 54, 0.92)';
    ctx.fillRect(0, 0, S, S);

    // Secteurs de vent sur le pourtour : vert = bon vent, jaune = travers, rouge = vent debout
    ctx.lineWidth = 5;
    for (let deg = 0; deg < 360; deg += 6) {
      const a = (deg * Math.PI) / 180;
      const rel = Math.abs(angleDiff(r.yaw + a, r.windYaw));
      ctx.strokeStyle = rel > 2.35 ? 'rgba(255,70,70,0.85)' : rel > 1.15 ? 'rgba(255,210,62,0.8)' : 'rgba(74,222,128,0.9)';
      ctx.beginPath();
      ctx.arc(C, C, R - 5, a - Math.PI / 2, a - Math.PI / 2 + 0.11);
      ctx.stroke();
    }

    // Cercles de distance
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    [0.33, 0.66, 0.96].forEach((f) => { ctx.beginPath(); ctx.arc(C, C, (R - 3) * f, 0, Math.PI * 2); ctx.stroke(); });

    // Graduations : ticks tous les 30°, labels cardinaux (tournent avec le cap)
    ctx.fillStyle = 'rgba(255,233,168,0.9)';
    ctx.font = '700 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(255,233,168,0.55)';
    for (let h = 0; h < 360; h += 30) {
      const a = angleDiff((h * Math.PI) / 180, r.yaw) + wob;
      const x1 = C + Math.sin(a) * (R - 13), y1 = C - Math.cos(a) * (R - 13);
      const x2 = C + Math.sin(a) * (R - 9), y2 = C - Math.cos(a) * (R - 9);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (h % 90 === 0) ctx.fillText(h + '°', C + Math.sin(a) * (R - 19), C - Math.cos(a) * (R - 19));
    }

    const w = r.world;
    if (w) {
      // Zones de sirènes : halos roses pulsants
      for (const z of w.sirens) {
        const [sx, sy, d] = proj(z.mesh.position.x, z.mesh.position.z);
        if (d > range) continue;
        const rr = Math.max(7, z.radius * scale);
        ctx.fillStyle = `rgba(255,79,163,${0.14 + 0.1 * Math.sin((r.time || 0) * 3 + z.phase)})`;
        ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,120,190,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.stroke();
      }
      // Îlots (marron) et rochers (gris)
      for (const isl of w.islands) {
        const [sx, sy, d] = proj(isl.mesh.position.x, isl.mesh.position.z);
        if (d > range) continue;
        const rr = Math.max(3, Math.min(24, isl.radius * scale));
        ctx.fillStyle = '#b08d57';
        ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#6b4f2a'; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.fillStyle = '#9aa3ad';
      for (const rock of w.rocks) {
        const [sx, sy, d] = proj(rock.mesh.position.x, rock.mesh.position.z);
        if (d > range) continue;
        ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fill();
      }
      // Anneaux de rhum (points jaunes lumineux)
      ctx.fillStyle = '#ffd23e';
      ctx.shadowColor = '#ffd23e';
      ctx.shadowBlur = 5;
      for (const ring of w.rings) {
        if (!ring.mesh.visible) continue;
        const [sx, sy, d] = proj(ring.mesh.position.x, ring.mesh.position.z);
        if (d > range) continue;
        ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
      // Bouteilles à la mer (points verts)
      for (const b of w.bottles) {
        if (!b.mesh.visible) continue;
        const [sx, sy, d] = proj(b.mesh.position.x, b.mesh.position.z);
        if (d > range) continue;
        ctx.fillStyle = '#4ade80';
        ctx.beginPath(); ctx.arc(sx, sy, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#eafff1';
        ctx.beginPath(); ctx.arc(sx, sy, 1.1, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Flèche vent cyan sur le pourtour (direction vers laquelle souffle le vent, relative au cap)
    const wa = angleDiff(r.windYaw, r.yaw) + wob;
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(wa);
    ctx.fillStyle = '#35e0ff';
    ctx.beginPath();
    ctx.moveTo(0, -(R - 15));
    ctx.lineTo(-5, -(R - 23));
    ctx.lineTo(5, -(R - 23));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Bateau doré au centre, pointe en haut (head-up)
    ctx.fillStyle = '#ffd23e';
    ctx.strokeStyle = '#7a4d00';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(C, C - 8);
    ctx.lineTo(C - 5, C + 6);
    ctx.lineTo(C + 5, C + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brouillage Boussole Folle : parasites + liseré rouge
    if (crazy) {
      ctx.strokeStyle = 'rgba(255,80,80,0.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 14; i++) {
        const x = Math.random() * S, y = Math.random() * S;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (Math.random() - 0.5) * 36, y + (Math.random() - 0.5) * 10);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,70,70,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(C, C, R - 3, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // Hall of Fame arcade (top 5 local) rendu dans un conteneur de modale, nouveau record surligné
  renderHallOfFame(elId, list, highlightIdx = -1) {
    const el = $(elId);
    if (!el) return;
    const ranks = ['1er', '2e', '3e', '4e', '5e'];
    let html = '<div class="hallTitle">🏆 HALL OF FAME</div>';
    for (let i = 0; i < 5; i++) {
      const e = list[i];
      if (e) {
        html += `<div class="hallRow${i === highlightIdx ? ' hallNew' : ''}"><span class="hallRank rank${i + 1}">${ranks[i]}</span><span class="hallShip">${e.ship}</span><span class="hallDist">${Math.round(e.distance).toLocaleString('fr-FR')} m</span><span class="hallScore">${e.score.toLocaleString('fr-FR')} pts</span></div>`;
      } else {
        html += `<div class="hallRow hallEmpty"><span class="hallRank">${ranks[i]}</span><span class="hallShip">· · ·</span><span class="hallDist"></span><span class="hallScore"></span></div>`;
      }
    }
    el.innerHTML = html;
  }

  // Positionne les sliders de volume de la Pause (valeurs persistées lues par audio.js)
  syncVolumes(musicLevel, sfxLevel) {
    if (this.volMusic) this.volMusic.value = String(Math.round(musicLevel * 100));
    if (this.volMusicVal) this.volMusicVal.textContent = Math.round(musicLevel * 100) + '%';
    if (this.volSfx) this.volSfx.value = String(Math.round(sfxLevel * 100));
    if (this.volSfxVal) this.volSfxVal.textContent = Math.round(sfxLevel * 100) + '%';
  }

  banner(title, sub = '', ms = 2600, info = false) {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.bannerEl.classList.toggle('info', info);
    this.bannerEl.classList.remove('hidden');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => this.bannerEl.classList.add('hidden'), ms);
  }

  popup(text, cls = '') {
    const el = document.createElement('div');
    el.className = 'popup ' + cls;
    el.textContent = text;
    this.popups.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  showGameOver(stats, cause, hall = null) {
    $('gameOverTitle').textContent = cause === 'kraken' ? '🐙 Attrapé par le Kraken !' : '💥 Naufrage !';
    $('journal').innerHTML = this._journalHtml(stats);
    $('finalStats').innerHTML =
      `<span>🏆 Score : ${stats.score.toLocaleString('fr-FR')}</span>` +
      `<span>📏 Distance : ${Math.round(stats.distance)} m</span>` +
      `<span>🍹 Anneaux : ${stats.rings}</span>` +
      `<span>🛢️ Fûts de rhum : ${stats.barrels || 0}</span>` +
      `<span>🚩 Portes : ${stats.gates || 0}</span>` +
      `<span>🍾 Bouteilles : ${stats.bottles || 0}</span>` +
      `<span>🌊 Figures : ${stats.tricks}</span>` +
      `<span>⚡ Combo max : ×${stats.maxCombo}</span>`;
    if (hall) this.renderHallOfFame('gameOverHall', hall.list, hall.highlight);
    $('gameOverScreen').classList.remove('hidden');
  }

  _journalHtml(s) {
    const debut = pick([
      `Journal de bord du <b>${s.boatName}</b>, capitaine jusqu'au bout (ou presque).`,
      `Ici le capitaine du <b>${s.boatName}</b>. Il fait beau, il fait chaud, tout va partir en cacahuète.`,
      `Note pour les assureurs : le <b>${s.boatName}</b> a vécu une journée… mouvementée.`
    ]);
    const faits = [];
    if (s.rings > 0) faits.push(pick([
      `Nous avons traversé ${s.rings} anneau(x) de rhum. L'équipage titube, mais avec le sourire.`,
      `${s.rings} courant(s) de rhum franchi(s). Le perroquet chante désormais en si bémol.`
    ]));
    if (s.gates > 0) faits.push(pick([
      `${s.gates} porte(s) de régate franchie(s) au cordeau. Le comité de course applaudit (avec des réserves).`,
      `Nous avons passé ${s.gates} porte(s) sans toucher les fanions. Presque.`
    ]));
    if (s.barrels > 0) faits.push(pick([
      `${s.barrels} fût(s) de rhum récupéré(s) dans les courants. L'équipage trinque à chaque passage, la cale est pleine... de souvenirs.`,
      `Nous avons repêché ${s.barrels} fût(s) de rhum. Le perroquet réclame officiellement le grade de capitaine du tonneau.`
    ]));
    if (s.bottles > 0) faits.push(pick([
      `${s.bottles} bouteille(s) à la mer repêchée(s). Note retrouvée : « Cap au 240, attention aux récifs ! » — signé Tonio.`,
      `Nous avons ouvert ${s.bottles} message(s) en bouteille. Dedans : un poème, un rhum, et toujours pas de carte au trésor.`
    ]));
    if (s.tricks > 0) faits.push(pick([
      `${s.tricks} figure(s) acrobatique(s) sur les vagues. Le juge olympique a pleuré.`,
      `Nous avons exécuté ${s.tricks} salto(s) périlleux. Personne n'a vomi. Miracle.`
    ]));
    if (s.bumps > 2) faits.push(pick([
      `Le timonier a « embrassé » les rochers ${s.bumps} fois. Les rochers n'ont pas répondu.`,
      `${s.bumps} collisions avec la géologie locale. La coque a émis un avis contraire.`
    ]));
    if (s.mutinies > 0) faits.push(pick([
      `L'équipage s'est mutiné ${s.mutinies} fois. Victoire du perroquet, chef de la révolte.`,
      `Mutinerie(s) : ${s.mutinies}. Revendication officielle : « plus de rhum, moins de rochers ».`
    ]));
    if (s.sirenTime > 4) faits.push(`Le Chant des Sirènes nous a retenus ${Math.round(s.sirenTime)} s. Elles chantaient faux, mais avec conviction. Nous avons failli rester vivre sur un récif.`);
    if (s.weatherText) faits.push(`Météo relevée à Trinité-et-Tobago : ${s.weatherText.replace(/^🌦[^·]*·\s*/, '')} — les dieux de la mer étaient d'humeur variable.`);
    if (!faits.length) faits.push('Calme plat, mer d’huile… puis le Kraken a dit bonjour.');
    const fin = pick([
      'Le Kraken nous a gentiment déposé sur un nuage. Il avait l’air sympa, en fait.',
      'Dernier mot du capitaine : « On remonte à bord dès que la pieuvre a fini sa sieste. »',
      'Signé : le capitaine, mouillé jusqu’aux chaussettes, mais le sourire aux lèvres.'
    ]);
    const corps = faits.map((f) => `<p>${f}</p>`).join('');
    return `<p><i>${debut}</i></p>${corps}<p>${fin}</p><p style="text-align:right">— Capitaine, ${new Date().toLocaleDateString('fr-FR')}</p>`;
  }
}

function docBodyRemoveCrazy() { document.body.classList.remove('compass-crazy'); }
export { clamp };
