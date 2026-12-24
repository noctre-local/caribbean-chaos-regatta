// CARIBBEAN CHAOS REGATTA — boucle principale, physique arcade et règles du jeu.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BOATS, clamp, lerp, angleDiff, swellHop, HOP_GRAVITY } from './config.js';
import { fetchWeather, effectiveSky, weatherBadgeText } from './weather.js';
import { AudioEngine } from './audio.js';
import { Sea } from './sea.js';
import { Sky } from './sky.js';
import { createBoat, updateBoatAnimations, updateSailAnimation, setRimLight, setWetness, createWakeMesh } from './boatFactory.js';
import { WaterSplash } from './splash.js';
import { InvadersMinigame } from './invaders.js';
import { CaleEnVracMinigame } from './caleEnVrac.js';
import { World } from './world.js';
import { Controls } from './controls.js';
import { Hazards, MUTINY_BANNERS } from './hazards.js';
import { Hud } from './hud.js';
import { initPWA } from './pwa.js';

const $ = (id) => document.getElementById(id);

// ---------- Rendu ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('webglError').classList.remove('hidden');
  $('welcomeScreen').classList.add('hidden');
  throw e;
}
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
$('gameCanvas').appendChild(renderer.domElement);

const scene = new THREE.Scene();

// Éclairage ambiant lumineux + Environment Map PBR : sans cela les textures
// Meshy (.glb) rendent sombres/marron sous la seule lumière dorée du soleil.
// PMREMGenerator + RoomEnvironment (addons Three.js du CDN) génère la carte
// d'environnement appliquée à tous les matériaux standard de la scène.
try {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  pmremGenerator.dispose();
} catch (e) {
  console.warn('Environment Map indisponible, repli éclairage classique :', e);
}
const hemiLight = new THREE.HemisphereLight(0xbfe3ff, 0x12a5b4, 1.2);
scene.add(hemiLight);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1500);
camera.position.set(12, 6, 14);

// Post-processing cinéma : ACES (via OutputPass) + bloom subtil
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.35, 0.6, 0.85);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ---------- Profil qualité adaptatif (Auto / Haute / Éco) ----------
const IS_MOBILE = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820 || 'ontouchstart' in window;
let qualityMode = 'auto';
try { qualityMode = localStorage.getItem('ccr_quality') || 'auto'; } catch (e) { /* stockage indisponible */ }
function qualityProfileFor(mode) {
  if (mode === 'high') return { pixelRatio: Math.min(window.devicePixelRatio || 1, 2), seaSegments: 170, bloom: true };
  if (mode === 'eco') return { pixelRatio: 1, seaSegments: 96, bloom: false };
  return IS_MOBILE
    ? { pixelRatio: 1.5, seaSegments: 96, bloom: false }
    : { pixelRatio: Math.min(window.devicePixelRatio || 1, 2), seaSegments: 160, bloom: true };
}
let currentSeaSegments = qualityProfileFor(qualityMode).seaSegments;
let autoDegradeLevel = 0;
let fpsEma = 60;
let lowFpsTimer = 0;
function rebuildSea(segments) {
  scene.remove(sea.mesh);
  sea.dispose();
  sea = new Sea(scene, segments);
  for (const k of ['uTopColor', 'uHorizonColor', 'uSunColor', 'uSunDir', 'uSunK']) splash.u[k].value = sea.uniforms[k].value, splash.points.material.uniforms[k] = sea.uniforms[k];
  sea.setMode(skyParams.sky);
  currentSeaSegments = segments;
}
function applyQuality(mode, announce = false) {
  qualityMode = mode;
  try { localStorage.setItem('ccr_quality', mode); } catch (e) { /* ignore */ }
  const prof = qualityProfileFor(mode);
  renderer.setPixelRatio(prof.pixelRatio);
  composer.setPixelRatio(prof.pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.enabled = prof.bloom;
  if (typeof sea !== 'undefined' && prof.seaSegments !== currentSeaSegments) rebuildSea(prof.seaSegments);
  if (typeof hud !== 'undefined') {
    document.querySelectorAll('.quality-btn').forEach((b) => b.classList.toggle('selected', b.dataset.quality === mode));
    if (announce) hud.popup(`⚙️ Qualité : ${mode === 'auto' ? 'Auto' : mode === 'high' ? 'Haute' : 'Éco'}`, 'cyan');
  }
}

let sea = new Sea(scene, currentSeaSegments);
const sky = new Sky(scene);
const world = new World(scene);
const controls = new Controls();
const hazards = new Hazards();
const hud = new Hud();
const audio = new AudioEngine();
const flashEl = $('flash');
sky.onFlash = () => { if (audio.ctx) audio.thunder(); vibrate(45); };

// Sillage en V shader + particules d'éclaboussures d'étrave (boatFactory)
const wake = createWakeMesh();
scene.add(wake);
const splash = new WaterSplash(scene, sea.uniforms, IS_MOBILE ? 800 : 1500);
// Dauphins : gerbe à la sortie, plongeon plus lourd, écume au passage
world.onDolphin = (kind, x, y, z, vx, vz) => {
  if (kind === 'swim') { sea.foam.stamp(x, z, 0.9, 0.7, 0.5, 0.5); return; }
  const dive = kind === 'in';
  splash.burst(x, y, z, dive ? 0.85 : 0.55, dive ? 7.2 : 4.8, vx, vz, dive ? (IS_MOBILE ? 26 : 46) : (IS_MOBILE ? 14 : 24));
  sea.foam.ripple(x, z, dive ? 1.9 : 1.3, dive ? 1 : 0.7);
};

// Kraken : l'eau bouillonne autour de lui, explose quand il surgit, frappe ou replonge
const krakenFx = { y: 0, timer: 0, wasOut: false, wasSinking: false };
function updateKrakenWater(dt, t) {
  const K = world.kraken;
  if (!K || !K.mesh.visible || dt <= 0) { krakenFx.wasOut = false; krakenFx.wasSinking = false; krakenFx.y = -7; return; }
  const m = K.mesh.position, wh = sea.sample(m.x, m.z, t, waveAmp), n = IS_MOBILE ? 0.5 : 1;
  const vy = (m.y - krakenFx.y) / dt; krakenFx.y = m.y;
  const top = m.y + (K.bodyH || 9) - 0.5 - wh; // hauteur émergée
  const br = K.bodyR || 4.7;
  if (top > 0) {
    const force = clamp(0.45 + Math.abs(vy) * 0.25, 0.45, 1.15);
    sea.foam.stamp(m.x, m.z, br + 0.5, force, 0.3, 1);
    for (let i = 0; i < 2; i++) { // remous irréguliers sur le pourtour
      const a = Math.random() * 6.283, r = br * (0.75 + Math.random() * 0.6);
      sea.foam.stamp(m.x + Math.cos(a) * r, m.z + Math.sin(a) * r, 1 + Math.random() * 1.6, force, 0.7, 0.8);
    }
    krakenFx.timer -= dt;
    if (krakenFx.timer <= 0) {
      const moving = Math.abs(vy) > 0.6;
      krakenFx.timer = moving ? 0.16 : 0.55;
      const a = Math.random() * 6.283;
      splash.burst(m.x + Math.cos(a) * 3.4, wh, m.z + Math.sin(a) * 3.4, moving ? 1.6 : 0.9, moving ? 7.5 : 4, 0, 0, Math.round((moving ? 30 : 14) * n));
      if (moving || Math.random() < 0.4) sea.foam.ripple(m.x, m.z, moving ? 6 : 4.5, moving ? 1 : 0.55);
    }
  }
  if (top > 0 && !krakenFx.wasOut) { // la surface explose
    krakenFx.wasOut = true;
    splash.burst(m.x, wh, m.z, 3.8, 16, 0, 0, Math.round(190 * n));
    sea.foam.ripple(m.x, m.z, 8, 1.1);
  }
  if (K.sinking && !krakenFx.wasSinking) { // il replonge, avec une lame vers le bateau
    const bx = player.group.position.x - m.x, bz = player.group.position.z - m.z, d = Math.hypot(bx, bz) || 1;
    splash.burst(m.x + (bx / d) * 4, wh, m.z + (bz / d) * 4, 3, 10, (bx / d) * 9, (bz / d) * 9, Math.round(130 * n));
    sea.foam.ripple(m.x, m.z, 9, 1.1);
  }
  krakenFx.wasSinking = K.sinking;
}

// Coque : lame d'étrave des deux bords, bouillon de poupe, gerbe quand l'étrave retombe dans un creux
const hullFx = { bow: 0, spray: 0, slam: 0, pitch: 0, x: 0, z: 0 };
function updateHullWater(dt, t, boost) {
  if (dt <= 0) return;
  const p = player.group.position, dir = forwardDir(player.yaw), right = rightDir(dir), sp = player.speed;
  const sf = clamp(sp / 16, 0, 1.4);
  const pitch = player.group.rotation.x, rate = (pitch - hullFx.pitch) / dt; hullFx.pitch = pitch;
  hullFx.slam -= dt;
  if (player.airborne || sf < 0.08) return;
  const st = -3.4; // poupe
  // sillage continu même quand les images sont espacées : on remplit le chemin parcouru
  const sx = p.x + dir.x * st, sz = p.z + dir.z * st, gap = Math.hypot(sx - hullFx.x, sz - hullFx.z);
  const steps = gap > 12 ? 1 : Math.max(1, Math.ceil(gap / 0.8));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps, qx = gap > 12 ? sx : hullFx.x + (sx - hullFx.x) * f, qz = gap > 12 ? sz : hullFx.z + (sz - hullFx.z) * f;
    sea.foam.stamp(qx, qz, 1.45 + 0.4 * boost, Math.min(1.05, 0.38 + sf * 0.5 + boost * 0.22), 0.25, Math.min(1, 0.3 + sf));
  }
  hullFx.x = sx; hullFx.z = sz;
  for (const o of [-1, 1]) sea.foam.stamp(p.x + right.x * o * 1.2 + dir.x * 0.6, p.z + right.z * o * 1.2 + dir.z * 0.6, 0.85, 0.5 * sf + 0.12, 0.3 * sf, 0.4 * sf);
  hullFx.bow -= dt * Math.max(sp, 3);
  for (let back = 0; hullFx.bow <= 0 && back < 6; back++) { // une lame tous les 1,1 m parcourus
    hullFx.bow += 1.1;
    const bk = 3.1 - back * 1.1;
    for (const o of [-1, 1]) {
      const out = sp * 0.24 + 0.5;
      sea.foam.bowWave(p.x + dir.x * bk + right.x * o * 0.8, p.z + dir.z * bk + right.z * o * 0.8,
        right.x * o * out + dir.x * sp * 0.12, right.z * o * out + dir.z * sp * 0.12, Math.min(1, 0.25 + sf * 0.75));
    }
  }
  const bx = p.x + dir.x * 3.5, bz = p.z + dir.z * 3.5, by = sea.sample(bx, bz, t, waveAmp);
  hullFx.spray -= dt;
  if (sp > 5 && hullFx.spray <= 0) {
    hullFx.spray = 0.07;
    for (const o of [-1, 1]) splash.sheet(bx, by + 0.1, bz, right.x * o, right.z * o, dir.x, dir.z, sp, 0.55 + 0.45 * sf + boost * 0.3, IS_MOBILE ? 1 : 3);
  }
  if (rate < -0.2 && sp > 7 && hullFx.slam <= 0) {
    hullFx.slam = 1.1;
    const pw = clamp(-rate * 2.2, 0.7, 1.5);
    for (const o of [-1, 1]) splash.sheet(bx, by + 0.1, bz, right.x * o, right.z * o, dir.x, dir.z, sp, 1.3 * pw, IS_MOBILE ? 14 : 30);
    sea.foam.ripple(bx, bz, 2.4, 0.8 * pw);
  }
}
// Deux hallucinations en alternance ; la prochaine est retenue d'une partie à l'autre
const TRIPS = {
  invaders: {
    game: new InvadersMinigame($('invadersCanvas'), audio, $('invadersScore')),
    title: '👾 HALLUCINATION INVADER', flash: '👾 TROP DE RHUM :<br>HALLUCINATION INVADER !',
    hint: 'Flèches / glisser pour piloter · Espace ou toucher maintenu pour tirer · Bats l\'armada, puis le Kraken !'
  },
  cale: {
    game: new CaleEnVracMinigame($('invadersCanvas'), audio, $('invadersScore')),
    title: '🌊 CALE EN VRAC', flash: '🌊 LA CALE PREND L\'EAU :<br>CALE EN VRAC !',
    hint: IS_MOBILE ? 'Glisse pour déplacer · touche pour tourner · balaie vers le bas pour lâcher · 5 rangées pour sauver la cale !'
      : '← → déplacer · ↑ tourner · ↓ accélérer · Espace lâcher · 5 rangées pour sauver la cale !'
  }
};
let trip = 'invaders';
try { trip = localStorage.getItem('ccr_trip') === 'cale' ? 'cale' : 'invaders'; } catch (e) { /* stockage indisponible */ }
const forcedTrip = new URLSearchParams(window.location.search).get('trip');
if (TRIPS[forcedTrip]) trip = forcedTrip;
world.setTrip(trip);
const minigame = { start: (cb) => TRIPS[trip].game.start(cb), stop: () => TRIPS[trip].game.stop(), quit: () => TRIPS[trip].game.quit() };

// Halo lumineux Turbo Rhum sous la coque (Boost : déjaugeage) — dégradé radial doux
const haloCanvas = document.createElement('canvas');
haloCanvas.width = haloCanvas.height = 128;
const haloCtx = haloCanvas.getContext('2d');
const haloGrad = haloCtx.createRadialGradient(64, 64, 4, 64, 64, 64);
haloGrad.addColorStop(0, 'rgba(255,255,255,0.9)');
haloGrad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
haloGrad.addColorStop(1, 'rgba(255,255,255,0)');
haloCtx.fillStyle = haloGrad;
haloCtx.fillRect(0, 0, 128, 128);
const haloGeo = new THREE.CircleGeometry(3.2, 28);
haloGeo.rotateX(-Math.PI / 2);
const haloMat = new THREE.MeshBasicMaterial({
  color: 0xff6a00, map: new THREE.CanvasTexture(haloCanvas),
  transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
});
const halo = new THREE.Mesh(haloGeo, haloMat);
halo.renderOrder = 1;
scene.add(halo);

// ---------- État du jeu ----------
let state = 'menu'; // menu | playing | gameover
let selectedBoatId = 'pearl';
let selectionSeq = 0;
let ambianceMode = 'cycle'; // défaut : cycle dynamique jour/nuit (2 min)
let weatherData = null;
let weatherTried = false;
let skyParams = effectiveSky(ambianceMode, null);
let waveAmp = 0.9;
let waveAmpTarget = skyParams.waveAmp;
const SEA_COLORS = { day: 0x12a5b4, golden: 0x1789a0, rain: 0x2a7f8c, storm: 0x24506b };
let seaColorTarget = SEA_COLORS.golden;

const player = {
  group: new THREE.Group(),
  model: null,
  yaw: 0,
  speed: 6,
  vy: 0,
  jumpY: 0,
  airborne: false,
  airtime: 0,
  trickRot: 0,
  trickRate: 0,
  hop: false,        // en l'air grâce à la houle (trajectoire balistique réelle)
  hopY: 0,
  hopPitch: 0,
  swell: { climb: 0, rest: 0 },
  kickX: 0, kickZ: 0, // élan de rebond après un choc
  roll: 0,            // coup de gîte, amorti
  krakenHurt: 0
};
let hitStop = 0;        // arrêt sur image très bref à l'impact
player.group.rotation.order = 'YXZ';
scene.add(player.group);

let turboGauge = 35;
let turboActive = false;
let currentWindYaw = -2.35; // direction vers laquelle souffle le vent (alizés, variation lente)
let currentWindNorm = 0.7;  // force du vent normalisée 0..~1,8 (depuis Open-Meteo)
const _sunDir = new THREE.Vector3();
let boostBlendSmooth = 0; // lissage activation Turbo (cabrage + halo), 0..1
let currentHeel = 0;      // gîte du bateau (radians, jusqu'à ~18°)
let currentLuff = 0;      // faseyement 0..1 (face au vent)
let currentHeadWind = 0;  // 0 = vent arrière, 1 = face au vent (adaptation de la houle sonore)
let currentTrimOpt = 0.65; // écoute optimale selon l'allure (zone verte du slider)
let prevTrimInZone = false;
let prevInSiren = false;
let finishTriggered = false; // ligne Pigeon Point (3 000 m) franchie cette run
let sailSnapTimer = 0;    // cadence du claquement de faseyement
let cameraMode = 0;       // 0 = poursuite arcade, 1 = poste de barre, 2 = drone/régate
let pausedFrom = 'playing'; // état repris après la pause
const CAMERA_NAMES = ['Vue Poursuite Arcade', 'Poste de Barre', 'Vue Drone / Régate'];
let combo = 1;
let comboTimer = 0;
let shake = 0;
let lastRingAt = -99;
let currentWarning = '';
let currentInSiren = false;
let sinking = 0;
let stats = freshStats();

function freshStats() {
  return { score: 0, distance: 0, rings: 0, tricks: 0, bumps: 0, mutinies: 0, sirenTime: 0, bottles: 0, gates: 0, barrels: 0, time: 0, maxCombo: 1 };
}

const BOTTLE_MESSAGES = [
  'Message de Tonio : Cap au 240, attention aux récifs !',
  '🍾 « Le rhum est bon, le cap est libre ! » — Tonio',
  '🍾 Message à la mer : « Moins de rochers, plus de rhum ! »',
  '🍾 Tonio confirme : le cap 240 tient toujours la route !',
  '🍾 « J’ai bu le rhum du message. Excellent millésime. » — Tonio'
];

// Persistance localStorage : meilleurs score/distance + navire favori
let best = (() => {
  try {
    return {
      score: +localStorage.getItem('ccr_best_score') || 0,
      distance: +localStorage.getItem('ccr_best_distance') || 0,
      fav: localStorage.getItem('ccr_fav_boat') || ''
    };
  } catch (e) { return { score: 0, distance: 0, fav: '' }; }
})();
function saveBest() {
  try {
    localStorage.setItem('ccr_best_score', String(best.score));
    localStorage.setItem('ccr_best_distance', String(best.distance));
    if (best.fav) localStorage.setItem('ccr_fav_boat', best.fav);
  } catch (e) { /* stockage indisponible */ }
}
function updateBestDisplay() {
  const el = $('bestStats');
  if (!el) return;
  if (best.score > 0 || best.distance > 0) {
    el.classList.remove('hidden');
    el.textContent = `🏆 Meilleur score : ${best.score.toLocaleString('fr-FR')} · 📏 ${Math.round(best.distance)} m${best.fav && BOATS[best.fav] ? ` · ⛵ ${BOATS[best.fav].name}` : ''}`;
  }
}
// Hall of Fame arcade : top 5 runs persistés en localStorage
function loadHall() {
  try {
    const arr = JSON.parse(localStorage.getItem('ccr_hall_of_fame') || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function recordHallOfFame() {
  const entry = {
    id: Date.now() + Math.random(),
    ship: cfg().name,
    shipId: selectedBoatId,
    distance: Math.round(stats.distance),
    score: stats.score
  };
  const list = loadHall();
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const trimmed = list.slice(0, 5);
  const highlight = trimmed.findIndex((e) => e.id === entry.id);
  try { localStorage.setItem('ccr_hall_of_fame', JSON.stringify(trimmed)); } catch (e) { /* ignore */ }
  return { list: trimmed, highlight };
}
async function shareScore() {
  const text = `🏴‍☠️ J'ai parcouru ${Math.round(stats.distance)} m (Score : ${stats.score}) à la barre du ${cfg().name} sur Caribbean Chaos Regatta ! Tu fais mieux ? 👉 https://mzanziq.com/caribbean-chaos-regatta/`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Caribbean Chaos Regatta', text, url: 'https://mzanziq.com/caribbean-chaos-regatta/' });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    hud.popup('📲 Score copié ! Colle-le dans WhatsApp', 'cyan');
  } catch (e) {
    hud.popup('📲 Partage impossible sur cet appareil', 'pink');
  }
}

// Jauge de pirate : rangs débloqués par les fûts de rhum récupérés (total persistant)
const PIRATE_RANKS = [
  { at: 0, name: 'Moussaillon' },
  { at: 5, name: 'Matelot' },
  { at: 12, name: 'Pirate' },
  { at: 22, name: 'Corsaire' },
  { at: 35, name: 'Flibustier' },
  { at: 50, name: 'Capitaine' },
  { at: 75, name: 'Légende des Caraïbes' }
];
let totalBarrels = (() => {
  try { return parseInt(localStorage.getItem('ccr_rum_total') || '0', 10) || 0; } catch (e) { return 0; }
})();
function pirateRankFor(total) {
  let idx = 0;
  for (let i = 0; i < PIRATE_RANKS.length; i++) if (total >= PIRATE_RANKS[i].at) idx = i;
  const cur = PIRATE_RANKS[idx];
  const next = PIRATE_RANKS[idx + 1];
  return { index: idx, name: cur.name, progress: next ? Math.min(1, (total - cur.at) / (next.at - cur.at)) : 1 };
}

function difficultyLevel() { return clamp(stats.distance / 2500, 0, 1); }
let cdTimer = 0;
let cdLast = 4;
function tickCountdown(h) {
  cdTimer -= h;
  const n = Math.ceil(cdTimer);
  if (n < cdLast && n >= 1) {
    cdLast = n;
    hud.banner(String(n), 'Prépare la barre…', 650, true);
  }
  if (cdTimer <= 0) {
    state = 'playing';
    hud.banner('CAP AU LARGE !', '', 900, true);
    audio.ring();
    vibrate(30);
  }
}
function vibrate(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* non supporté */ }
}

function cfg() { return BOATS[selectedBoatId] || BOATS.pearl; }
function forwardDir(yaw) { return new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)); }
function rightDir(dir) { return new THREE.Vector3(-dir.z, 0, dir.x); }

// ---------- Sélection du navire ----------
async function selectBoat(id) {
  const seq = ++selectionSeq;
  selectedBoatId = id;
  best.fav = id;
  saveBest();
  document.querySelectorAll('.boat-card').forEach((c) => c.classList.toggle('selected', c.dataset.boat === id));
  const old = player.model;
  if (old) { player.group.remove(old); player.model = null; }
  const model = await createBoat(id); // GLB si présent, sinon procédural
  if (seq !== selectionSeq) return;   // sélection plus récente entre-temps
  player.model = model;
  player.group.add(model);
}
document.querySelectorAll('.boat-card').forEach((card) => {
  card.addEventListener('click', () => { audio.ensure(); selectBoat(card.dataset.boat); });
});

// ---------- Ambiances & météo ----------
const BLOOM_BY_SKY = { golden: 0.38, day: 0.28, dawn: 0.3, night: 0.55, rain: 0.35, storm: 0.5 };
const EXPO_BY_SKY = { golden: 1.05, day: 1.02, dawn: 1.05, night: 0.95, rain: 0.98, storm: 0.98 };
const RAIN_BY_MODE = { dawn: 0, golden: 0, day: 0, night: 0, rain: 0.6, storm: 1 };
const MODE_AMP = { dawn: 0.95, golden: 1.05, day: 1, night: 1.15, rain: 1.2, storm: 1.55 };
// Cycle Dynamique 2 min : Matin -> Golden Hour -> Nuit Étoilée -> Grain (~20 s) -> aube...
const CYCLE_KEYS = [
  { t: 0, mode: 'dawn' }, { t: 30, mode: 'dawn' },
  { t: 42, mode: 'golden' }, { t: 62, mode: 'golden' },
  { t: 74, mode: 'night' }, { t: 88, mode: 'night' },
  { t: 95, mode: 'storm' }, { t: 103, mode: 'storm' },
  { t: 112, mode: 'dawn' }, { t: 120, mode: 'dawn' }
];
const CYCLE_OFFSET = parseFloat(new URLSearchParams(window.location.search).get('cycleT') || '0') || 0;
function cycleBlend(t) {
  const ct = ((t % 120) + 120) % 120;
  for (let i = 0; i < CYCLE_KEYS.length - 1; i++) {
    const a = CYCLE_KEYS[i], b = CYCLE_KEYS[i + 1];
    if (ct >= a.t && ct < b.t) return { a: a.mode, b: b.mode, k: b.t > a.t ? (ct - a.t) / (b.t - a.t) : 0 };
  }
  return { a: 'dawn', b: 'dawn', k: 0 };
}
function updateCycleAmbiance(t) {
  const { a, b, k } = cycleBlend(t + CYCLE_OFFSET);
  const rainA = RAIN_BY_MODE[a] ?? 0;
  const rainB = RAIN_BY_MODE[b] ?? 0;
  const rain = rainA + (rainB - rainA) * k;
  sky.setBlend(a, rainA, b, rainB, k);
  sea.setBlend(a, b, k);
  const base = effectiveSky('real', weatherData);
  const ampA = MODE_AMP[a] ?? 1;
  const ampB = MODE_AMP[b] ?? 1;
  skyParams = {
    sky: k < 0.5 ? a : b,
    rain,
    waveAmp: base.waveAmp * (ampA + (ampB - ampA) * k),
    lightning: a === 'storm' || b === 'storm'
  };
  waveAmpTarget = skyParams.waveAmp;
  bloomPass.strength = (BLOOM_BY_SKY[a] ?? 0.4) + ((BLOOM_BY_SKY[b] ?? 0.4) - (BLOOM_BY_SKY[a] ?? 0.4)) * k;
  renderer.toneMappingExposure = (EXPO_BY_SKY[a] ?? 1.05) + ((EXPO_BY_SKY[b] ?? 1.05) - (EXPO_BY_SKY[a] ?? 1.05)) * k;
}

function applyAmbiance() {
  if (ambianceMode === 'cycle') {
    updateCycleAmbiance(clock.elapsedTime);
  } else {
    skyParams = effectiveSky(ambianceMode, weatherData);
    sky.setMode(skyParams.sky, skyParams.rain);
    sea.setMode(skyParams.sky);
    waveAmpTarget = skyParams.waveAmp;
    bloomPass.strength = BLOOM_BY_SKY[skyParams.sky] ?? 0.4;
    renderer.toneMappingExposure = EXPO_BY_SKY[skyParams.sky] ?? 1.05;
  }
  const modeTxt = (ambianceMode === 'real' || ambianceMode === 'cycle') ? '' : ' · ambiance manuelle';
  const badge = weatherData
    ? weatherBadgeText(weatherData)
    : (weatherTried ? weatherBadgeText(null) : '🌦 Météo Trinidad : chargement…');
  hud.setWeather(badge + modeTxt);
}
function setAmbiance(mode) {
  ambianceMode = mode;
  document.querySelectorAll('.amb-btn').forEach((b) => b.classList.toggle('selected', b.dataset.amb === mode));
  applyAmbiance();
}
document.querySelectorAll('.amb-btn').forEach((btn) => {
  btn.addEventListener('click', () => setAmbiance(btn.dataset.amb));
});

function loadWeather(attempt = 1) {
  fetchWeather()
    .then((w) => { weatherData = w; weatherTried = true; applyAmbiance(); })
    .catch((err) => {
      if (attempt < 3) { setTimeout(() => loadWeather(attempt + 1), 1500); return; }
      console.warn('Météo Trinidad indisponible, repli ciel par défaut :', err);
      weatherTried = true; applyAmbiance(); // fallback silencieux : ciel par défaut
    });
}
loadWeather();

// ---------- Déroulement ----------
function resetRun() {
  hazards.reset();
  stats = freshStats();
  combo = 1; comboTimer = 0;
  turboGauge = 35; turboActive = false; boostBlendSmooth = 0; sailSnapTimer = 0; currentHeadWind = 0; prevInSiren = false; prevTrimInZone = false; finishTriggered = false;
  shake = 0; sinking = 0; lastRingAt = -99;
  player.yaw = 0; player.speed = 6;
  player.vy = 0; player.jumpY = 0; player.airborne = false; player.trickRot = 0;
  player.hop = false; player.hopPitch = 0; player.swell.climb = 0; player.swell.rest = 0;
  player.kickX = player.kickZ = player.roll = player.krakenHurt = 0; hitStop = 0;
  player.group.position.set(0, 0, 0);
  player.group.rotation.set(0, 0, 0);
  world.reset(0);
  const back = new THREE.Vector3(0, 7.5, 15);
  camera.position.copy(back);
}
function startGame() {
  audio.ensure();
  audio.playMusic();
  resetRun();
  if (new URLSearchParams(window.location.search).has('finish')) {
    player.group.position.z = -2960; // raccourci de test pour l'arrivée Pigeon Point
  }
  if (new URLSearchParams(window.location.search).has('invader')) {
    world.invader.collected = false;
    world.invader.mesh.visible = true;
    world.invader.mesh.position.set(0, 0, -42); // raccourci de test pour l'Easter egg Invader
  }
  state = 'countdown';
  cdTimer = 3.0;
  cdLast = 4;
  world.krakenArmed = true;
  world.faunaArmed = true;
  world._krakenTimer = new URLSearchParams(window.location.search).has('kraken') ? 1.2 : 38 + Math.random() * 14;
  if (new URLSearchParams(window.location.search).has('fauna')) world._dolphinTimer = 0.01; // raccourci de test faune
  $('welcomeScreen').classList.add('hidden');
  $('gameOverScreen').classList.add('hidden');
  $('pauseScreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  document.body.classList.add('playing');
  controls.clearQueues();
  hud.banner('3', 'Prépare la barre… cap au large dans 3 secondes !', 650, true);
}
function backToMenu() {
  state = 'menu';
  world.krakenArmed = false;
  world.faunaArmed = false;
  world.hideKraken();
  resetRun();
  $('gameOverScreen').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('welcomeScreen').classList.remove('hidden');
  document.body.classList.remove('playing');
}
// Franchissement de la ligne Pigeon Point (3 000 m) : fanfare, feux d'artifice, modale Tonio
// Easter egg Hallucination Invader : flash psychédélique puis mini-jeu, reprise exacte ensuite
let invaderFlashT = 0;
function startInvaderHallucination() {
  state = 'invaders';
  document.body.classList.remove('playing'); // libère le scroll tactile du panneau mini-jeu
  invaderFlashT = 1.2;
  $('invadersTitle').textContent = TRIPS[trip].title;
  $('invadersTitle').classList.toggle('aqua', trip === 'cale');
  $('invadersHint').textContent = TRIPS[trip].hint;
  $('invaderFlashText').innerHTML = TRIPS[trip].flash;
  for (const el of [audio.music, audio.musicB, audio.ocean]) if (el) { clearInterval(el._fadeTimer); el.pause(); } // place à la musique 8-bits
  $('invaderFlash').classList.remove('hidden');
  audio.mutiny();
  vibrate([60, 30, 60]);
}
function endInvaderHallucination(won) {
  minigame.stop();
  $('invadersScreen').classList.add('hidden');
  $('invaderFlash').classList.add('hidden');
  controls.keys.clear();
  controls.clearQueues();
  if (audio.musicEnabled) audio.playMusic();
  // L'autre hallucination attend plus loin sur le parcours
  trip = trip === 'invaders' ? 'cale' : 'invaders';
  try { localStorage.setItem('ccr_trip', trip); } catch (e) { /* ignore */ }
  world.setTrip(trip);
  world.invader.collected = false;
  world.invader.mesh.visible = true;
  world.respawnAhead(world.invader.mesh, player.group.position.z, 750, 1000);
  if (won) {
    stats.score += 1500;
    hazards.restoreMorale();
    hud.popup('🏆 Hallucination vaincue ! +1500 pts', 'cyan');
    hud.banner('🏆 HALLUCINATION TERMINÉE', 'Moral restauré à 100 % — on reprend la course !', 2000, true);
    vibrate(70);
  }
  document.body.classList.add('playing');
  state = 'playing';
}
$('btnInvadersQuit').addEventListener('click', () => minigame.quit());

function onFinish() {
  state = 'finished';
  stats.score += 1000;
  world.celebrateFinish();
  audio.steelpanFanfare();
  vibrate([60, 40, 60, 40, 120]);
  if (stats.score > best.score) best.score = stats.score;
  if (stats.distance > best.distance) best.distance = Math.round(stats.distance);
  saveBest();
  updateBestDisplay();
  const ts = Math.max(0, Math.floor(stats.time));
  const timeStr = `${Math.floor(ts / 60)}:${String(ts % 60).padStart(2, '0')}`;
  $('victoryStats').innerHTML =
    `<span>⏱️ Temps : ${timeStr}</span>` +
    `<span>🏆 Score : ${stats.score.toLocaleString('fr-FR')}</span>` +
    `<span>📏 Distance : ${Math.round(stats.distance)} m</span>` +
    `<span>🚩 Portes : ${stats.gates}</span>` +
    `<span>🍹 Anneaux : ${stats.rings}</span>` +
    `<span>🛢️ Fûts de rhum : ${stats.barrels}</span>`;
  const hall = recordHallOfFame();
  hud.renderHallOfFame('victoryHall', hall.list, hall.highlight);
  $('victoryScreen').classList.remove('hidden');
}

function gameOver(cause) {
  if (state !== 'playing') return;
  state = 'gameover';
  sinking = 0;
  document.body.classList.remove('playing');
  world.faunaArmed = false;
  audio.kraken();
  if (cause === 'kraken') world.showKrakenGameOver(player.group.position.x, player.group.position.z, player.yaw);
  if (stats.score > best.score) best.score = stats.score;
  if (stats.distance > best.distance) best.distance = Math.round(stats.distance);
  saveBest();
  updateBestDisplay();
  hud.showGameOver({
    ...stats,
    boatName: cfg().name,
    weatherText: weatherData ? weatherBadgeText(weatherData) : ''
  }, cause, recordHallOfFame());
}
function onMutiny() {
  const [title, sub] = MUTINY_BANNERS[Math.floor(Math.random() * MUTINY_BANNERS.length)];
  hud.banner('🏴‍☠️ ' + title, sub, 3400);
  audio.mutiny();
  stats.mutinies++;
}
function bumpCombo() {
  const points = (100 * combo);
  combo = Math.min(5, combo + 1);
  comboTimer = 5;
  stats.maxCombo = Math.max(stats.maxCombo, combo);
  return points;
}

$('btnPlay').addEventListener('click', startGame);
$('btnReplay').addEventListener('click', startGame);
$('btnMenu').addEventListener('click', backToMenu);
$('btnMute').addEventListener('click', () => {
  audio.ensure();
  audio.setMuted(!audio.muted);
  $('btnMute').textContent = audio.muted ? '🔇' : '🔊';
});
$('btnMusic').addEventListener('click', () => {
  audio.ensure();
  const enabled = !audio.musicEnabled;
  audio.setMusicEnabled(enabled);
  $('btnMusic').textContent = enabled ? '🎵' : '🔇';
});
$('btnNext').addEventListener('click', () => {
  audio.ensure();
  audio.nextTrack();
});

// Curseurs de volume (Pause) : musique au premier plan, mer/effets en support — persistés en localStorage
const volMusicEl = $('volMusic');
const volSfxEl = $('volSfx');
if (volMusicEl) {
  volMusicEl.addEventListener('input', () => {
    audio.setMusicVolume(volMusicEl.value / 100);
    const lbl = $('volMusicVal');
    if (lbl) lbl.textContent = volMusicEl.value + '%';
  });
}
if (volSfxEl) {
  volSfxEl.addEventListener('input', () => {
    audio.setSfxVolume(volSfxEl.value / 100);
    const lbl = $('volSfxVal');
    if (lbl) lbl.textContent = volSfxEl.value + '%';
  });
}
hud.syncVolumes(audio.musicLevel, audio.sfxLevel);

// Vues caméra commutables : touche C ou bouton 🎥 du HUD
function cycleCamera() {
  cameraMode = (cameraMode + 1) % 3;
  hud.popup(`🎥 ${CAMERA_NAMES[cameraMode]}`, 'cyan');
}
$('btnCam').addEventListener('click', cycleCamera);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyC' && !e.repeat && state === 'playing') cycleCamera();
});

// Pause / réglages (⏸️, ⚙️, touche P/Échap) : fige la simulation, garde la mer animée en fond
function setPaused(on) {
  if (on && (state === 'playing' || state === 'countdown')) {
    pausedFrom = state;
    state = 'paused';
    $('pauseScreen').classList.remove('hidden');
    if (audio.music) audio.music.pause();
    if (audio.musicB) audio.musicB.pause();
    if (audio.ocean) audio.ocean.pause();
  } else if (!on) {
    $('pauseScreen').classList.add('hidden');
    if (state === 'paused') {
      state = pausedFrom;
      if (audio.musicEnabled) audio.playMusic();
    }
  }
}
function togglePause() {
  if (state === 'paused') setPaused(false);
  else setPaused(true);
}
$('btnPause').addEventListener('click', togglePause);
$('btnSettings').addEventListener('click', () => {
  if (state === 'playing' || state === 'countdown') setPaused(true);
  else $('pauseScreen').classList.remove('hidden');
});
$('btnResume').addEventListener('click', () => setPaused(false));
$('btnInfinite').addEventListener('click', () => {
  $('victoryScreen').classList.add('hidden');
  state = 'playing';
  hud.banner('♾️ MODE INFINI', 'Cap vers le large, Capitaine !', 2200, true);
});
$('btnVictoryMenu').addEventListener('click', () => {
  $('victoryScreen').classList.add('hidden');
  backToMenu();
});
$('btnShare').addEventListener('click', shareScore);
$('btnShareVictory').addEventListener('click', shareScore);
$('btnRestart').addEventListener('click', () => {
  $('pauseScreen').classList.add('hidden');
  startGame();
});
$('btnPauseMenu').addEventListener('click', () => {
  $('pauseScreen').classList.add('hidden');
  if (state === 'paused') state = pausedFrom;
  backToMenu();
});
document.querySelectorAll('.quality-btn').forEach((b) => {
  b.addEventListener('click', () => applyQuality(b.dataset.quality, true));
});
window.addEventListener('keydown', (e) => {
  if ((e.code === 'KeyP' || e.code === 'Escape') && (state === 'playing' || state === 'countdown' || state === 'paused')) togglePause();
});
window.addEventListener('pointerdown', () => audio.ensure(), { once: false });
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

initPWA();
selectBoat('pearl');

// Paramètres de test / lien direct : ?boat=tonnerre&amb=storm&autostart=1
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('boat') && BOATS[urlParams.get('boat')]) selectBoat(urlParams.get('boat'));
if (urlParams.get('amb') && ['real', 'golden', 'storm'].includes(urlParams.get('amb'))) setAmbiance(urlParams.get('amb'));
if (urlParams.get('autostart') === '1') setTimeout(startGame, 900);

// ---------- Helpers d'orientation ----------
function orientBoat(t, extraPitch = 0, lean = 0) {
  const p = player.group.position;
  const dir = forwardDir(player.yaw);
  const right = rightDir(dir);
  const hF = sea.sample(p.x + dir.x * 3.2, p.z + dir.z * 3.2, t, waveAmp);
  const hB = sea.sample(p.x - dir.x * 3.2, p.z - dir.z * 3.2, t, waveAmp);
  const hR = sea.sample(p.x + right.x * 2.2, p.z + right.z * 2.2, t, waveAmp);
  const hL = sea.sample(p.x - right.x * 2.2, p.z - right.z * 2.2, t, waveAmp);
  player.group.rotation.y = -player.yaw;
  player.group.rotation.x = Math.atan2(hF - hB, 6.4) + extraPitch;
  player.group.rotation.z = Math.atan2(hR - hL, 4.4) + lean;
}

function updateWake(t, boost = 0) {
  const p = player.group.position;
  const dir = forwardDir(player.yaw);
  wake.position.set(p.x, sea.sample(p.x, p.z, t, waveAmp) + 0.18, p.z);
  wake.rotation.y = -player.yaw;
  const sf = clamp(player.speed / cfg().maxSpeed, 0, 1.4);
  wake.scale.set(0.85 + sf * 0.35 + boost * 0.3, 1, 0.9 + sf * 0.4 + boost * 0.4);
  const wu = wake.material.uniforms;
  wu.uTime.value = t;
  wu.uIntensity.value = 0; // le sillage est désormais dessiné dans l'eau (sea.js) et suit la houle
  // Halo lumineux sous la coque en Boost (effet déjaugeage / hydrofoil)
  const hx = p.x - dir.x * 1.2;
  const hz = p.z - dir.z * 1.2;
  halo.position.set(hx, sea.sample(hx, hz, t, waveAmp) + 0.12, hz);
  halo.rotation.y = -player.yaw;
  const hs = 1 + boost * 0.25 + Math.sin(t * 7) * 0.03 * boost;
  halo.scale.set(hs, 1, hs * 1.35);
  haloMat.opacity = boost * (0.5 + Math.sin(t * 6) * 0.08);
}

// ---------- Menu (bateau en vitrine sur la mer animée) ----------
function updateMenu(dt, t) {
  const p = player.group.position;
  p.set(0, 0, 0);
  player.yaw = Math.sin(t * 0.22) * 0.35;
  p.y = sea.sample(0, 0, t, waveAmp);
  orientBoat(t);
  updateWake(t);
  const a = t * 0.16;
  camera.position.set(Math.sin(a) * 15, 5.5 + Math.sin(t * 0.4) * 0.8, Math.cos(a) * 15);
  camera.lookAt(0, 2.2, 0);
  if (Math.abs(camera.fov - 58) > 0.1) { camera.fov = lerp(camera.fov, 58, dt * 5); camera.updateProjectionMatrix(); }
}

// ---------- Épave qui coule après le Kraken ----------
function updateWreck(dt, t) {
  sinking += dt;
  const p = player.group.position;
  p.y = sea.sample(p.x, p.z, t, waveAmp) - Math.min(3.2, sinking * 0.9);
  player.group.rotation.z = lerp(player.group.rotation.z, 1.15, dt * 0.8);
  player.group.rotation.x = lerp(player.group.rotation.x, 0.5, dt * 0.6);
  wake.material.uniforms.uIntensity.value = 0;
  haloMat.opacity = 0;
  const a = t * 0.25;
  camera.position.set(p.x + Math.sin(a) * 17, 7, p.z + Math.cos(a) * 17);
  camera.lookAt(p.x, 1, p.z);
}

// ---------- Partie en cours ----------
function updatePlaying(dt, t) {
  const now = t;
  const boat = cfg();
  const p = player.group.position;
  const input = controls.read();
  const mutiny = hazards.nowMutiny(now);
  const inverted = hazards.nowInverted(now);

  let steer = input.steer;
  let throttle = input.throttle;
  if (mutiny) { steer = Math.sin(now * 1.6) * 0.85; throttle = 0.75; }
  else if (inverted) steer = -steer;

  // Compte à rebours : barre verrouillée, le bateau avance doucement vers la ligne
  const isCountdown = state === 'countdown';
  if (isCountdown) { steer = 0; throttle = 0.5; }

  // Événements Kraken produits par world.update au sous-pas précédent
  if (world.krakenEvent) {
    const kev = world.krakenEvent;
    world.krakenEvent = null;
    if (kev === 'alert') {
      hud.banner('🐙 ALERTE KRAKEN !', 'Repousse-le au Turbo ou à la Corne de brume !', 2600);
      audio.mutiny();
      vibrate([80, 40, 80]);
    } else if (kev === 'repelled') {
      const pts = bumpCombo() * 3;
      stats.score += pts;
      hud.popup(`🐙 Kraken repoussé ! +${pts}`, 'cyan');
      vibrate(35);
    } else if (kev === 'hit') {
      const res = hazards.krakenStrike(now);
      stats.bumps++;
      player.speed *= 0.5;
      shake = 0.9;
      hud.popup('🐙 Le Kraken t\'a frappé !', 'pink');
      vibrate(90);
      audio.bump();
      if (res === 'kraken') { gameOver('kraken'); return; }
      if (res === 'mutiny') onMutiny();
    }
  }

  // Turbo Rhum — passif « Maître Régatier » du Tonnerre Brûlé : il dure 30 % plus longtemps.
  turboActive = input.turbo && turboGauge > 1 && !mutiny;
  boostBlendSmooth += ((turboActive ? 1 : 0) - boostBlendSmooth) * Math.min(1, dt * 4);

  // Physique de voile arcade : allure selon l'angle au vent, écoute, gîte, faseyement
  const relWind = Math.abs(angleDiff(player.yaw, currentWindYaw)); // 0 = vent arrière, PI = face au vent
  const signedRelWind = angleDiff(player.yaw, currentWindYaw);
  let sailFactor;
  if (relWind < 0.4) sailFactor = 0.28 + relWind * 0.8; // zone morte face au vent
  else sailFactor = 0.5 + 0.65 * Math.pow(Math.sin(relWind / 2), 0.7); // travers/grand largue rapide
  const trimOpt = 0.2 + 0.8 * Math.pow(relWind / Math.PI, 1.2);
  currentTrimOpt = trimOpt;
  let trimFactor = clamp(1.08 - Math.abs((input.trim ?? 0.65) - trimOpt) * 0.75, 0.55, 1.08);
  const trimInZone = Math.abs((input.trim ?? 0.65) - trimOpt) < 0.09;
  if (trimInZone) trimFactor *= 1.15; // voile parfaitement réglée dans la zone verte : +15 %
  if (trimInZone && !prevTrimInZone && !isCountdown) hud.popup('⛵ Voile parfaite ! +15 %', 'cyan');
  prevTrimInZone = trimInZone;
  currentLuff = relWind < 0.4 ? (1 - relWind / 0.4) * clamp(player.speed / boat.maxSpeed, 0, 1) : 0;
  currentHeadWind = clamp((relWind - 2.2) / 0.9, 0, 1);
  const heelTarget = Math.sin(signedRelWind) * 0.31 * clamp(currentWindNorm, 0.2, 1.4) * clamp(player.speed / boat.maxSpeed, 0.3, 1);
  currentHeel += (heelTarget - currentHeel) * Math.min(1, dt * 3);
  sailSnapTimer -= dt;
  if (currentLuff > 0.35 && sailSnapTimer <= 0) {
    audio.sailSnap();
    sailSnapTimer = 0.45;
  }

  const turboDrain = 32 / (boat.turboDurationBonus || 1);
  if (turboActive) turboGauge = Math.max(0, turboGauge - dt * turboDrain);
  else turboGauge = Math.min(100, turboGauge + dt * 0.6);

  // Corne de brume
  if (controls.consumeHorn()) {
    audio.horn();
    hazards.useHorn(now);
    shake = Math.max(shake, 0.7); // souffle de la corne : tremblement caméra ~0,4 s
    hud.popup('📣 Corne de brume !', 'cyan');
  }

  // Chant des Sirènes : attraction magnétique vers le récif central
  currentInSiren = false;
  currentWarning = '';
  let sirenAttracted = false;
  let sirenObj = null;
  for (const s of world.sirens) {
    const d = Math.hypot(s.mesh.position.x - p.x, s.mesh.position.z - p.z);
    if (d < s.radius) { sirenObj = s; break; }
  }
  if (sirenObj) {
    currentInSiren = true;
    const shielded = turboActive || hazards.sirenShielded(now);
    if (!shielded) {
      sirenAttracted = true;
      stats.sirenTime += dt;
      const desiredYaw = Math.atan2(sirenObj.mesh.position.x - p.x, -(sirenObj.mesh.position.z - p.z));
      const diff = angleDiff(desiredYaw, player.yaw);
      player.yaw += clamp(diff, -1.2, 1.2) * dt * 2.3;
      currentWarning = '🧜‍♀️ Le Chant des Sirènes t\'attire ! Turbo ou Corne (H) !';
    } else {
      currentWarning = '📣 Tu brises le Chant des Sirènes !';
    }
  }
  if (currentInSiren && !prevInSiren) audio.sirenMelody();
  prevInSiren = currentInSiren;
  if (mutiny) currentWarning = '🏴‍☠️ MUTINERIE : l\'équipage tient la barre !';
  else if (inverted) currentWarning = '🧭 BOUSSOLE FOLLE : gauche/droite inversés !';
  else if (currentLuff > 0.3 && throttle > 0) currentWarning = '⛵ Faseyement ! Abats pour retrouver le vent !';

  // Direction (sauf si les sirènes ont pris la main sur le cap)
  if (!sirenAttracted) {
    const speedFactor = clamp(player.speed / boat.maxSpeed, 0.25, 1.15);
    player.yaw += steer * boat.turn * speedFactor * dt;
  }

  // Vitesse cible : voile bordée × allure au vent × réglage d'écoute
  let target;
  if (throttle > 0) target = boat.maxSpeed * throttle;
  else if (throttle < 0) target = boat.maxSpeed * 0.28;
  else target = boat.maxSpeed * 0.55;
  target *= sailFactor * trimFactor;
  if (turboActive) target *= 1.55;
  target = Math.min(target, boat.maxSpeed * 1.6);
  const maxAccel = boat.accel * (turboActive ? 1.7 : 1) * dt;
  player.speed += clamp(target - player.speed, -maxAccel * 2.2, maxAccel);
  player.speed = Math.max(0, player.speed);

  const dir = forwardDir(player.yaw);
  const prevZ = p.z;
  p.x += dir.x * player.speed * dt;
  p.z += dir.z * player.speed * dt;

  // Limites douces du parcours (chenal entre le Venezuela et Trinité-et-Tobago)
  if (Math.abs(p.x) > 125) {
    p.x = clamp(p.x, -125, 125);
    const desired = Math.atan2(-p.x, 100);
    player.yaw += angleDiff(desired, player.yaw) * dt * 1.6;
    if (!currentWarning) currentWarning = '↩ Hors parcours, reviens dans le chenal !';
  }

  // Easter egg : toucher l'Invader voxel déclenche l'hallucination (pause auto de la course)
  if (world.invader && !world.invader.collected) {
    const idist = Math.hypot(world.invader.mesh.position.x - p.x, world.invader.mesh.position.z - p.z);
    if (idist < 5) {
      world.invader.collected = true;
      world.invader.mesh.visible = false;
      startInvaderHallucination();
      return;
    }
  }

  // Portes de régate franchies : -5 s bonus, score, combo et un peu de Turbo Rhum
  for (const gate of world.gates) {
    if (gate.passed) continue;
    if (prevZ > gate.mesh.position.z && p.z <= gate.mesh.position.z && Math.abs(p.x - gate.mesh.position.x) < 9) {
      gate.passed = true;
      stats.time = Math.max(0, stats.time - 5);
      const pts = bumpCombo() * 2;
      stats.score += pts;
      stats.gates++;
      turboGauge = clamp(turboGauge + 10, 0, 100);
      hud.popup(`🚩 Porte ! -5 s · +${pts}`, 'cyan');
      vibrate(25);
      audio.ring();
    }
  }

  // Ligne d'arrivée Pigeon Point : 3 000 m de traversée
  if (!finishTriggered && p.z <= -3000) {
    finishTriggered = true;
    onFinish();
    return;
  }

  // Saut / figure sur la vague
  const jumpPressed = controls.consumeJump();
  // Décollage naturel sur la houle : dépend de la vitesse, de la vague et du bateau
  if (!player.airborne && !isCountdown && !jumpPressed) {
    const lift = swellHop(player.swell, boat, p.x, p.z, dir.x, dir.z, player.speed, t, waveAmp, dt);
    if (lift > 0) {
      player.hop = player.airborne = true;
      player.vy = lift;
      player.hopY = sea.sample(p.x, p.z, t, waveAmp);
      player.hopPitch = player.group.rotation.x;
      player.airtime = player.trickRot = player.trickRate = 0;
      for (const o of [-1, 1]) splash.sheet(p.x, player.hopY, p.z, -dir.z * o, dir.x * o, dir.x, dir.z, player.speed, 0.9, IS_MOBILE ? 8 : 18);
    }
  }
  // Appuyer sur Saut en plein vol : coup de rein et figure complète
  if (jumpPressed && player.hop && player.trickRate === 0) {
    player.vy = Math.max(player.vy, 0) + boat.jump * 0.55;
    player.trickRate = (Math.PI * 2) / Math.max(0.7, (1.9 * player.vy) / HOP_GRAVITY);
    audio.splash();
  }
  if (jumpPressed && !player.airborne && player.speed > 3) {
    player.hop = false;
    player.airborne = true;
    player.vy = boat.jump;
    player.airtime = 0;
    player.trickRot = 0;
    player.trickRate = (Math.PI * 2) / Math.max(0.5, (2 * boat.jump) / 20);
    audio.splash();
  }
  if (player.airborne) {
    player.airtime += dt;
    if (player.hop) {
      // Trajectoire dans l'espace : c'est la vague qui se dérobe sous la coque
      player.vy -= HOP_GRAVITY * dt;
      player.hopY += player.vy * dt;
      player.jumpY = player.hopY - sea.sample(p.x, p.z, t, waveAmp);
    } else {
      player.vy -= 20 * dt;
      player.jumpY += player.vy * dt;
    }
    player.trickRot += player.trickRate * dt;
    if (player.jumpY <= 0) {
      player.jumpY = 0;
      player.airborne = false;
      const hopped = player.hop;
      player.hop = false;
      if (hopped && player.trickRate === 0) {
        // Réception : plus le bateau est lourd et tombe vite, plus la gerbe est grosse
        const hit = clamp(-player.vy / 7, 0.25, 1.3), mass = 1.5 - boat.hop * 0.55;
        const wy = sea.sample(p.x, p.z, t, waveAmp);
        if (player.airtime > 0.3) {
          audio.splash();
          splash.burst(p.x + dir.x * 1.5, wy, p.z + dir.z * 1.5, 1.7 * mass, 6.5 * hit * mass, dir.x * player.speed * 0.6, dir.z * player.speed * 0.6, Math.round((IS_MOBILE ? 34 : 80) * hit));
          for (const o of [-1, 1]) splash.sheet(p.x + dir.x * 2.5, wy + 0.1, p.z + dir.z * 2.5, -dir.z * o, dir.x * o, dir.x, dir.z, player.speed, 1.5 * hit * mass, IS_MOBILE ? 12 : 26);
          sea.foam.ripple(p.x, p.z, 3.4 * mass, 0.6 + 0.5 * hit);
          shake = Math.max(shake, 0.22 * hit * mass);
          vibrate(Math.round(18 * hit * mass));
        }
        if (player.airtime > 1) hud.popup(`🌊 ${player.airtime.toFixed(1).replace('.', ',')} s de vol !`, 'cyan');
      } else if (player.airtime > 0.4 && player.trickRot > Math.PI * 1.3) {
        const pts = 150 * combo;
        combo = Math.min(5, combo + 1); comboTimer = 5;
        stats.maxCombo = Math.max(stats.maxCombo, combo);
        stats.tricks++;
        stats.score += pts;
        hud.popup(`🌊 FIGURE ! +${pts}`, 'cyan');
        audio.trick();
        vibrate(25);
        splash.spawn(p.x, sea.sample(p.x, p.z, t, waveAmp) + 0.4, p.z, dir.x, dir.z, 26, 1.7);
        sea.foam.ripple(p.x, p.z, 4.5, 1.1);
      } else {
        audio.splash();
        splash.spawn(p.x, sea.sample(p.x, p.z, t, waveAmp) + 0.4, p.z, dir.x, dir.z, 18, 1.4);
        sea.foam.ripple(p.x, p.z, 3.6, 1);
        if (player.airtime > 0.25) hud.popup('🌊 Splash !');
      }
    }
  }

  p.y = sea.sample(p.x, p.z, t, waveAmp) + player.jumpY;
  // Boost : cabrage léger de la proue (déjaugeage), ajouté à la figure en vol
  const extraPitch = (player.airborne ? -player.trickRot : 0) + boostBlendSmooth * 0.055;
  orientBoat(t, extraPitch, player.airborne ? 0 : currentHeel - steer * 0.08);

  // En vol sur la houle : l'étrave garde son élan, puis pique vers l'eau ; retour souple à la réception
  const waterPitch = player.group.rotation.x + (player.airborne ? player.trickRot : 0);
  if (player.hop) {
    player.hopPitch = lerp(player.hopPitch, clamp(player.vy * 0.055, -0.38, 0.34), 1 - Math.exp(-dt * 5));
    player.group.rotation.x = player.hopPitch - player.trickRot;
    player.group.rotation.z = currentHeel * 0.8 - steer * 0.12;
  } else if (!player.airborne) {
    const gap = player.hopPitch - waterPitch;
    player.hopPitch = Math.abs(gap) > 0.02 && player.swell.rest > 0.3 ? waterPitch + gap * Math.exp(-dt * 9) : waterPitch;
    player.group.rotation.x = player.hopPitch;
  }

  if (Math.abs(player.roll) > 0.005) { // la coque roule sous le choc, puis se redresse
    player.group.rotation.z += player.roll * Math.cos(t * 9);
    player.roll *= Math.exp(-dt * 2.4);
  }

  // Le Pen Duick : l'équipage déprime sans anneaux de rhum
  if (boat.moraleDryPenalty && !mutiny && now - lastRingAt > boat.moraleDryDelay) {
    if (hazards.applyMorale(-boat.moraleDryPenalty * dt, now)) {
      onMutiny();
      if (!currentWarning) currentWarning = '🍹 L\'équipage du Pen Duick réclame son rhum !';
    }
  }

  // --- Anneaux de rhum ---
  for (const ring of world.rings) {
    if (ring.cooldown > 0) continue;
    const d = Math.hypot(ring.mesh.position.x - p.x, ring.mesh.position.z - p.z);
    if (d < 5.0) {
      const pts = bumpCombo();
      stats.score += pts;
      stats.rings++;
      turboGauge = clamp(turboGauge + 28, 0, 100);
      // Fût de rhum récupéré : compteur de run + total persistant pour la jauge de pirate
      stats.barrels++;
      totalBarrels++;
      try { localStorage.setItem('ccr_rum_total', String(totalBarrels)); } catch (e) { /* ignore */ }
      const rankNow = pirateRankFor(totalBarrels);
      if (rankNow.index > pirateRankFor(totalBarrels - 1).index) {
        const bonus = 250 * rankNow.index;
        stats.score += bonus;
        hazards.bottleBonus();
        hud.banner(`🏴‍☠️ NOUVEAU RANG : ${rankNow.name.toUpperCase()} !`, `Bonus +${bonus} pts — Moral +10 %`, 2800, true);
        vibrate([50, 30, 50]);
      }
      hazards.ringBonus();
      lastRingAt = now;
      ring.cooldown = 2;
      world.respawnAhead(ring.mesh, p.z, 520, 820);
      ring.mesh.position.y = 3;
      hud.popup(`🍹 +${pts}`);
      audio.ring();
      vibrate(18);
    }
  }

  // --- Bouteilles à la mer : mini-boost Turbo + moral + message pirate ---
  for (const bottle of world.bottles) {
    if (bottle.cooldown > 0) continue;
    const d = Math.hypot(bottle.mesh.position.x - p.x, bottle.mesh.position.z - p.z);
    if (d < 3.4) {
      bottle.cooldown = 1.5;
      world.respawnAhead(bottle.mesh, p.z, 420, 760);
      bottle.mesh.position.y = 1;
      turboGauge = clamp(turboGauge + 18, 0, 100);
      hazards.bottleBonus();
      stats.bottles++;
      stats.score += 50;
      hud.popup('🍾 +18 Turbo Rhum');
      hud.banner(
        BOTTLE_MESSAGES[Math.floor(Math.random() * BOTTLE_MESSAGES.length)],
        'Moral de l’équipage +10 % — le Tonio valide.', 2800, true);
      audio.ring();
      vibrate(20);
    }
  }

  // --- Kraken : corps solide ---
  if (Math.abs(player.kickX) + Math.abs(player.kickZ) > 0.05) {
    p.x += player.kickX * dt; p.z += player.kickZ * dt;
    const f = Math.exp(-dt * 2.6);
    player.kickX *= f; player.kickZ *= f;
  }
  player.krakenHurt -= dt;
  const body = world.krakenBody(t, waveAmp);
  if (body && player.jumpY < 7) {
    const kx = p.x - body.x, kz = p.z - body.z, kd = Math.hypot(kx, kz) || 0.01, reach = body.radius + 2.7;
    if (kd < reach) {
      const nx = kx / kd, nz = kz / kd;
      p.x = body.x + nx * reach; p.z = body.z + nz * reach; // on ne traverse jamais
      const into = -(dir.x * nx + dir.z * nz) * player.speed - (player.kickX * nx + player.kickZ * nz);
      if (into > 1.5) {
        const mass = 1.5 - boat.hop * 0.55, force = clamp(into / 13, 0.3, 1.4);
        // rebond : le bateau léger repart loin, le lourd encaisse et repousse davantage le monstre
        const back = (4 + into * 0.75) / mass;
        player.kickX = nx * back; player.kickZ = nz * back;
        player.speed *= 0.15;
        const side = Math.sign(dir.x * nz - dir.z * nx) || 1;
        player.yaw += -side * 0.5 * force; // l'étrave ripe du côté où on glisse
        player.roll = side * 0.6 * force;
        world.joltKraken(-nx, -nz, force * mass);
        hitStop = 0.05 + 0.06 * force;
        shake = Math.max(shake, 0.7 + 0.8 * force);
        audio.krakenBump();
        vibrate([Math.round(70 * force), 30, 50]);
        const ix = p.x - nx * 2.6, iz = p.z - nz * 2.6, iy = sea.sample(ix, iz, t, waveAmp);
        splash.burst(ix, iy, iz, 2.2, 7 + 6 * force, nx * 6, nz * 6, Math.round((IS_MOBILE ? 45 : 110) * force));
        sea.foam.ripple(ix, iz, 5.5, 1.1);
        hud.popup('💥 CHOC avec le Kraken !', 'pink');
        if (player.krakenHurt <= 0) {
          player.krakenHurt = 4;
          stats.bumps++;
          const res = hazards.damage(Math.round(boat.hullLoss * 0.35 * force), 8, now);
          if (res === 'kraken') { gameOver('kraken'); return; }
          if (res === 'mutiny') onMutiny();
        }
      }
    }
  }

  // --- Collisions rochers & îles + frôlages ---
  let nearRock = false;
  const checkObstacle = (obs, isRock) => {
    const dx = p.x - obs.mesh.position.x;
    const dz = p.z - obs.mesh.position.z;
    const gap = Math.hypot(dx, dz) - obs.radius;
    if (isRock && gap < 16 && player.jumpY < 3) nearRock = true;
    if (player.jumpY > 3) return; // on survole en pleine figure !
    if (gap < 2.6 && obs.hitCooldown <= 0) {
      obs.hitCooldown = 1.6;
      // Passif « Maître Régatier » : dans les tempêtes, le moral du Tonnerre Brûlé
      // ne baisse que deux fois moins vite que celui des autres équipages.
      let moraleLoss = 18;
      if ((skyParams.sky === 'storm' || skyParams.sky === 'rain') && boat.stormMoraleFactor) {
        moraleLoss *= boat.stormMoraleFactor;
      }
      const result = hazards.damage(boat.hullLoss, moraleLoss, now);
      stats.bumps++;
      player.speed *= 0.35;
      shake = 0.8;
      const pushLen = Math.hypot(dx, dz) || 1;
      p.x += (dx / pushLen) * (2.6 - gap + 1.2);
      p.z += (dz / pushLen) * (2.6 - gap + 1.2);
      player.yaw += randSign() * 0.45;
      audio.bump();
      vibrate(60);
      hud.popup('💥 Aïe ! La coque trinque…');
      if (result === 'kraken') { gameOver('kraken'); return; }
      if (result === 'mutiny') onMutiny();
    } else if (isRock && gap >= 2.6 && gap < 7 && obs.nearCooldown <= 0 && player.speed > 9) {
      obs.nearCooldown = 3;
      const pts = 50 * combo;
      stats.score += pts;
      hud.popup(`😱 Frôlé ! +${pts}`, 'pink');
    }
  };
  for (const rock of world.rocks) checkObstacle(rock, true);
  if (state !== 'playing') return; // Kraken sorti pendant les collisions
  for (const isl of world.islands) checkObstacle(isl, false);
  if (state !== 'playing') return;

  // Boussole Folle
  if (hazards.updateMadness(dt, nearRock, now)) {
    hud.banner('🧭 BOUSSOLE FOLLE !', 'Les rochers magnétiques inversent gauche et droite… 5 s !', 2800);
    hud.popup('🧭 Gauche/droite inversés !', 'pink');
  }

  // Distance & combo
  stats.distance += player.speed * dt;
  if (state === 'playing') stats.time += dt;
  if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) combo = 1; }

  updateWake(t, boostBlendSmooth);

  // Éclaboussures d'étrave quand le bateau fend les vagues à pleine vitesse
  // (gérées par updateHullWater, une fois par image)

  // Caméra : 3 vues commutables (C / 🎥), transitions lissées par lerp (+ FOV turbo, shake)
  const right = rightDir(dir);
  let desired;
  let lookX, lookY, lookZ;
  let targetFov;
  if (cameraMode === 1) {
    // Poste de barre : derrière/au-dessus de la poupe, décalé à tribord pour voir devant les voiles
    desired = new THREE.Vector3(
      p.x - dir.x * 7.5 + right.x * 2.0,
      p.y + 6.4 + player.jumpY * 0.5,
      p.z - dir.z * 7.5 + right.z * 2.0
    );
    lookX = p.x + dir.x * 20;
    lookY = p.y + player.jumpY * 0.6 + 1.0;
    lookZ = p.z + dir.z * 20;
    targetFov = 68 + (turboActive ? 6 : 0);
  } else if (cameraMode === 2) {
    // Drone / régate : plongée oblique 3/4 pour lire le plan d'eau
    desired = new THREE.Vector3(
      p.x - dir.x * 9 + right.x * 17,
      p.y + 17,
      p.z - dir.z * 9 + right.z * 17
    );
    lookX = p.x + dir.x * 7;
    lookY = p.y + 0.5;
    lookZ = p.z + dir.z * 7;
    targetFov = 55;
  } else {
    // Poursuite arcade décalée sur le côté pour voir la voile
    const sideOffset = 4.6 - steer * 1.5;
    const portraitMul = camera.aspect < 1.1 ? 1.35 : 1; // portrait : reculer pour voir devant
    desired = new THREE.Vector3(
      p.x - dir.x * 14.5 * portraitMul + right.x * sideOffset,
      p.y + 6.8 * portraitMul + player.jumpY * 0.35,
      p.z - dir.z * 14.5 * portraitMul + right.z * sideOffset
    );
    lookX = p.x + dir.x * 9;
    lookY = p.y + 2.0;
    lookZ = p.z + dir.z * 9;
    targetFov = turboActive ? 72 : 62;
  }
  if (camera.aspect < 1.1) targetFov += cameraMode === 2 ? 4 : 8; // portrait étroit : élargir le champ
  camera.position.lerp(desired, 1 - Math.exp(-dt * (cameraMode === 1 ? 14 : 3.6)));
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * shake * 1.4;
    camera.position.y += (Math.random() - 0.5) * shake * 1.1;
    shake = Math.max(0, shake - dt * 1.6);
  }
  camera.lookAt(lookX, lookY, lookZ);
  if (cameraMode === 1) camera.rotateZ(currentHeel * 0.7); // roulis de la caméra avec la gîte
  if (Math.abs(camera.fov - targetFov) > 0.1) {
    camera.fov = lerp(camera.fov, targetFov, dt * 5);
    camera.updateProjectionMatrix();
  }

  // HUD
  hud.update({
    morale: hazards.morale,
    hull: hazards.hull,
    turbo: turboGauge,
    score: stats.score,
    combo,
    distance: stats.distance,
    speedKnots: player.speed * 1.94,
    headingDeg: player.yaw * 180 / Math.PI,
    windRelDeg: angleDiff(currentWindYaw, player.yaw) * 180 / Math.PI,
    windLabel: `Vent ${Math.round(weatherData ? weatherData.windKmh : currentWindNorm * 24)} km/h`,
    timeSec: stats.time,
    finishProgress: clamp(-p.z / 3000, 0, 1),
    finishDone: finishTriggered,
    trimOpt: currentTrimOpt,
    rumCount: stats.barrels,
    pirateRank: `☠️ ${pirateRankFor(totalBarrels).name}`,
    pirateProgress: pirateRankFor(totalBarrels).progress,
    compassCrazy: hazards.isCrazy(now),
    warning: currentWarning,
    mutiny,
    inSiren: currentInSiren,
    turboActive,
    radar: {
      x: p.x, z: p.z, yaw: player.yaw, windYaw: currentWindYaw,
      time: t, range: 260, compassCrazy: hazards.isCrazy(now), world
    }
  });
}

function randSign() { return Math.random() < 0.5 ? -1 : 1; }

// ---------- Boucle principale : simulation à pas fixe (anti slow-mo) ----------
const clock = new THREE.Clock();
const FIXED_STEP = 1 / 60;
let accumulator = 0;
function fixedTick(h, t) {
  if (state === 'menu') updateMenu(h, t);
  else if (state === 'countdown') { tickCountdown(h); updatePlaying(h, t); }
  else if (state === 'playing') updatePlaying(h, t);
  else if (state === 'finished') {
    // Dérive douce devant la plage pendant la modale de victoire
    const fp = player.group.position;
    player.speed = lerp(player.speed, 3, h * 0.5);
    const fdir = forwardDir(player.yaw);
    fp.x += fdir.x * player.speed * h;
    fp.z += fdir.z * player.speed * h;
    fp.y = sea.sample(fp.x, fp.z, t, waveAmp);
    orientBoat(t, 0, currentHeel * 0.5);
    updateWake(t, 0);
  }
  else if (state === 'gameover') updateWreck(h, t);
  world.difficulty = difficultyLevel();
  if (state !== 'invaders') {
    world.update(h, t, player.group.position, waveAmp, skyParams.sky === 'storm', player.yaw, turboActive || hazards.sirenShielded(t), player.speed * 1.94, turboActive, camera.position);
  }
}
function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.15);
  const t = clock.elapsedTime;

  // Mini-jeu ouvert : la mer 3D reste figée derrière, toute la puissance va au jeu et à sa musique
  if (state === 'invaders' && invaderFlashT <= 0) return;

  // Qualité auto : si les FPS restent < 40 durablement, dégrade bloom puis résolution
  if (rawDt > 0) fpsEma = lerp(fpsEma, 1 / rawDt, 0.04);
  if (qualityMode === 'auto' && state === 'playing' && fpsEma < 40) {
    lowFpsTimer += rawDt;
    if (lowFpsTimer > 2) {
      lowFpsTimer = 0;
      if (autoDegradeLevel === 0) {
        autoDegradeLevel = 1;
        bloomPass.enabled = false;
        hud.popup('⚙️ Qualité auto : bloom désactivé', 'cyan');
      } else if (autoDegradeLevel === 1) {
        autoDegradeLevel = 2;
        renderer.setPixelRatio(1.25);
        composer.setPixelRatio(1.25);
        composer.setSize(window.innerWidth, window.innerHeight);
        hud.popup('⚙️ Qualité auto : résolution réduite', 'cyan');
      } else if (autoDegradeLevel === 2) {
        autoDegradeLevel = 3;
        if (currentSeaSegments > 96) rebuildSea(96);
        renderer.setPixelRatio(1);
        composer.setPixelRatio(1);
        composer.setSize(window.innerWidth, window.innerHeight);
        hud.popup('⚙️ Qualité auto : mer allégée', 'cyan');
      }
    }
  } else {
    lowFpsTimer = 0;
  }
  if (state === 'paused') {
    const fv = $('fpsVal');
    if (fv) fv.textContent = `FPS actuel : ${Math.round(fpsEma)} (qualité ${qualityMode})`;
  }

  waveAmp = lerp(waveAmp, waveAmpTarget * (1 + difficultyLevel() * 0.55), 1 - Math.exp(-dt * 1.5));
  sea.update(t, waveAmp, player.group.position.x, player.group.position.z);
  sea.setSirens(world.sirens, skyParams.sky === 'storm');
  sea.setCalm(world.getCalmSpots(player.group.position));
  sea.setFoamSpots(world.getFoamSpots(player.group.position));

  // Vent du moment : alizés + variation lente, forcé par la distance (difficulté) + force réelle
  currentWindYaw = -2.35 + Math.sin(t * 0.013) * 0.35 + difficultyLevel() * Math.sin(t * 0.007 + 1.7) * 0.9;
  currentWindNorm = weatherData ? clamp(weatherData.windKmh / 24, 0.2, 1.8) : (ambianceMode === 'storm' ? 1.3 : 0.7);
  if (ambianceMode === 'cycle') updateCycleAmbiance(t);
  sea.setWind(currentWindYaw, currentWindNorm);
  const lightningAmt = sky.update(dt, player.group.position, currentWindYaw, currentWindNorm);
  sea.setSunDirection(_sunDir.copy(sky.sun.position).sub(player.group.position).normalize());
  flashEl.style.opacity = lightningAmt > 0.03 ? (lightningAmt * 0.55).toFixed(2) : '0';

  // Flash d'hallucination : après 1,2 s, le mini-jeu Invaders prend le relais (course en pause)
  if (state === 'invaders' && invaderFlashT > 0) {
    invaderFlashT -= rawDt;
    if (invaderFlashT <= 0) {
      $('invaderFlash').classList.add('hidden');
      $('invadersScreen').classList.remove('hidden');
      minigame.start((won) => endInvaderHallucination(won));
    }
  }

  // Accumulation jusqu'à 0,15 s en sous-pas fixes de 1/60 : même vitesse de jeu
  // sur PC 144 Hz et mobile 30 FPS (le temps réel excédentaire est abandonné, pas rattrapé en slow-mo).
  if (hitStop > 0) hitStop -= rawDt;
  if (state === 'paused' || hitStop > 0) {
    accumulator = 0;
  } else {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= FIXED_STEP && steps < 9) {
      fixedTick(FIXED_STEP, t);
      accumulator -= FIXED_STEP;
      steps++;
    }
    if (accumulator >= FIXED_STEP) accumulator = 0;
  }
  if (player.model) {
    updateBoatAnimations(player.model, dt);
    // Voiles procédurales GLB : Idle (respiration au vent réel) + Boost sous Turbo Rhum
    const windNorm = weatherData ? clamp(weatherData.windKmh / 24, 0.2, 1.8) : (ambianceMode === 'storm' ? 1.3 : 0.7);
    updateSailAnimation(player.model, t, windNorm, state === 'playing' && turboActive, dt, currentLuff);
    setRimLight(skyParams.sky, t);
    setWetness(skyParams.rain * 0.9);
    if (state !== 'paused') splash.update(dt);
    // Bruit d'eau contre la coque, modulé par la vitesse (atténué en plein saut)
    audio.setWater(state === 'playing' ? player.speed / cfg().maxSpeed : 0, player.airborne ? 1 : 0);
    // Houle océanique longue : s'amplifie face au vent / en tempête, calme en pleine vitesse
    audio.setSwell({
      speedNorm: state === 'playing' ? player.speed / cfg().maxSpeed : 0,
      headWind: state === 'playing' ? currentHeadWind : 0,
      storm: skyParams.sky === 'storm',
      windNorm: currentWindNorm
    });
    // Haubans sifflants (gréés) / craquements de bambou (tiki) + grondement Turbo
    audio.setRigging(player.speed / cfg().maxSpeed, currentWindNorm, selectedBoatId, dt);
    audio.setTurbo(state === 'playing' && turboActive, player.speed / cfg().maxSpeed);
    if (world.gullCryEvent) {
      world.gullCryEvent = false;
      if (state === 'playing') audio.gullCry();
    }
  }
  // La caméra contourne aussi le Kraken au lieu de passer au travers
  const kb = world.krakenBody(t, waveAmp);
  if (kb) {
    const cx = camera.position.x - kb.x, cz = camera.position.z - kb.z, cd = Math.hypot(cx, cz) || 0.01;
    if (cd < 9) { camera.position.x += (cx / cd) * (9 - cd); camera.position.z += (cz / cd) * (9 - cd); }
  }

  // Contacts avec l'eau, puis mise à jour de la carte d'écume lue par la mer
  const wdt = state === 'paused' || state === 'invaders' ? 0 : dt;
  updateHullWater(state === 'gameover' ? 0 : wdt, t, boostBlendSmooth);
  updateKrakenWater(wdt, t);
  if (wdt > 0) for (const b of world.buoys) {
    const q = b.mesh.position;
    if (Math.abs(q.x - player.group.position.x) < 55 && Math.abs(q.z - player.group.position.z) < 55) sea.foam.stamp(q.x, q.z, 1.5, 0.5, 0.5, 0.2, 0.4);
  }
  if (wdt > 0) for (const s of world.sirens) {
    const q = s.mesh.position;
    if (Math.abs(q.x - player.group.position.x) < 55 && Math.abs(q.z - player.group.position.z) < 55) sea.foam.stamp(q.x, q.z, 3.1, 0.75, 0.35, 0.7);
  }
  sea.foam.render(renderer, wdt, t, player.group.position.x, player.group.position.z);

  // Avec la longue houle, la caméra ne doit jamais passer sous une crête
  camera.position.y = Math.max(camera.position.y, sea.sample(camera.position.x, camera.position.z, t, waveAmp) + 1.4);
  composer.render();
}
applyQuality(qualityMode);
applyAmbiance();
updateBestDisplay();
animate();
