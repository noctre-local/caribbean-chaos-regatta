// Éclaboussures : gerbes de gouttes étirées par leur vitesse et voiles d'embruns,
// éclairés par le même soleil que la mer. Le mouvement est calculé dans le shader.
import * as THREE from 'three';
import { oceanTextures } from './oceanTextures.js';

export class WaterSplash {
  constructor(scene, seaUniforms, max = 1500) {
    this.max = max; this.cursor = 0; this.time = 0;
    const attr = (n) => { const a = new THREE.BufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.p = attr(3); this.v = attr(3); this.d = attr(4); // naissance, durée, taille, goutte(1)/voile(0)
    for (let i = 0; i < max; i++) this.d.setXYZW(i, -99, 1, 1, 0);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.p); geo.setAttribute('aV', this.v); geo.setAttribute('aD', this.d);
    this.u = {
      uNow: { value: 0 }, uFbm: { value: oceanTextures().fbm }, uPx: { value: 900 }, uAsp: { value: 1 },
      uTopColor: seaUniforms.uTopColor, uHorizonColor: seaUniforms.uHorizonColor, uSunColor: seaUniforms.uSunColor,
      uSunDir: seaUniforms.uSunDir, uSunK: seaUniforms.uSunK
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec3 aV; attribute vec4 aD; uniform float uNow, uPx, uSunK;
        uniform vec3 uTopColor, uHorizonColor, uSunColor, uSunDir;
        varying vec4 vC; varying vec4 vS;
        void main(){
          float age = uNow - aD.x, u = age / aD.y; bool drop = aD.w > 0.5;
          if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
          float kd = drop ? 0.35 : 1.9, g = drop ? 9.8 : 4.2;
          float k = (1.0 - exp(-kd * age)) / kd;
          vec3 p = position + aV * k; p.y -= g * (age - k) / kd;
          vec3 vel = aV * exp(-kd * age); vel.y -= g * k;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vec3 vv = (viewMatrix * vec4(vel, 0.0)).xyz;
          float size = drop ? aD.z * 5.0 : aD.z * mix(0.55, 2.1, sqrt(u));
          float px = size * uPx / max(-mv.z, 0.1);
          float al = drop ? 0.9 * smoothstep(1.0, 0.7, u) : 0.8 * smoothstep(0.0, 0.07, u) * pow(1.0 - u, 1.5);
          al *= smoothstep(1.0, 4.0, -mv.z);
          float mn = drop ? 3.5 : 1.5; if (px < mn) { al *= px / mn; px = mn; }
          gl_PointSize = min(px, 260.0);
          gl_Position = projectionMatrix * mv;
          float bk = pow(max(dot(normalize(p - cameraPosition), uSunDir), 0.0), 4.0);
          vec3 amb = mix(uTopColor, uHorizonColor, 0.55);
          vC = vec4(amb * 0.42 + vec3(dot(amb, vec3(0.333))) * 0.3 + uSunColor * uSunK * (0.4 + bk), al);
          vec2 dir = length(vv.xy) > 0.01 ? normalize(vv.xy) : vec2(0.0, 1.0);
          vS = vec4(dir.x, -dir.y, drop ? 1.0 : 0.0, fract(aD.x * 7.31 + aD.z * 13.7 + position.x));
        }`,
      fragmentShader: `
        uniform sampler2D uFbm; varying vec4 vC; varying vec4 vS;
        void main(){
          vec2 c = gl_PointCoord * 2.0 - 1.0; float a;
          if (vS.z > 0.5) { // goutte allongée dans le sens du mouvement
            float l = dot(c, vS.xy), w = dot(c, vec2(-vS.y, vS.x));
            a = smoothstep(1.0, 0.0, length(vec2(l * 1.15, w * 4.5)));
          } else {
            float r = length(c);
            float n = texture2D(uFbm, gl_PointCoord * 0.2 + vS.w * 7.0).r * 0.55 + texture2D(uFbm, gl_PointCoord * 0.75 + vS.w * 3.0).r * 0.45;
            a = smoothstep(1.0, 0.15, r) * smoothstep(0.3, 0.68, n + 0.2 * (1.0 - r));
          }
          a *= vC.a; if (a < 0.004) discard;
          gl_FragColor = vec4(vC.rgb * a, a);
        }`
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    const s = new THREE.Vector2();
    this.points.onBeforeRender = (r, sc, cam) => { r.getDrawingBufferSize(s); this.u.uPx.value = (s.y * cam.projectionMatrix.elements[5]) / 2; };
    scene.add(this.points);
  }

  one(x, y, z, vx, vy, vz, life, size, drop) {
    const i = this.cursor; this.cursor = (i + 1) % this.max;
    this.p.setXYZ(i, x, y, z); this.v.setXYZ(i, vx, vy, vz); this.d.setXYZW(i, this.time, life, size, drop);
    this.dirty = true;
  }

  // Couronne d'impact : gerbe circulaire + voile d'embruns. (vx, vz) = vitesse de ce qui frappe l'eau
  burst(x, y, z, radius, power, vx = 0, vz = 0, count = 40) {
    for (let n = 0; n < count; n++) {
      const a = Math.random() * 6.283, c = Math.cos(a), s = Math.sin(a), r = radius * (0.5 + 0.6 * Math.random());
      const drop = n % 5 < 3 ? 1 : 0, up = power * (0.35 + 0.65 * Math.random()), out = power * (0.15 + 0.35 * Math.random());
      this.one(x + c * r, y, z + s * r, c * out + vx * 0.5, up * (drop ? 1 : 1.25), s * out + vz * 0.5,
        drop ? 0.5 + up * 0.13 : 0.7 + 0.8 * Math.random(), drop ? 0.05 + 0.07 * Math.random() : radius * (0.45 + 0.5 * Math.random()), drop);
    }
  }

  // Lame projetée sur le côté de l'étrave. (sx, sz) = direction latérale
  sheet(x, y, z, sx, sz, dx, dz, speed, power, count) {
    for (let n = 0; n < count; n++) {
      const f = Math.random(), drop = Math.random() < 0.6 ? 1 : 0;
      const out = speed * (0.12 + 0.2 * Math.random()) * power, fwd = speed * (0.35 + 0.3 * Math.random());
      const up = speed * (0.1 + 0.2 * Math.random()) * power;
      this.one(x - dx * f * 1.6 + sx * f * 0.5, y, z - dz * f * 1.6 + sz * f * 0.5, sx * out + dx * fwd, up * (drop ? 1.1 : 1.5), sz * out + dz * fwd,
        drop ? 0.45 + 0.45 * Math.random() : 0.5 + 0.6 * Math.random(), drop ? 0.04 + 0.06 * Math.random() : 0.45 + 0.6 * power * Math.random(), drop);
    }
  }

  // Compatibilité avec l'ancien SplashParticles
  spawn(x, y, z, dirX, dirZ, count = 8, power = 1) { this.burst(x, y - 0.3, z, 1.1 * power, 4.5 * power, dirX * 6, dirZ * 6, count * 3); }

  update(dt) {
    this.time += dt; this.u.uNow.value = this.time;
    if (this.dirty) { this.p.needsUpdate = this.v.needsUpdate = this.d.needsUpdate = true; this.dirty = false; }
  }
}
