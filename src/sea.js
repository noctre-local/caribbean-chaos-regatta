// Océan : longue houle de Gerstner calculée sur GPU et synchronisée avec la physique CPU
// (config.WAVES / waveHeight), vaguelettes de vent, lumière à travers les crêtes, reflet du ciel,
// dentelle d'écume (crêtes, îles, sillage) et embruns arrachés par le vent.
import * as THREE from 'three';
import { WAVES, SWELL_CHOP, CALM, setCalmSpots, waveHeight } from './config.js';
import { oceanTextures, SKY_GLSL } from './oceanTextures.js';
import { FoamMap, FOAM_SIZE } from './foamMap.js';

const _c = new THREE.Color();

// top : couleur du zénith (la même que sky.js), pour que la mer reflète le ciel affiché.
const PRESETS = {
  day:    { deep: 0x064a6b, shallow: 0x14b8ae, sun: 0xfff3d6, horizon: 0xbfeef2, fog: 0xbfeef2, top: 0x2f9be8, sunK: 1.0, cloud: 0.0 },
  dawn:   { deep: 0x0a4663, shallow: 0x22b0a4, sun: 0xffe3b3, horizon: 0xffd9a8, fog: 0xf2cf9e, top: 0x5f9fd8, sunK: 0.95, cloud: 0.05 },
  golden: { deep: 0x073350, shallow: 0x10a596, sun: 0xffb36b, horizon: 0xffb36b, fog: 0xf2a65e, top: 0x5a4a9e, sunK: 1.0, cloud: 0.05 },
  night:  { deep: 0x04141f, shallow: 0x127f80, sun: 0x9fd8ff, horizon: 0x0e3a4a, fog: 0x0a2e3e, top: 0x060b26, sunK: 0.28, cloud: 0.0 },
  rain:   { deep: 0x123e4d, shallow: 0x3d8b96, sun: 0xcfd8dc, horizon: 0xa9c6d4, fog: 0xa9c6d4, top: 0x7d9db3, sunK: 0.35, cloud: 0.6 },
  storm:  { deep: 0x0a2233, shallow: 0x1d5f73, sun: 0x9db4cc, horizon: 0x425b73, fog: 0x425b73, top: 0x24384c, sunK: 0.3, cloud: 0.8 }
};
const COLS = [['deep', 'uDeepColor'], ['shallow', 'uShallowColor'], ['sun', 'uSunColor'], ['horizon', 'uHorizonColor'], ['fog', 'uFogColor'], ['top', 'uTopColor']];
const glowOf = (m) => (m === 'night' ? 1 : m === 'storm' ? 0.15 : 0);

const f5 = (v) => v.toFixed(5);
// Même houle pour la mer et les embruns. far : les petites ondes s'effacent au loin (sinon ça scintille).
const WAVE_GLSL = `
  uniform float uTime;
  uniform float uAmp;
  vec3 gerstner(vec3 wp, float t, float far) {
    vec3 disp = wp; float ph; float A;
${WAVES.map((w) => `
    ph = ${f5(w.k * w.dx)} * wp.x + ${f5(w.k * w.dz)} * wp.z - ${f5(w.omega)} * t;
    A = ${f5(w.A)} * uAmp${w.len < 30 ? ` * (1.0 - far * ${w.len < 12 ? '1.0' : '0.8'})` : ''};
    disp.xz += vec2(${f5(w.dx * SWELL_CHOP)}, ${f5(w.dz * SWELL_CHOP)}) * A * cos(ph);
    disp.y += A * sin(ph);`).join('')}
    return disp;
  }
  // Point affiché et normale exacte en un seul passage
  vec3 gerstnerN(vec3 wp, float t, float far, float amp, out vec3 n) {
    vec3 disp = wp, tx = vec3(1.0, 0.0, 0.0), tz = vec3(0.0, 0.0, 1.0); float ph, A, s, c;
${WAVES.map((w) => `
    ph = ${f5(w.k * w.dx)} * wp.x + ${f5(w.k * w.dz)} * wp.z - ${f5(w.omega)} * t; s = sin(ph); c = cos(ph);
    A = ${f5(w.A)} * amp${w.len < 30 ? ` * (1.0 - far * ${w.len < 12 ? '1.0' : '0.8'})` : ''};
    disp += A * vec3(${f5(w.dx * SWELL_CHOP)} * c, s, ${f5(w.dz * SWELL_CHOP)} * c);
    tx += A * ${f5(w.k * w.dx)} * vec3(${f5(-w.dx * SWELL_CHOP)} * s, c, ${f5(-w.dz * SWELL_CHOP)} * s);
    tz += A * ${f5(w.k * w.dz)} * vec3(${f5(-w.dx * SWELL_CHOP)} * s, c, ${f5(-w.dz * SWELL_CHOP)} * s);`).join('')}
    n = normalize(cross(tz, tx));
    return disp;
  }
  float swellY(vec2 p, float t) { // hauteur seule, sans l'amplitude
    return ${WAVES.map((w) => `${f5(w.A)} * sin(${f5(w.k * w.dx)} * p.x + ${f5(w.k * w.dz)} * p.y - ${f5(w.omega)} * t)`).join(' + ')};
  }`;

export class Sea {
  constructor(scene, segments = 170) {
    const tex = oceanTextures();
    this.light = segments < 120; // profil mobile / éco

    // Grille serrée près du bateau, de plus en plus large vers l'horizon
    const half = 620, n = segments, curve = 4.3;
    const axis = Float32Array.from({ length: n + 1 }, (_, i) => (Math.sinh((i / n * 2 - 1) * curve) / Math.sinh(curve)) * half);
    const pos = new Float32Array((n + 1) * (n + 1) * 3);
    const idx = new Uint32Array(n * n * 6);
    let k = 0;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { pos[k++] = axis[i]; pos[k++] = 0; pos[k++] = axis[j]; }
    k = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + n + 1;
      idx[k++] = a; idx[k++] = b; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = b; idx[k++] = b + 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));

    this.foamSpots = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 1, 0));
    this.foam = new FoamMap(this.light ? 320 : 512);
    const col = () => ({ value: new THREE.Color() });
    this.uniforms = {
      uTime: { value: 0 }, uAmp: { value: 0.9 },
      uDeepColor: col(), uShallowColor: col(), uSunColor: col(), uHorizonColor: col(), uFogColor: col(), uTopColor: col(),
      uSunDir: { value: new THREE.Vector3(-0.5, 0.25, -0.8).normalize() },
      uSunK: { value: 1 }, uCloud: { value: 0 }, uGlow: { value: 0 },
      uFogNear: { value: 110 }, uFogFar: { value: 600 },
      uWind: { value: new THREE.Vector3(-0.7, 0.7, 0.7) }, // direction x,z puis force
      uFoamSpots: { value: this.foamSpots }, uSpotCount: { value: 0 },
      uSirens: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 1e6, 1, 0)) }, uSong: { value: 0 },
      uCalm: { value: Array.from({ length: 10 }, () => new THREE.Vector3(0, 0, 1)) }, uCalmCount: { value: 0 },
      uFoamMap: { value: this.foam.target.texture }, uFoamCenter: { value: this.foam.center },
      uRipples: { value: tex.ripples }, uFbm: { value: tex.fbm },
      uPx: { value: 900 }
    };

    const vertexShader = `
      ${WAVE_GLSL}
      uniform vec3 uCalm[10]; uniform int uCalmCount;
      varying vec3 vWorldPos; varying vec3 vNormal; varying vec2 vMat; varying vec4 vF;
      void main() {
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        float dist = length(wp.xz - cameraPosition.xz);
        float far = smoothstep(50.0, 190.0, dist);
        float calm = 1.0;
        for (int i = 0; i < 10; i++) {
          if (i >= uCalmCount) break;
          calm = min(calm, mix(${CALM.min.toFixed(2)}, 1.0, smoothstep(${CALM.near.toFixed(2)}, ${CALM.far.toFixed(2)}, distance(wp.xz, uCalm[i].xy) / uCalm[i].z)));
        }
        vec3 n; vec3 pc = gerstnerN(wp, uTime, far, uAmp * calm, n);
        vNormal = n;
        vWorldPos = pc;
        vMat = wp.xz; // l'écume est attachée à l'eau, pas au sommet de la vague
        float c0 = pc.y / max(uAmp, 0.001);
        float old = max(swellY(wp.xz, uTime - 0.9) - 0.12, swellY(wp.xz, uTime - 2.0) - 0.3);
        vF = vec4(c0, old * calm, calm, far);
        gl_Position = projectionMatrix * viewMatrix * vec4(pc, 1.0);
      }`;

    const fragmentShader = `
      uniform float uTime, uAmp, uGlow, uSunK, uCloud, uFogNear, uFogFar;
      uniform vec3 uDeepColor, uShallowColor, uSunColor, uSunDir, uHorizonColor, uFogColor, uTopColor, uWind;
      uniform vec4 uFoamSpots[24];
      uniform int uSpotCount;
      uniform vec4 uSirens[5]; // x, z, rayon, phase
      uniform float uSong;
      uniform sampler2D uRipples, uFbm, uFoamMap;
      uniform vec2 uFoamCenter;
      varying vec3 vWorldPos; varying vec3 vNormal; varying vec2 vMat; varying vec4 vF;
      ${SKY_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 V = cameraPosition - vWorldPos;
        float dist = length(V); V /= dist;
        float t = uTime, wd = clamp(uWind.z, 0.2, 1.8);
        vec2 w = vMat / 256.0;

        // --- vaguelettes de vent
        vec4 n1 = texture2D(uRipples, w * 5.0 + vec2(-t * 0.012, t * 0.004));
        vec4 n2 = texture2D(uRipples, vec2(w.x * 2.0 + w.y, w.y * 2.0 - w.x) * 7.0 + vec2(t * 0.02, -t * 0.016));
        vec2 g = (n1.rg - 0.5) * 0.36 + (n2.rg - 0.5) * 0.36;
        ${this.light ? '' : 'g += (texture2D(uRipples, vec2(w.x * 3.0 - w.y, w.y * 3.0 + w.x) * 20.0 + vec2(-t * 0.05, t * 0.04)).rg - 0.5) * 0.34;'}
        g *= mix(0.65, 1.15, clamp(wd, 0.0, 1.5));
        // --- traces laissées dans l'eau : écume, bourrelets, bulles
        vec2 fq = abs(vWorldPos.xz - uFoamCenter);
        float inMap = smoothstep(${FOAM_SIZE / 2 - 3}.0, ${FOAM_SIZE / 2 - 14}.0, max(fq.x, fq.y));
        vec2 fu = vWorldPos.xz / ${FOAM_SIZE}.0;
        vec3 fm = texture2D(uFoamMap, fu).rgb * inMap;
        const float fe = 0.45 / ${FOAM_SIZE}.0;
        vec2 rg = vec2(texture2D(uFoamMap, fu + vec2(fe, 0.0)).g - texture2D(uFoamMap, fu - vec2(fe, 0.0)).g,
                       texture2D(uFoamMap, fu + vec2(0.0, fe)).g - texture2D(uFoamMap, fu - vec2(0.0, fe)).g) * inMap;
        g += rg * 0.75;
        vec3 N0 = normalize(vNormal);
        vec3 N = normalize(N0 + vec3(-g.x, 0.0, -g.y));
        float nv = dot(N, V);
        if (nv < 0.03) N = normalize(N + V * (0.04 - nv));
        nv = max(dot(N, V), 0.03);

        // --- écume : crêtes, traînées, îles, sillage
        float slope = 1.0 - N0.y;
        float patchy = texture2D(uFbm, w * 2.0 + vec2(-t * 0.004, 0.0)).r;
        float th = mix(2.35, 1.6, clamp((wd - 0.2) * 0.45 + (uAmp - 0.7) * 0.35, 0.0, 1.0)) + (0.5 - patchy) * 1.8;
        float cov = smoothstep(th, th + 0.75, vF.x + slope * 1.5) * 0.95;
        cov = max(cov, smoothstep(th, th + 0.9, vF.y + slope) * 0.62);
        cov = max(cov, smoothstep(0.55, 0.78, patchy) * 0.2);
        cov = max(cov, fm.r * 1.12);
        float lagoon = 0.0;
        for (int i = 0; i < 24; i++) {
          if (i >= uSpotCount) break;
          vec4 s = uFoamSpots[i];
          float d = distance(vWorldPos.xz, s.xy) - s.z;
          if (s.w > 0.8) lagoon = max(lagoon, smoothstep(13.0, 0.0, d + (patchy - 0.5) * 7.0));
          float swash = sin(t * 1.1 - d * 0.55 + float(i) * 1.7) * 0.5 + 0.5;
          cov = max(cov, smoothstep(3.4 + swash * 1.8, 0.0, abs(d)) * s.w * (0.7 + 0.45 * swash));
        }
        vec2 fw = w + g * 0.0009;
        float lace = texture2D(uRipples, fw * 13.0).a * 0.55 + texture2D(uRipples, vec2(fw.y, -fw.x) * 34.0).a * 0.45;
        lace = mix(lace, 0.5, smoothstep(180.0, 550.0, dist) * 0.6);
        float foam = smoothstep(1.02 - cov, 1.32 - cov, lace + 0.02) * step(0.02, cov);
        foam = clamp(foam * mix(0.7, 1.0, clamp(cov, 0.0, 1.0)) + smoothstep(0.88, 1.15, cov) * 0.7, 0.0, 1.0);

        // --- corps de l'eau : bleu profond, turquoise là où le soleil traverse la crête
        vec3 S = uSunColor * uSunK * 3.0;
        vec3 amb = mix(uTopColor, uHorizonColor, 0.5);
        float elev = clamp(vF.x * 0.26 + 0.42, 0.0, 1.0);
        float back = pow(clamp(dot(-V, uSunDir) * 0.5 + 0.5, 0.0, 1.0), 2.5);
        float thin = elev * elev * smoothstep(0.0, 0.32, slope + max(-dot(N0.xz, normalize(uSunDir.xz)), 0.0) * 0.5);
        vec3 body = uDeepColor * (0.55 + 0.6 * N.y);
        body = mix(body, uShallowColor * (0.4 + 0.5 * amb.g), smoothstep(0.25, 1.05, elev) * 0.72);
        body += uShallowColor * S * thin * (0.09 + 0.5 * back);
        body += uShallowColor * smoothstep(0.1, 0.95, cov) * 0.2; // bulles sous l'écume

        body = mix(body, uShallowColor * (0.55 + 0.5 * amb.g), clamp(fm.b * 0.75, 0.0, 0.8)); // eau brassée

        body = mix(body, mix(uShallowColor, vec3(0.75, 0.72, 0.5) * amb, 0.22 * lagoon) * (0.5 + 0.55 * amb.g), lagoon * 0.8); // fond de sable clair

        // --- reflet du ciel
        vec3 R = reflect(-V, N); R.y = abs(R.y) * 0.96 + 0.015; R = normalize(R);
        float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
        F *= mix(1.0, 0.62, smoothstep(60.0, 500.0, dist));
        vec3 refl = ccrSky(R, uTopColor, uHorizonColor, uSunColor, uSunDir, uSunK, uCloud, uFbm, t, 3.0);
        float rough = mix(0.055, 0.2, smoothstep(10.0, 450.0, dist)) + 0.03 * wd;
        float nh = max(dot(N, normalize(V + uSunDir)), 0.0);
        float a2 = rough * rough, den = nh * nh * (a2 - 1.0) + 1.0;
        float spec = min(a2 / (3.14159 * den * den) * 0.04, 4.0);
        vec3 col = mix(body, refl, F) + S * spec * (0.3 + F) * 0.5;

        // --- lumière sur l'écume
        float relief = texture2D(uRipples, fw * 13.0 + uSunDir.xz * 0.004).a - texture2D(uRipples, fw * 13.0 - uSunDir.xz * 0.004).a;
        float dl = clamp(dot(normalize(N0 + vec3(-g.x, 0.0, -g.y) * 0.8), uSunDir) * 0.6 + 0.4, 0.0, 1.0);
        vec3 fc = amb * 0.42 + vec3(dot(amb, vec3(0.333))) * 0.3 + mix(S, vec3(dot(S, vec3(0.333))), 0.35) * 0.19 * dl * (1.0 + relief * 0.7);
        col = mix(col, fc, foam);

        // Chant des Sirènes : l'eau elle-même se colore et vibre, en suivant les vagues
        for (int i = 0; i < 5; i++) {
          vec4 s = uSirens[i];
          float sd = distance(vWorldPos.xz, s.xy) / s.z;
          if (sd > 1.15) continue;
          float edge = sd + (patchy - 0.5) * 0.08;
          float inside = smoothstep(1.02, 0.9, edge);
          float waves = pow(0.5 + 0.5 * sin(sd * 22.0 - t * 2.6 + s.w), 6.0) * inside;
          float rim = smoothstep(0.07, 0.0, abs(edge - 0.97));
          vec3 song = mix(vec3(1.0, 0.09, 0.42), vec3(0.04, 0.75, 1.0), uSong * (0.5 + 0.5 * sin(t * 2.2 + s.w)));
          col = mix(col, song * (0.25 + 0.9 * amb.g) + col * 0.25, inside * (0.3 + 0.25 * lace) * (1.0 - foam * 0.6));
          col += song * (waves * 0.22 + rim * 0.75) * (0.45 + 0.55 * lace);
        }

        // Bioluminescence nocturne
        float sparkle = step(0.9965, hash(floor(vWorldPos.xz * 1.7) + vec2(floor(t * 1.5) * 17.0)));
        col += vec3(0.35, 1.0, 0.85) * (sparkle * 0.8 + foam * 0.12) * uGlow * (0.4 + 0.6 * elev);

        // Brume : la mer se fond dans l'horizon du ciel
        float sf = max(dot(normalize(V.xz), -normalize(uSunDir.xz)), 0.0);
        vec3 hz = mix(uHorizonColor, uHorizonColor * 0.75 + uSunColor * 0.5, pow(sf, 5.0) * 0.6 * uSunK);
        float fogF = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, hz, fogF * fogF * 0.75 + fogF * 0.25);
        gl_FragColor = vec4(col, 1.0);
      }`;

    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.buildSpray();
    scene.add(this.mesh);
    this.setMode('golden');
  }

  // Embruns : particules sans état, tout le mouvement est calculé dans le shader
  buildSpray() {
    const count = this.light ? 1100 : 3200;
    const geo = new THREE.BufferGeometry();
    const s = new Float32Array(count * 3);
    for (let i = 0; i < s.length; i++) s[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(s, 3));
    const m = WAVES[0], m2 = WAVES[1];
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        ${WAVE_GLSL}
        uniform vec3 uWind, uSunDir, uSunColor, uTopColor, uHorizonColor; uniform float uSunK, uPx;
        varying vec4 vC; varying vec2 vR;
        float h1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
        void main() {
          float drop = step(0.62, position.z);
          float life = drop > 0.5 ? 0.7 + 0.8 * position.x : 1.3 + 1.6 * position.x;
          float cy = uTime / life + position.y; float age = fract(cy) * life; float c = floor(cy);
          float s = position.x * 91.7 + position.y * 37.1 + mod(c, 997.0) * 7.13;
          float a = h1(s), b = h1(s + 1.7), d = h1(s + 3.1), e = h1(s + 5.3);
          float t0 = uTime - age;
          // tirage dans un carré de 170 m qui se répète autour de la caméra
          vec2 cell = vec2(a, b) * 170.0;
          vec2 q = cameraPosition.xz + mod(cell - cameraPosition.xz, 170.0) - 85.0;
          // on glisse le point jusqu'au sommet de la vague la plus proche
          vec2 dir = d < 0.5 ? vec2(${f5(m.dx)}, ${f5(m.dz)}) : vec2(${f5(m2.dx)}, ${f5(m2.dz)});
          float kk = d < 0.5 ? ${f5(m.k)} : ${f5(m2.k)}, om = d < 0.5 ? ${f5(m.omega)} : ${f5(m2.omega)};
          float ph = mod(dot(dir, q) * kk - om * t0 - 1.5708 + 3.14159, 6.28318) - 3.14159;
          q -= dir * ph / kk;
          vec3 p = gerstner(vec3(q.x, 0.0, q.y), t0, 0.0);
          float hgt = p.y / max(uAmp, 0.001);
          float th = mix(1.9, 1.15, clamp((uWind.z - 0.2) * 0.45 + (uAmp - 0.7) * 0.35, 0.0, 1.0));
          float on = smoothstep(th, th + 0.7, hgt);
          vec3 wind = vec3(uWind.x, 0.0, uWind.y) * (3.0 + 7.0 * uWind.z);
          vec3 v = vec3(dir.x, 0.0, dir.y) * 3.0 + vec3(0.0, 0.8 + 2.8 * e * (0.5 + uWind.z), 0.0);
          float kd = drop > 0.5 ? 0.5 : 1.6, gr = drop > 0.5 ? 9.0 : 2.6;
          float kv = (1.0 - exp(-kd * age)) / kd;
          p += wind * (age - kv) + v * kv; p.y -= gr * (age - kv) / kd;
          float u = age / life;
          float size = drop > 0.5 ? mix(0.05, 0.13, e * e) : mix(0.5, 3.2, u) * (0.7 + 0.6 * b);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float px = size * uPx / max(-mv.z, 0.1);
          float al = smoothstep(0.0, 0.08, u) * pow(1.0 - u, 1.4) * on * (drop > 0.5 ? 0.9 : 0.42) * clamp(uWind.z + 0.35, 0.3, 1.4);
          al *= smoothstep(1.5, 7.0, -mv.z) * smoothstep(85.0, 60.0, length(p.xz - cameraPosition.xz));
          if (px < 1.2) { al *= px / 1.2; px = 1.2; }
          gl_PointSize = min(px, 220.0);
          gl_Position = al < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
          float bk = pow(max(dot(normalize(p - cameraPosition), uSunDir), 0.0), 5.0);
          vec3 amb = mix(uTopColor, uHorizonColor, 0.5);
          vC = vec4(amb * 0.6 + uSunColor * uSunK * (0.35 + 1.3 * bk), al); vR = vec2(e, drop);
        }`,
      fragmentShader: `
        uniform sampler2D uFbm; varying vec4 vC; varying vec2 vR;
        void main() {
          float a = smoothstep(1.0, 0.1, length(gl_PointCoord - 0.5) * 2.0);
          if (vR.y < 0.5) a *= smoothstep(0.3, 0.72, texture2D(uFbm, gl_PointCoord * 0.22 + vR.x * 7.0).r * 0.6 + texture2D(uFbm, gl_PointCoord * 0.7 + vR.x * 3.0).r * 0.4 + 0.1);
          a *= vC.a; if (a < 0.003) discard;
          gl_FragColor = vec4(vC.rgb * a, a);
        }`
    });
    this.spray = new THREE.Points(geo, mat);
    this.spray.frustumCulled = false;
    this.spray.renderOrder = 4;
    this.mesh.add(this.spray); // retirée avec la mer quand la qualité change
    const size = new THREE.Vector2();
    this.spray.onBeforeRender = (r, sc, cam) => {
      r.getDrawingBufferSize(size);
      this.uniforms.uPx.value = (size.y * cam.projectionMatrix.elements[5]) / 2;
    };
  }

  dispose() {
    this.foam.target.dispose();
    this.mesh.geometry.dispose(); this.material.dispose();
    this.spray.geometry.dispose(); this.spray.material.dispose();
  }

  setMode(mode) { this.setBlend(mode, mode, 0); }

  // Interpolation fluide entre deux ambiances (Cycle Dynamique)
  setBlend(modeA, modeB, k) {
    const a = PRESETS[modeA] || PRESETS.golden, b = PRESETS[modeB] || PRESETS.golden, u = this.uniforms;
    for (const [key, name] of COLS) u[name].value.setHex(a[key]).lerp(_c.setHex(b[key]), k);
    u.uSunK.value = a.sunK + (b.sunK - a.sunK) * k;
    u.uCloud.value = a.cloud + (b.cloud - a.cloud) * k;
    u.uGlow.value = glowOf(modeA) + (glowOf(modeB) - glowOf(modeA)) * k;
  }

  setSunDirection(dir) { this.uniforms.uSunDir.value.copy(dir).normalize(); }

  // Vent adouci pour l'eau seulement (rides, moutons, embruns) : la force du jeu ne change pas.
  // Même convention que sky.js : le vent souffle vers (sin yaw, -cos yaw)
  setWind(yaw, norm) { this.uniforms.uWind.value.set(Math.sin(yaw), -Math.cos(yaw), norm * 0.55); }

  // spots : [{x, z, radius, strength}] — les 24 premiers sont utilisés
  setSirens(list, stormy) {
    list.forEach((s, i) => { if (i < 5) this.uniforms.uSirens.value[i].set(s.mesh.position.x, s.mesh.position.z, s.radius, s.phase); });
    this.uniforms.uSong.value = stormy ? 1 : 0;
  }

  // îles proches : la houle s'y calme, à l'écran comme dans la physique
  setCalm(list) {
    const n = Math.min(10, list.length);
    for (let i = 0; i < n; i++) this.uniforms.uCalm.value[i].set(list[i].x, list[i].z, list[i].radius);
    this.uniforms.uCalmCount.value = n;
    setCalmSpots(list.slice(0, n));
  }

  setFoamSpots(spots) {
    const n = Math.min(24, spots.length);
    for (let i = 0; i < n; i++) this.foamSpots[i].set(spots[i].x, spots[i].z, spots[i].radius, spots[i].strength);
    this.uniforms.uSpotCount.value = n;
  }

  update(t, amp, followX, followZ) {
    this.mesh.position.set(followX, 0, followZ);
    this.uniforms.uTime.value = t;
    this.uniforms.uAmp.value = amp;
  }

  sample(x, z, t, amp) { return waveHeight(x, z, t, amp); }
}
