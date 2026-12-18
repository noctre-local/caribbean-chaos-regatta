// CARIBBEAN CHAOS REGATTA — configuration centrale

export const TRINIDAD = { lat: 10.6918, lon: -61.2225, name: 'Trinité-et-Tobago' };

// Fichiers .glb attendus dans assets/models/ (fallback procédural si absents) :
//   black-pearl.glb · flying-dutchman.glb · pen-duick.glb · tiki-raft.glb · tonnerre-brule.glb
// Modèles Meshy : longueur sur l'axe X, proue en -X -> glbYaw = -PI/2 pour pointer vers -Z (avant).
export const BOATS = {
  pearl: {
    id: 'pearl', name: 'Le Black Pearl', shape: 'pearl',
    desc: 'Rapide et nerveux',
    maxSpeed: 16.5, accel: 11, turn: 1.55, jump: 9,
    hullLoss: 20, color: 0x1b1b22, deck: 0x4a3421, sail: 0xf5ead6, accent: 0xd4af37,
    model: 'black-pearl.glb', glbYaw: -Math.PI / 2
  },
  dutchman: {
    id: 'dutchman', name: 'Le Hollandais Volant', shape: 'dutchman',
    desc: 'Tank fantôme indestructible',
    maxSpeed: 12.5, accel: 8, turn: 1.15, jump: 8,
    hullLoss: 11, color: 0x2e4a3e, deck: 0x24382f, sail: 0x9fd8c0, accent: 0x7dffce,
    model: 'flying-dutchman.glb', glbYaw: -Math.PI / 2
  },
  penduick: {
    id: 'penduick', name: 'Le Pen Duick', shape: 'penduick',
    desc: 'Voilier de course, redoutable au près',
    maxSpeed: 20.5, accel: 12, turn: 2.05, jump: 9.5,
    hullLoss: 22, color: 0x10182e, deck: 0xdfe6ee, sail: 0xffffff, accent: 0xe23b3b,
    // L'équipage du Pen Duick perd du moral s'il n'attrape pas d'anneaux de rhum.
    moraleDryPenalty: 1.6, moraleDryDelay: 6,
    model: 'pen-duick.glb', glbYaw: -Math.PI / 2
  },
  tiki: {
    id: 'tiki', name: 'Le Radeau Tiki', shape: 'tiki',
    desc: 'Fou, léger, figures spectaculaires',
    maxSpeed: 15, accel: 13, turn: 1.9, jump: 12,
    hullLoss: 27, color: 0x8a5a2b, deck: 0xc98d4b, sail: 0xffd23e, accent: 0xff6b35,
    model: 'tiki-raft.glb', glbYaw: -Math.PI / 2
  },
  tonnerre: {
    id: 'tonnerre', name: 'Le Tonnerre Brûlé', shape: 'tonnerre',
    desc: 'Bête de régate du skipper Tonio — Maître Régatier',
    maxSpeed: 22.5, accel: 17, turn: 2.4, jump: 10,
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
// et la physique CPU ci-dessous en est la composante Y (sans le déplacement horizontal XZ),
// pour que le bateau surfe exactement sur la mer affichée.
export const WAVES = [
  { dx: 1.0, dz: 0.3, len: 34, steep: 0.22 },
  { dx: -0.7, dz: 1.0, len: 21, steep: 0.18 },
  { dx: 0.4, dz: -1.0, len: 12.5, steep: 0.12 },
  { dx: -1.0, dz: -0.25, len: 7, steep: 0.07 }
].map((w) => {
  const m = Math.hypot(w.dx, w.dz);
  const k = (2 * Math.PI) / w.len;
  return { ...w, dx: w.dx / m, dz: w.dz / m, k, A: w.steep / k, omega: Math.sqrt(9.8 * k) * 1.35 };
});

export function waveHeight(x, z, t, amp = 1) {
  let y = 0;
  for (const w of WAVES) {
    y += w.A * amp * Math.sin((w.dx * x + w.dz * z) * w.k - w.omega * t);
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
