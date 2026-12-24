// CARIBBEAN CHAOS REGATTA — configuration centrale

export const TRINIDAD = { lat: 10.6918, lon: -61.2225, name: 'Trinité-et-Tobago' };

// Fichiers .glb attendus dans assets/models/ (fallback procédural si absents) :
//   black-pearl.glb · flying-dutchman.glb · pen-duick.glb · tiki-raft.glb · tonnerre-brule.glb
// Modèles Meshy : longueur sur l'axe X, proue en -X -> glbYaw = -PI/2 pour pointer vers -Z (avant).
// hop : aptitude à décoller sur la houle (0 = reste collé à l'eau, 1 = s'envole). Voir swellHop().
export const BOATS = {
  pearl: {
    id: 'pearl', name: 'Le Black Pearl', shape: 'pearl',
    desc: 'Rapide et nerveux',
    maxSpeed: 16.5, accel: 11, turn: 1.55, jump: 9, hop: 0.62,
    hullLoss: 20, color: 0x1b1b22, deck: 0x4a3421, sail: 0xf5ead6, accent: 0xd4af37,
    model: 'black-pearl.glb', glbYaw: -Math.PI / 2
  },
  dutchman: {
    id: 'dutchman', name: 'Le Hollandais Volant', shape: 'dutchman',
    desc: 'Tank fantôme indestructible',
    maxSpeed: 12.5, accel: 8, turn: 1.15, jump: 8, hop: 0.36,
    hullLoss: 11, color: 0x2e4a3e, deck: 0x24382f, sail: 0x9fd8c0, accent: 0x7dffce,
    model: 'flying-dutchman.glb', glbYaw: -Math.PI / 2
  },
  penduick: {
    id: 'penduick', name: 'Le Pen Duick', shape: 'penduick',
    desc: 'Voilier de course, redoutable au près',
    maxSpeed: 20.5, accel: 12, turn: 2.05, jump: 9.5, hop: 0.9,
    hullLoss: 22, color: 0x10182e, deck: 0xdfe6ee, sail: 0xffffff, accent: 0xe23b3b,
    // L'équipage du Pen Duick perd du moral s'il n'attrape pas d'anneaux de rhum.
    moraleDryPenalty: 1.6, moraleDryDelay: 6,
    model: 'pen-duick.glb', glbYaw: -Math.PI / 2
  },
  tiki: {
    id: 'tiki', name: 'Le Radeau Tiki', shape: 'tiki',
    desc: 'Fou, léger, figures spectaculaires',
    maxSpeed: 15, accel: 13, turn: 1.9, jump: 12, hop: 1.12,
    hullLoss: 27, color: 0x8a5a2b, deck: 0xc98d4b, sail: 0xffd23e, accent: 0xff6b35,
    model: 'tiki-raft.glb', glbYaw: -Math.PI / 2
  },
  tonnerre: {
    id: 'tonnerre', name: 'Le Tonnerre Brûlé', shape: 'tonnerre',
    desc: 'Bête de régate du skipper Tonio — Maître Régatier',
    maxSpeed: 22.5, accel: 17, turn: 2.4, jump: 10, hop: 1.05,
    hullLoss: 18, color: 0x0a0a0c, deck: 0x23262c, sail: 0x14161a, accent: 0xff6b00,
    // Passif « Maître Régatier » (voir main.js) :
    //  - Turbo Rhum qui dure 30 % plus longtemps
    //  - moral de l'équipage qui baisse 2× moins vite dans les tempêtes
    turboDurationBonus: 1.3, stormMoraleFactor: 0.5,
    model: 'tonnerre-brule.glb', glbYaw: -Math.PI / 2
  }
};

export const AMBIANCE_LABELS = {
  real: '🌦 Météo Réelle Trinidad',
  golden: '🌅 Golden Hour',
  storm: '⛈ Tempête Électrique',
  cycle: '🔄 Cycle Dynamique'
};

// Ondes de Gerstner partagées : le shader GPU (sea.js) est généré depuis ces paramètres
// et la physique CPU ci-dessous retrouve la hauteur affichée au point (x, z), déplacement
// horizontal compris, pour que le bateau surfe exactement sur la mer affichée.
export const SWELL_CHOP = 0.8; // resserre les crêtes, élargit les creux
export const WAVES = [
  { dx: 0.75, dz: 0.65, len: 88, steep: 0.085 },  // longue houle du large
  { dx: 1.0, dz: 0.3, len: 46, steep: 0.15 },
  { dx: -0.7, dz: 1.0, len: 24, steep: 0.12 },
  { dx: 0.4, dz: -1.0, len: 12.5, steep: 0.08 },
  { dx: -1.0, dz: -0.25, len: 7, steep: 0.04 }
].map((w) => {
  const m = Math.hypot(w.dx, w.dz);
  const k = (2 * Math.PI) / w.len;
  return { ...w, dx: w.dx / m, dz: w.dz / m, k, A: w.steep / k, omega: Math.sqrt(9.8 * k) * 1.2 };
});

// Eaux abritées : la houle s'affaisse autour des îles (même calcul dans le shader de sea.js).
export const CALM = { near: 0.9, far: 2.3, min: 0.16 }; // en rayons d'île
let calmSpots = [];
export function setCalmSpots(list) { calmSpots = list; }
function calmAt(x, z) {
  let c = 1;
  for (const s of calmSpots) {
    const k = Math.min(1, Math.max(0, (Math.hypot(x - s.x, z - s.z) / s.radius - CALM.near) / (CALM.far - CALM.near)));
    c = Math.min(c, CALM.min + (1 - CALM.min) * k * k * (3 - 2 * k));
  }
  return c;
}

export function waveHeight(x, z, t, amp = 1) {
  amp *= calmAt(x, z);
  // Le sommet affiché en (x, z) vient d'un point voisin : deux passes suffisent à le retrouver.
  let px = x, pz = z;
  for (let i = 0; i < 2; i++) {
    let ox = 0, oz = 0;
    for (const w of WAVES) {
      const c = SWELL_CHOP * w.A * amp * Math.cos((w.dx * px + w.dz * pz) * w.k - w.omega * t);
      ox += w.dx * c; oz += w.dz * c;
    }
    px = x - ox; pz = z - oz;
  }
  let y = 0;
  for (const w of WAVES) {
    y += w.A * amp * Math.sin((w.dx * px + w.dz * pz) * w.k - w.omega * t);
  }
  return y;
}

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (min, max) => min + Math.random() * (max - min);

// Plus petite différence angulaire signée (-PI..PI)
export function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Saut naturel sur la houle. Le bateau grimpe la vague ; près de la crête, s'il va assez vite, il décolle.
// st = { climb, rest } mémorise la montée. Renvoie la vitesse verticale de décollage, ou 0.
export const HOP_GRAVITY = 13;
export function swellHop(st, boat, x, z, dirX, dirZ, speed, t, amp, dt) {
  const e = 0.06;
  const rate = (waveHeight(x + dirX * speed * e, z + dirZ * speed * e, t + e, amp) - waveHeight(x, z, t, amp)) / e;
  st.climb = Math.max(rate, st.climb - 1.4 * dt);
  st.rest = Math.max(0, st.rest - dt);
  const pace = clamp((speed / boat.maxSpeed - 0.5) / 0.4, 0, 1.35); // rien sous la moitié de la vitesse max
  if (st.rest > 0 || pace <= 0 || st.climb < 1.9 / Math.sqrt(boat.hop) || rate > st.climb * 0.45 || rate < 0) return 0;
  const v = (1.2 + st.climb * 0.95) * boat.hop * (0.45 + 0.55 * pace);
  st.climb = 0;
  if (v < 1.5) return 0; // trop lourd ou trop petite vague : il passe la crête sans quitter l'eau
  // l'eau se dérobe-t-elle vraiment ? sinon ce ne serait qu'un tressautement
  const d = 0.32, sink = waveHeight(x + dirX * speed * d, z + dirZ * speed * d, t + d, amp) - waveHeight(x, z, t, amp);
  if (Math.min(v, 6) * d - 0.5 * HOP_GRAVITY * d * d - sink < 0.14) return 0;
  st.rest = 2.6 + 1.6 * (1 - Math.min(1, boat.hop)); // respiration entre deux sauts
  return Math.min(v, 6);
}
