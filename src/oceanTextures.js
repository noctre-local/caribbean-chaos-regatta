// Textures de l'océan, calculées une seule fois au chargement (aucun fichier à télécharger) :
//  - ripples : R,G = pente des vaguelettes · B = hauteur · A = dentelle d'écume (répartition uniforme 0..1)
//  - fbm     : bruit doux répétable (nuages, embruns, variations)
import * as THREE from 'three';

let cache = null;

export function oceanTextures() {
  if (cache) return cache;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  const F = 256;
  const fb = new Float32Array(F * F);
  let amp = 1;
  for (let c = 4; c <= 128; c *= 2) {
    const g = Float32Array.from({ length: c * c }, rnd);
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const u = (x * c) / F, v = (y * c) / F, i = u | 0, j = v | 0;
      let a = u - i, b = v - j;
      a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const i1 = (i + 1) % c, j1 = (j + 1) % c;
      fb[y * F + x] += amp * ((g[j * c + i] * (1 - a) + g[j * c + i1] * a) * (1 - b) + (g[j1 * c + i] * (1 - a) + g[j1 * c + i1] * a) * b);
    }
    amp *= 0.52;
  }
  let lo = 9, hi = -9;
  for (const v of fb) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < fb.length; i++) fb[i] = (fb[i] - lo) / (hi - lo);

  const N = 512;
  const h = new Float32Array(N * N), gx = new Float32Array(N * N), gy = new Float32Array(N * N);
  const cx = new Float32Array(N), sx = new Float32Array(N);
  for (let w = 0; w < 52; w++) {
    const k = 2 + Math.pow(rnd(), 1.6) * 34, an = (rnd() - 0.5) * 2.7;
    const kx = Math.round(Math.cos(an) * k), ky = Math.round(Math.sin(an) * k);
    const m = Math.hypot(kx, ky) || 1, a = Math.pow(m, -1.25), ph = rnd() * 6.283;
    for (let x = 0; x < N; x++) { const t = (6.28318 * kx * x) / N + ph; cx[x] = Math.cos(t); sx[x] = Math.sin(t); }
    for (let y = 0; y < N; y++) {
      const t = (6.28318 * ky * y) / N, cy = Math.cos(t), sy = Math.sin(t), o = y * N;
      for (let x = 0; x < N; x++) {
        const s = sx[x] * cy + cx[x] * sy, c = cx[x] * cy - sx[x] * sy;
        h[o + x] += a * s; gx[o + x] += a * kx * c; gy[o + x] += a * ky * c;
      }
    }
  }
  let r = 0, rh = 0;
  for (let i = 0; i < h.length; i++) { r += gx[i] ** 2 + gy[i] ** 2; rh += h[i] ** 2; }
  r = Math.sqrt(r / h.length / 2); rh = Math.sqrt(rh / h.length);

  // Dentelle : bords de cellules à trois échelles, puis égalisation de l'histogramme
  const lace = new Float32Array(N * N);
  for (const [c, am] of [[11, 0.5], [26, 0.32], [60, 0.18]]) {
    const px = Float32Array.from({ length: c * c }, rnd), py = Float32Array.from({ length: c * c }, rnd);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / N + 0.03 * fb[(y >> 1) * F + (x >> 1)]) * c, v = (y / N + 0.03 * fb[(x >> 1) * F + (y >> 1)]) * c;
      const i = Math.floor(u), j = Math.floor(v);
      let a = 9, b = 9;
      for (let dj = -1; dj < 2; dj++) for (let di = -1; di < 2; di++) {
        const q = ((j + dj + c) % c) * c + ((i + di + c) % c);
        const d = (i + di + px[q] - u) ** 2 + (j + dj + py[q] - v) ** 2;
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      lace[y * N + x] += am * (1 - Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) * 1.7));
    }
  }
  let mx = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    lace[i] += 0.35 * fb[(y >> 1) * F + (x >> 1)];
    mx = Math.max(mx, lace[i]);
  }
  const cdf = new Uint32Array(4096);
  for (const v of lace) cdf[Math.min(4095, ((v / mx) * 4095) | 0)]++;
  for (let i = 1; i < 4096; i++) cdf[i] += cdf[i - 1];

  const q = (v) => Math.max(0, Math.min(255, v * 255));
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < h.length; i++) {
    data[i * 4] = q(0.5 + (gx[i] / r) * 0.16);
    data[i * 4 + 1] = q(0.5 + (gy[i] / r) * 0.16);
    data[i * 4 + 2] = q(0.5 + (h[i] / rh) * 0.18);
    data[i * 4 + 3] = q(cdf[Math.min(4095, ((lace[i] / mx) * 4095) | 0)] / h.length);
  }
  const make = (d, s, format) => {
    const t = new THREE.DataTexture(d, s, s, format, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.unpackAlignment = 1;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  cache = {
    ripples: make(data, N, THREE.RGBAFormat),
    fbm: make(Uint8Array.from(fb, (v) => v * 255), F, THREE.RedFormat)
  };
  return cache;
}

// Ciel commun au dôme (sky.js) et aux reflets de la mer (sea.js) : dégradé, halo et nuages.
export const SKY_GLSL = `
  vec3 ccrSky(vec3 d, vec3 top, vec3 hor, vec3 sunC, vec3 sunD, float glow, float cloudK, sampler2D fbmT, float t, float lod) {
    float y = max(d.y, 0.0);
    float s = max(dot(d, sunD), 0.0);
    vec3 c = mix(hor, top, 1.0 - exp(-y * 4.0));
    float sf = max(dot(normalize(vec3(d.x, 0.03, d.z)), normalize(vec3(sunD.x, 0.03, sunD.z))), 0.0);
    c = mix(c, hor * 0.75 + sunC * 0.5, pow(sf, 5.0) * exp(-y * 6.0) * 0.6 * glow);
    c += sunC * (pow(s, 10.0) * 0.12 + pow(s, 140.0) * 0.45) * glow;
    vec2 p = d.xz / (y + 0.16) * 0.09 + vec2(t * 0.0009, 0.0);
    float f = textureLod(fbmT, p, lod).r * 0.62 + textureLod(fbmT, p * 3.1 + 0.3, lod).r * 0.27 + textureLod(fbmT, p * 9.0 + 0.1, lod).r * 0.11;
    float f2 = textureLod(fbmT, p + sunD.xz * 0.012, lod + 1.0).r;
    float a = smoothstep(0.6 - cloudK * 0.3, 0.72 - cloudK * 0.2, f) * smoothstep(0.01, 0.12, y);
    float li = clamp(0.55 - (f - 0.62) * 3.0 + (f - f2) * 5.0, 0.0, 1.0);
    vec3 cc = mix(mix(top, hor, 0.45) * 0.75, hor * 0.65 + sunC * 0.45, li) + sunC * pow(s, 6.0) * 0.3 * glow;
    return mix(c, cc, a * 0.85);
  }`;
