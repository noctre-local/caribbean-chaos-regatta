// Ciel dynamique : dôme dégradé, soleil, nuages low-poly, pluie et éclairs.
import * as THREE from 'three';
import { rand, lerp } from './config.js';
import { oceanTextures, SKY_GLSL } from './oceanTextures.js';

const PRESETS = {
  day:    { top: 0x2f9be8, horizon: 0xbfeef2, fog: 0xbfeef2, sun: 0xffffff, sunI: 2.4, hemiI: 0.9, cloud: 0xffffff },
  dawn:   { top: 0x5f9fd8, horizon: 0xffd9a8, fog: 0xf2cf9e, sun: 0xffe3b3, sunI: 2.0, hemiI: 0.85, cloud: 0xfff0dd },
  golden: { top: 0x5a4a9e, horizon: 0xffb36b, fog: 0xf2a65e, sun: 0xffb36b, sunI: 2.2, hemiI: 0.65, cloud: 0xffd9b0 },
  night:  { top: 0x060b26, horizon: 0x0e3a4a, fog: 0x0a2e3e, sun: 0x9fd8ff, sunI: 0.55, hemiI: 0.35, cloud: 0x22344d },
  rain:   { top: 0x7d9db3, horizon: 0xc3d9e2, fog: 0xa9c6d4, sun: 0xe8f0f2, sunI: 1.35, hemiI: 1.0, cloud: 0xa9bfce },
  storm:  { top: 0x24384c, horizon: 0x55708a, fog: 0x425b73, sun: 0x9db4cc, sunI: 0.85, hemiI: 0.7, cloud: 0x3d5266 }
};
const SUN_POS = {
  golden: new THREE.Vector3(-300, 55, -430),
  day: new THREE.Vector3(180, 260, -380),
  dawn: new THREE.Vector3(260, 80, -420),
  night: new THREE.Vector3(-140, 220, -420),
  rain: new THREE.Vector3(160, 180, -420),
  storm: new THREE.Vector3(160, 180, -420)
};
const SUN_GLOW = { golden: 0.85, day: 0.8, dawn: 0.9, night: 0.35, rain: 0.4, storm: 0.55 };
const SUN_DIR = {
  golden: [-0.55, 0.16, -0.82], day: [0.35, 0.72, -0.58], dawn: [0.55, 0.18, -0.8],
  night: [-0.3, 0.5, -0.8], rain: [0.3, 0.45, -0.75], storm: [0.25, 0.3, -0.85]
};
const CLOUD_K = { rain: 0.6, storm: 0.8, golden: 0.05, dawn: 0.05 };
const _tmpColor = new THREE.Color();
const _tmpVec = new THREE.Vector3();

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.mode = 'golden';
    this.rainIntensity = 0;
    this.lightning = 0;
    this.lightningTimer = rand(2, 6);
    this.onFlash = null; // callback DOM/audio posé par main.js

    // Dôme dégradé
    this.domeUniforms = {
      topColor: { value: new THREE.Color(0x5a4a9e) },
      horizonColor: { value: new THREE.Color(0xffb36b) },
      uSunDir: { value: new THREE.Vector3(-0.55, 0.16, -0.82).normalize() },
      uSunColor: { value: new THREE.Color(0xffb36b) },
      uSunGlow: { value: 1.25 },
      uCloud: { value: 0 },
      uTime: { value: 0 },
      uFbm: { value: oceanTextures().fbm }
    };
    const domeMat = new THREE.ShaderMaterial({
      uniforms: this.domeUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunGlow, uCloud, uTime; uniform sampler2D uFbm; varying vec3 vP;' +
        SKY_GLSL +
        'void main(){ gl_FragColor = vec4(ccrSky(normalize(vP), topColor, horizonColor, uSunColor, uSunDir, uSunGlow, uCloud, uFbm, uTime, 0.0), 1.0); }'
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(650, 24, 16), domeMat);
    dome.frustumCulled = false;
    this.group.add(dome);

    // Lumières
    this.hemi = new THREE.HemisphereLight(0xbfe3ff, 0x0b3b4d, 0.7);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffb36b, 2.2);
    this.sun.position.set(-60, 35, -80);
    scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    // Soleil visible (sphère émissive dans la direction de la lumière)
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(14, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd23e, fog: false })
    );
    this.sunMesh.position.set(-320, 90, -430);
    this.group.add(this.sunMesh);

    // Étoiles du dôme (visibles en mode Nuit / Cycle nocturne)
    const starCount = 800;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      let vx = rand(-1, 1), vy = rand(0.05, 1), vz = rand(-1, 1);
      const vl = Math.hypot(vx, vy, vz) || 1;
      starPos[i * 3] = (vx / vl) * 620;
      starPos[i * 3 + 1] = (vy / vl) * 620;
      starPos[i * 3 + 2] = (vz / vl) * 620;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const stars = new THREE.Points(starGeo, this.starMat);
    stars.frustumCulled = false;
    this.group.add(stars);

    // Nuages 3D éclairés par le soleil (matériau standard), dérivant dans le vent
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.95, emissive: 0x333333 });
    this.clouds = [];
    const sphereGeo = new THREE.SphereGeometry(1, 7, 6);
    for (let i = 0; i < 18; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let j = 0; j < puffs; j++) {
        const puff = new THREE.Mesh(sphereGeo, this.cloudMat);
        puff.position.set(j * rand(4, 8) - puffs * 3, rand(-1, 1), rand(-3, 3));
        puff.scale.set(rand(4, 8), rand(2.4, 4.2), rand(3.5, 6));
        cloud.add(puff);
      }
      cloud.position.set(rand(-260, 260), rand(34, 62), rand(-300, 200));
      cloud.visible = false; // remplacés par les nuages du dôme, reflétés dans la mer
      this.group.add(cloud);
      this.clouds.push(cloud);
    }

    // Pluie (points recyclés dans un volume autour du groupe)
    const rainCount = 900;
    this.rainGeo = new THREE.BufferGeometry();
    const rainPos = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 3] = rand(-70, 70);
      rainPos[i * 3 + 1] = rand(0, 55);
      rainPos[i * 3 + 2] = rand(-90, 60);
    }
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    // Traits de pluie fins (sans texture, WebGL dessine des carrés)
    const rc = document.createElement('canvas');
    rc.width = rc.height = 64;
    const rx = rc.getContext('2d');
    const rg = rx.createLinearGradient(0, 2, 0, 62);
    rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.6, 'rgba(255,255,255,0.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    rx.strokeStyle = rg; rx.lineWidth = 2; rx.beginPath(); rx.moveTo(28, 2); rx.lineTo(35, 62); rx.stroke();
    this.rainMat = new THREE.PointsMaterial({ color: 0xc4dcf0, size: 2.6, map: new THREE.CanvasTexture(rc), transparent: true, opacity: 0, depthWrite: false });
    this.rain = new THREE.Points(this.rainGeo, this.rainMat);
    this.rain.frustumCulled = false;
    this.group.add(this.rain);

    // Rubans de vent translucides filant dans le ciel dans le sens du vent
    this.streakGroup = new THREE.Group();
    this.streakMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const streakGeo = new THREE.PlaneGeometry(7, 0.35); // rubans verticaux, visibles depuis la caméra de poursuite
    this.streaks = [];
    for (let i = 0; i < 36; i++) {
      const streak = new THREE.Mesh(streakGeo, this.streakMat);
      streak.position.set(rand(-130, 130), rand(4, 17), rand(-130, 130));
      this.streakGroup.add(streak);
      this.streaks.push(streak);
    }
    this.streakGroup.visible = false; // rubans de vent masqués : ils se lisaient comme des barres blanches
    this.group.add(this.streakGroup);

    scene.fog = new THREE.Fog(0xf2a65e, 90, 430);
    this.setMode('golden', 0);
  }

  setMode(mode, rain) {
    this.mode = mode;
    this.rainIntensity = rain;
    const p = PRESETS[mode] || PRESETS.golden;
    this.domeUniforms.topColor.value.setHex(p.top);
    this.domeUniforms.horizonColor.value.setHex(p.horizon);
    if (this.scene.fog) this.scene.fog.color.setHex(p.fog);
    this.sun.color.setHex(p.sun);
    this.sunI = p.sunI;
    this.hemiI = p.hemiI;
    this.sun.intensity = p.sunI;
    this.hemi.intensity = p.hemiI;
    this.cloudMat.color.setHex(p.cloud);
    this.cloudMat.emissive.setHex(p.cloud);
    this.cloudMat.emissiveIntensity = 0.28;
    this.rainMat.opacity = rain * 0.75;
    // Halo solaire dans le dôme + soleil HDR pour le bloom
    const sc = SUN_DIR[mode] || SUN_DIR.golden;
    this.domeUniforms.uSunDir.value.set(sc[0], sc[1], sc[2]).normalize();
    this.domeUniforms.uSunColor.value.setHex(p.sun);
    this.domeUniforms.uSunGlow.value = SUN_GLOW[mode] ?? 0.5;
    this.domeUniforms.uCloud.value = CLOUD_K[mode] ?? 0;
    this.sunMesh.material.color.setHex(p.sun).multiplyScalar(mode === 'golden' ? 1.35 : 1.1);
    this.sunMesh.visible = mode !== 'storm';
    this.sunMesh.position.copy(SUN_POS[mode] || SUN_POS.golden);
    this.sun.position.copy(this.sunMesh.position).multiplyScalar(0.3);
    if (this.starMat) this.starMat.opacity = mode === 'night' ? 0.95 : 0;
  }

  // Interpolation fluide entre deux ambiances (Cycle Dynamique) : couleurs, soleil, pluie
  setBlend(modeA, rainA, modeB, rainB, k) {
    const pa = PRESETS[modeA] || PRESETS.golden;
    const pb = PRESETS[modeB] || PRESETS.golden;
    this.mode = k < 0.5 ? modeA : modeB;
    this.rainIntensity = rainA + (rainB - rainA) * k;
    const lc = (h1, h2, out) => out.setHex(h1).lerp(_tmpColor.setHex(h2), k);
    lc(pa.top, pb.top, this.domeUniforms.topColor.value);
    lc(pa.horizon, pb.horizon, this.domeUniforms.horizonColor.value);
    if (this.scene.fog) lc(pa.fog, pb.fog, this.scene.fog.color);
    lc(pa.sun, pb.sun, this.sun.color);
    this.sunI = lerp(pa.sunI, pb.sunI, k);
    this.hemiI = lerp(pa.hemiI, pb.hemiI, k);
    this.sun.intensity = this.sunI;
    this.hemi.intensity = this.hemiI;
    lc(pa.cloud, pb.cloud, this.cloudMat.color);
    this.cloudMat.emissive.copy(this.cloudMat.color);
    this.cloudMat.emissiveIntensity = 0.28;
    this.rainMat.opacity = this.rainIntensity * 0.75;
    const da = SUN_DIR[modeA] || SUN_DIR.golden;
    const db = SUN_DIR[modeB] || SUN_DIR.golden;
    this.domeUniforms.uSunDir.value.set(
      lerp(da[0], db[0], k), lerp(da[1], db[1], k), lerp(da[2], db[2], k)
    ).normalize();
    this.domeUniforms.uSunColor.value.copy(this.sun.color);
    this.domeUniforms.uSunGlow.value = lerp(SUN_GLOW[modeA] ?? 0.5, SUN_GLOW[modeB] ?? 0.5, k);
    this.domeUniforms.uCloud.value = lerp(CLOUD_K[modeA] ?? 0, CLOUD_K[modeB] ?? 0, k);
    const hdrA = modeA === 'golden' ? 1.35 : 1.1;
    const hdrB = modeB === 'golden' ? 1.35 : 1.1;
    this.sunMesh.material.color.copy(this.sun.color).multiplyScalar(lerp(hdrA, hdrB, k));
    this.sunMesh.visible = this.mode !== 'storm';
    this.sunMesh.position.lerpVectors(SUN_POS[modeA] || SUN_POS.golden, SUN_POS[modeB] || SUN_POS.golden, k);
    this.sun.position.copy(this.sunMesh.position).multiplyScalar(0.3);
    if (this.starMat) {
      const nightW = (modeA === 'night' ? 1 - k : 0) + (modeB === 'night' ? k : 0);
      this.starMat.opacity = nightW * 0.95;
    }
  }

  update(dt, playerPos, windYaw = 0, windSpeedNorm = 0.5) {
    this.group.position.set(playerPos.x, 0, playerPos.z);
    this.domeUniforms.uTime.value += dt;
    this.sunTarget.position.set(playerPos.x, 0, playerPos.z);
    this.sun.position.set(playerPos.x + this.sunMesh.position.x * 0.3, this.sunMesh.position.y * 0.4, playerPos.z + this.sunMesh.position.z * 0.3);

    // Nuages dérivant dans le sens du vent (bouclage dans le volume du ciel)
    const wdx = Math.sin(windYaw);
    const wdz = -Math.cos(windYaw);
    for (const cloud of this.clouds) {
      cloud.position.x += wdx * dt * 2.2;
      cloud.position.z += wdz * dt * 2.2;
      if (cloud.position.x > 300) cloud.position.x -= 600;
      if (cloud.position.x < -300) cloud.position.x += 600;
      if (cloud.position.z > 300) cloud.position.z -= 600;
      if (cloud.position.z < -300) cloud.position.z += 600;
    }

    // Rubans de vent : orientés + filant dans la direction du souffle
    this.streakGroup.rotation.y = Math.PI / 2 - windYaw;
    this.streakMat.opacity = Math.min(0.3, 0.04 + windSpeedNorm * 0.16);
    const streakSpeed = 5 + windSpeedNorm * 11;
    for (const streak of this.streaks) {
      streak.position.x += streakSpeed * dt;
      if (streak.position.x > 135) {
        streak.position.x = -135;
        streak.position.y = rand(4, 17);
        streak.position.z = rand(-130, 130);
      }
    }

    // Pluie qui retombe
    if (this.rainIntensity > 0) {
      const arr = this.rainGeo.attributes.position.array;
      const speed = 42 * (0.5 + this.rainIntensity);
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= speed * dt;
        arr[i] += dt * 6; // vent latéral
        if (arr[i + 1] < 0) { arr[i + 1] = rand(40, 55); arr[i] = rand(-70, 70); }
        if (arr[i] > 75) arr[i] = -70;
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    }

    // Éclairs en tempête
    this.lightningTimer -= dt;
    if (this.lightningTimer <= 0 && this.mode === 'storm') {
      this.lightning = 1;
      this.lightningTimer = rand(3, 9);
      if (this.onFlash) this.onFlash();
    }
    if (this.lightning > 0.01) {
      this.lightning *= Math.pow(0.001, dt * 3);
      this.hemi.intensity = this.hemiI + this.lightning * 2.4;
      this.sun.intensity = this.sunI + this.lightning * 2;
    } else {
      this.hemi.intensity = this.hemiI;
      this.sun.intensity = this.sunI;
    }
    return this.lightning;
  }
}
