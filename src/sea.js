// Océan GLSL façon Sea of Thieves : houle de Gerstner (4 ondes, GPU) synchronisée
// avec la physique CPU (config.WAVES / waveHeight), dégradé de profondeur,
// subsurface simulée, spéculaire solaire + Fresnel, écume de crêtes et
// anneaux d'écume autour des îles/rochers (uniform uFoamSpots alimenté par le monde).
import * as THREE from 'three';
import { WAVES, waveHeight } from './config.js';

const _tmpSeaColor = new THREE.Color();

const PRESETS = {
  day:    { deep: 0x064e63, shallow: 0x19b8a6, sun: 0xfff3d6, horizon: 0xbfeef2, fog: 0xbfeef2 },
  dawn:   { deep: 0x0a4a66, shallow: 0x2bb3a3, sun: 0xffe3b3, horizon: 0xffd9a8, fog: 0xf2cf9e },
  golden: { deep: 0x062f4a, shallow: 0x12a5a0, sun: 0xffb36b, horizon: 0xffb36b, fog: 0xf2a65e },
  night:  { deep: 0x04141f, shallow: 0x17a398, sun: 0x9fd8ff, horizon: 0x0e3a4a, fog: 0x0a2e3e },
  rain:   { deep: 0x123e4d, shallow: 0x3d8b96, sun: 0xcfd8dc, horizon: 0xa9c6d4, fog: 0xa9c6d4 },
  storm:  { deep: 0x0a2233, shallow: 0x1d5f73, sun: 0x9db4cc, horizon: 0x425b73, fog: 0x425b73 }
};

function waveSnippet() {
  return WAVES.map((w, i) => {
    const kd = (w.k * w.dx).toFixed(5);
    const kdz = (w.k * w.dz).toFixed(5);
    return [
      `  float ph${i} = (${kd} * wp.x + ${kdz} * wp.z) - ${w.omega.toFixed(5)} * uTime;`,
      `  float A${i} = ${w.A.toFixed(5)} * uAmp;`,
      `  disp.x += ${w.dx.toFixed(4)} * 0.85 * A${i} * cos(ph${i});`,
      `  disp.z += ${w.dz.toFixed(4)} * 0.85 * A${i} * cos(ph${i});`,
      `  disp.y += A${i} * sin(ph${i});`
    ].join('\n');
  }).join('\n');
}

export class Sea {
  constructor(scene, segments = 170) {
    const size = 440;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    geo.rotateX(-Math.PI / 2);

    this.foamSpots = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 1, 0));
    this.uniforms = {
      uTime: { value: 0 },
      uAmp: { value: 0.9 },
      uDeepColor: { value: new THREE.Color(0x07304d) },
      uShallowColor: { value: new THREE.Color(0x1b8fa3) },
      uSunColor: { value: new THREE.Color(0xffb36b) },
      uSunDir: { value: new THREE.Vector3(-0.5, 0.25, -0.8).normalize() },
      uHorizonColor: { value: new THREE.Color(0xffb36b) },
      uFogColor: { value: new THREE.Color(0xf2a65e) },
      uFogNear: { value: 70 },
      uFogFar: { value: 245 },
      uGlow: { value: 0 },
      uFoamSpots: { value: this.foamSpots }
    };

    const vertexShader = `
      uniform float uTime;
      uniform float uAmp;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vCrest;
      vec3 gerstner(vec3 wp) {
        vec3 disp = wp;
      ${waveSnippet()}
        return disp;
      }
      void main() {
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        float e = 1.1;
        vec3 pc = gerstner(wp);
        vec3 px = gerstner(wp + vec3(e, 0.0, 0.0));
        vec3 pz = gerstner(wp + vec3(0.0, 0.0, e));
        vec3 n = normalize(cross(pz - pc, px - pc));
        if (n.y < 0.0) n = -n;
        vNormal = n;
        vCrest = pc.y;
        vWorldPos = pc;
        gl_Position = projectionMatrix * viewMatrix * vec4(pc, 1.0);
      }`;

    const fragmentShader = `
      uniform float uTime;
      uniform float uAmp;
      uniform float uGlow;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uHorizonColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec4 uFoamSpots[24];
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vCrest;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float dist = length(cameraPosition - vWorldPos);

        // Dégradé de profondeur : creux profonds -> crêtes translucides
        float elev = clamp(vCrest * 0.42 + 0.5, 0.0, 1.0);
        vec3 col = mix(uDeepColor, uShallowColor, pow(elev, 1.4));

        // Subsurface scattering simulé : le soleil traverse le haut des vagues
        float throughSun = pow(clamp(dot(V, -uSunDir) * 0.5 + 0.5, 0.0, 1.0), 3.0);
        col += uShallowColor * throughSun * elev * 0.55;

        // Fresnel : reflet du ciel à l'horizon aux angles rasants
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        col = mix(col, uHorizonColor, fres * 0.34);

        // Spéculaire solaire : miroir large + éclat fin
        vec3 R = reflect(-uSunDir, N);
        float spec = pow(max(dot(R, V), 0.0), 240.0) * 1.6 + pow(max(dot(R, V), 0.0), 36.0) * 0.22;
        col += uSunColor * spec;

        // Écume des crêtes (bruit animé + pente forte)
        float n1 = noise(vWorldPos.xz * 0.55 - vec2(uTime * 0.7, uTime * 0.45));
        float n2 = noise(vWorldPos.xz * 1.7 + vec2(uTime * 0.4, -uTime * 0.8));
        float crestT = vCrest / max(uAmp, 0.001); // hauteur normalisée (sigma ~0.96)
        float crestFoam = smoothstep(1.55, 2.05, crestT + (n1 - 0.5) * 0.3 + (1.0 - N.y) * 0.3);
        float foam = crestFoam * (0.35 + 0.65 * n2);

        // Anneaux d'écume autour des îles et des rochers (spots 24 les plus proches)
        for (int i = 0; i < 24; i++) {
          vec4 s = uFoamSpots[i];
          if (s.w <= 0.001) continue;
          float d = distance(vWorldPos.xz, s.xy);
          float ring = smoothstep(2.2, 0.0, abs(d - s.z));
          float pulse = 0.6 + 0.4 * sin(uTime * 2.0 - d * 1.4 + float(i) * 1.7);
          foam += ring * pulse * s.w * (0.5 + 0.5 * n2);
        }
        foam = clamp(foam, 0.0, 1.0);
        col = mix(col, vec3(0.97, 0.99, 1.0), foam * 0.85);

        // Bioluminescence nocturne : scintillements planctoniques sur les crêtes
        float sparkle = step(0.9965, hash(floor(vWorldPos.xz * 1.7) + vec2(floor(uTime * 1.5) * 17.0)));
        col += vec3(0.35, 1.0, 0.85) * sparkle * uGlow * (0.4 + 0.6 * elev);

        // Brume d'horizon
        float fogF = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogF);
        gl_FragColor = vec4(col, 1.0);
      }`;

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.setMode('golden');
  }

  setMode(mode) {
    const p = PRESETS[mode] || PRESETS.golden;
    this.uniforms.uDeepColor.value.setHex(p.deep);
    this.uniforms.uShallowColor.value.setHex(p.shallow);
    this.uniforms.uSunColor.value.setHex(p.sun);
    this.uniforms.uHorizonColor.value.setHex(p.horizon);
    this.uniforms.uFogColor.value.setHex(p.fog);
    this.uniforms.uGlow.value = mode === 'night' ? 1 : mode === 'storm' ? 0.15 : 0;
  }

  // Interpolation fluide des couleurs entre deux ambiances (Cycle Dynamique)
  setBlend(modeA, modeB, k) {
    const pa = PRESETS[modeA] || PRESETS.golden;
    const pb = PRESETS[modeB] || PRESETS.golden;
    const lc = (h1, h2, out) => out.setHex(h1).lerp(_tmpSeaColor.setHex(h2), k);
    lc(pa.deep, pb.deep, this.uniforms.uDeepColor.value);
    lc(pa.shallow, pb.shallow, this.uniforms.uShallowColor.value);
    lc(pa.sun, pb.sun, this.uniforms.uSunColor.value);
    lc(pa.horizon, pb.horizon, this.uniforms.uHorizonColor.value);
    lc(pa.fog, pb.fog, this.uniforms.uFogColor.value);
    const glow = (m) => (m === 'night' ? 1 : m === 'storm' ? 0.15 : 0);
    this.uniforms.uGlow.value = glow(modeA) + (glow(modeB) - glow(modeA)) * k;
  }

  setSunDirection(dir) {
    this.uniforms.uSunDir.value.copy(dir).normalize();
  }

  // spots : [{x, z, radius, strength}] — les 24 premiers sont utilisés
  setFoamSpots(spots) {
    for (let i = 0; i < 24; i++) {
      const v = this.foamSpots[i];
      const s = spots[i];
      if (s) v.set(s.x, s.z, s.radius, s.strength);
      else v.set(0, 0, 1, 0);
    }
  }

  update(t, amp, followX, followZ) {
    this.mesh.position.set(followX, 0, followZ);
    this.uniforms.uTime.value = t;
    this.uniforms.uAmp.value = amp;
  }

  sample(x, z, t, amp) {
    return waveHeight(x, z, t, amp);
  }
}
