// Carte d'écume : une texture ancrée dans le monde, centrée sur le bateau, où tout ce qui touche
// l'eau laisse une trace (coque, étrave, dauphins, Kraken, bouées). La mer la lit une seule fois par pixel.
//   R = écume de surface · G = bourrelet d'eau (vague d'étrave, ronds) · B = eau brassée, pleine de bulles
import * as THREE from 'three';
import { oceanTextures } from './oceanTextures.js';

export const FOAM_SIZE = 128; // mètres couverts ; la carte se répète, les bords sont effacés en avançant
const MAX = 220;

export class FoamMap {
  constructor(res = 512) {
    this.target = new THREE.WebGLRenderTarget(res, res, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
    });
    this.fresh = true;
    this.center = new THREE.Vector2();
    this.prev = new THREE.Vector2();
    this.packets = []; // vagues d'étrave et ronds qui s'écartent
    this.count = 0;
    this.camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);

    // Passe 1 : tout s'estompe, et ce qui sort du cadre est effacé
    this.fadeU = { uFade: { value: new THREE.Vector3(1, 1, 1) }, uC: { value: this.center }, uP: { value: this.prev } };
    this.fadeScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.fadeU, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform vec3 uFade; uniform vec2 uC, uP; varying vec2 v;
        vec2 near(vec2 c) { return c + mod(v * ${FOAM_SIZE}.0 - c + ${FOAM_SIZE / 2}.0, ${FOAM_SIZE}.0) - ${FOAM_SIZE / 2}.0; }
        void main(){ float same = step(length(near(uC) - near(uP)), 1.0); gl_FragColor = vec4(uFade * same, 1.0); }`
    }));
    quad.frustumCulled = false;
    this.fadeScene.add(quad);

    // Passe 2 : empreintes (disques et anneaux), en gardant toujours la plus forte
    const base = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // x, z, rayon, anneau
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); // écume, bourrelet, bulles
    this.a.setUsage(THREE.DynamicDrawUsage); this.b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aA', this.a); geo.setAttribute('aB', this.b);
    this.stampU = { uFbm: { value: oceanTextures().fbm }, uTime: { value: 0 } };
    const stamps = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.stampU, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec4 aA; attribute vec3 aB; varying vec2 v; varying vec2 vW; varying vec3 vB; varying float vR;
        void main(){ v = position.xy; vB = aB; vR = aA.w; vec2 p = aA.xy + position.xy * aA.z; vW = p;
          gl_Position = vec4(p / ${FOAM_SIZE}.0 * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D uFbm; uniform float uTime; varying vec2 v; varying vec2 vW; varying vec3 vB; varying float vR;
        void main(){
          float n = texture2D(uFbm, vW / 16.0 + uTime * 0.01).r * 0.6 + texture2D(uFbm, vW / 5.0).r * 0.4;
          float d = length(v) + (n - 0.5) * 0.3;
          float disc = smoothstep(1.0, 0.25, d);
          float ring = smoothstep(vR, 0.0, abs(d - (0.96 - vR)));
          float k = vR > 0.0 ? ring : disc;
          gl_FragColor = vec4(vB.r * k * (0.65 + 0.7 * n), vB.g * k, vB.b * smoothstep(1.0, 0.1, length(v)), 1.0);
        }`
    }));
    stamps.frustumCulled = false;
    this.stampGeo = geo;
    this.stampScene = new THREE.Scene();
    this.stampScene.add(stamps);
  }

  // Empreinte immédiate. ring : 0 = disque plein, sinon épaisseur relative de l'anneau
  stamp(x, z, r, foam, ridge = 0, bubbles = foam, ring = 0) {
    if (Math.abs(x - this.center.x) > FOAM_SIZE / 2 - r - 2 || Math.abs(z - this.center.y) > FOAM_SIZE / 2 - r - 2) return;
    const S = FOAM_SIZE, ux = ((x % S) + S) % S, uz = ((z % S) + S) % S;
    const xs = ux < r ? [ux, ux + S] : ux > S - r ? [ux, ux - S] : [ux];
    const zs = uz < r ? [uz, uz + S] : uz > S - r ? [uz, uz - S] : [uz];
    for (const a of xs) for (const b of zs) {
      if (this.count >= MAX) return;
      this.a.setXYZW(this.count, a, b, r, ring);
      this.b.setXYZ(this.count, foam, ridge, bubbles);
      this.count++;
    }
  }

  // Lame d'eau qui s'écarte de la coque
  bowWave(x, z, vx, vz, power) {
    if (this.packets.length < 110) this.packets.push({ x, z, vx, vz, power, age: 0, life: 2.4, ring: false });
  }

  // Rond dans l'eau, avec une flaque d'écume au centre
  ripple(x, z, size, power) {
    this.stamp(x, z, size * 0.75, power, 0.2, power);
    if (this.packets.length < 130) this.packets.push({ x, z, vx: 0, vz: 0, power, age: 0, life: 1.8, ring: true, size });
  }

  clear() { this.packets.length = 0; this.fresh = true; }

  render(renderer, dt, t, cx, cz) {
    if (Math.hypot(cx - this.center.x, cz - this.center.y) > 50) this.fresh = true;
    this.prev.copy(this.center);
    this.center.set(cx, cz);
    if (dt > 0) for (let i = this.packets.length - 1; i >= 0; i--) {
      const p = this.packets[i];
      p.age += dt;
      if (p.age >= p.life) { this.packets.splice(i, 1); continue; }
      const f = 1 - p.age / p.life;
      if (p.ring) {
        const r = p.size * (0.6 + 1.9 * Math.sqrt(p.age / p.life));
        this.stamp(p.x, p.z, r, 0.6 * p.power * f * f, 0.9 * p.power * f, 0, 0.3 - 0.14 * (1 - f));
      } else {
        const drag = Math.exp(-dt * 0.75);
        p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= drag; p.vz *= drag;
        this.stamp(p.x, p.z, 0.75 + p.age * 0.45, 0.82 * p.power * f, 0.85 * p.power * f, 0.35 * p.power * f);
      }
    }
    this.fadeU.uFade.value.set(Math.exp(-dt * 0.3), Math.exp(-dt * 2.4), Math.exp(-dt * 0.2));
    this.stampU.uTime.value = t;
    this.stampGeo.instanceCount = this.count;
    this.a.needsUpdate = this.b.needsUpdate = true;

    const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.setRenderTarget(this.target);
    renderer.autoClear = false;
    if (this.fresh) {
      const col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha();
      renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false); renderer.setClearColor(col, al);
      this.fresh = false;
    } else renderer.render(this.fadeScene, this.camera);
    if (this.count) renderer.render(this.stampScene, this.camera);
    renderer.autoClear = auto;
    renderer.setRenderTarget(old);
    this.count = 0;
  }
}
