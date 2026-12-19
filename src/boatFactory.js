// Fabrique de navires : modèles GLB (assets/models/) avec AnimationMixer,
// et fallback procédural low-poly si le fichier .glb est absent.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BOATS } from './config.js';

const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.08, flatShading: true, ...opts });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 10) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
// Voile triangulaire dans le plan YZ (mât en Y, extension vers l'arrière +Z ou l'avant -Z)
function triangleSail(width, height, mat, dir = 1) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, height);
  shape.lineTo(dir * width, height * 0.12);
  shape.lineTo(0, 0);
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateY(-Math.PI / 2); // X -> +Z (ou -Z si dir = -1 via largeur négative)
  const mesh = new THREE.Mesh(geo, mat);
  mesh.material.side = THREE.DoubleSide;
  if (mesh.material.emissive && mesh.material.color) {
    mesh.material.emissive.copy(mesh.material.color).multiplyScalar(0.18);
  }
  return mesh;
}

// Grand-voile swingée autour du mât (boom au largue) : visible depuis la caméra de poursuite.
function swungSail(sail, x, y, z, angle = -0.55) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  pivot.rotation.y = angle;
  pivot.add(sail);
  return pivot;
}

// Coque de bateau classique (proue vers -Z)
function classicHull(cfg) {
  const g = new THREE.Group();
  const hullMat = std(cfg.color);
  const deckMat = std(cfg.deck);
  const hull = box(3.2, 1.5, 6.4, hullMat, 0, 0.75, 0.3);
  g.add(hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.6, 4), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1, 1, 0.55);
  bow.position.set(0, 0.75, -3.6);
  g.add(bow);
  const sternWedge = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.4, 4), hullMat);
  sternWedge.rotation.x = Math.PI / 2;
  sternWedge.rotation.y = Math.PI / 4;
  sternWedge.scale.set(1, 1, 0.55);
  sternWedge.position.set(0, 0.75, 4.1);
  g.add(sternWedge);
  g.add(box(2.8, 0.35, 6, deckMat, 0, 1.6, 0.2));           // pont
  g.add(box(2.4, 1.1, 1.4, hullMat, 0, 2.1, 2.6));          // château arrière
  g.add(box(2.4, 0.25, 1.6, deckMat, 0, 2.75, 2.6));
  return g;
}

function buildPearl(cfg) {
  const g = new THREE.Group();
  g.add(classicHull(cfg));
  const dark = std(0x14141a), gold = std(cfg.accent, { emissive: 0x554400 });
  g.add(cyl(0.14, 0.2, 6.4, dark, 0, 4.6, -0.4));           // grand mât
  g.add(cyl(0.1, 0.14, 4.4, dark, 0, 3.8, -2.7));           // mât de misaine
  const sailMat = std(cfg.sail);
  const main = triangleSail(3.4, 5.2, sailMat, 1); g.add(swungSail(main, 0, 1.9, -0.4));
  const fore = triangleSail(1.9, 3.6, sailMat, 1); fore.position.set(0, 1.9, -2.7); g.add(fore);
  const flag = box(0.85, 0.35, 0.05, std(0x111111), -0.45, 7.45, -0.4); g.add(flag);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), std(0xf2ead8));
  skull.position.set(0, 2.9, 3.25); skull.scale.set(1, 1.15, 0.5); g.add(skull);
  for (const s of [-1, 1]) {                                 // boulets / canons
    for (let i = 0; i < 3; i++) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), dark);
      ball.position.set(s * 1.85, 1.15, -1.4 + i * 1.5); g.add(ball);
    }
    const cannon = cyl(0.13, 0.17, 1.1, gold, s * 1.8, 1.5, 0.2);
    cannon.rotation.z = s * Math.PI / 2.3; g.add(cannon);
  }
  g.add(box(0.5, 1.6, 0.18, gold, -1.2, 2.2, -3.9));        // figure de proue dorée
  return g;
}

function buildDutchman(cfg) {
  const g = new THREE.Group();
  g.add(classicHull(cfg));
  const wood = std(0x2a3d33), ghost = std(cfg.sail, { emissive: 0x1d5c43, transparent: true, opacity: 0.92 });
  g.add(cyl(0.15, 0.22, 6.8, wood, 0, 4.8, -0.3));
  g.add(cyl(0.1, 0.15, 4.6, wood, 0, 4, -2.8));
  const main = triangleSail(3.6, 5.4, ghost, 1); g.add(swungSail(main, 0, 2, -0.3, -0.7));
  const fore = triangleSail(2, 3.8, ghost, 1); fore.position.set(0, 2, -2.8); g.add(fore);
  for (const s of [-1, 1]) {                                 // voiles déchirées latérales
    const side = triangleSail(2.2, 3.2, ghost, 1);
    side.position.set(s * 0.4, 1.8, -0.3); side.rotation.y = s * 0.5; g.add(side);
  }
  const lanternMat = std(0x7dffce, { emissive: 0x2effa8, emissiveIntensity: 1.6 });
  for (let i = 0; i < 3; i++) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), lanternMat);
    lamp.position.set(0, 2.6, -1.8 + i * 1.8); g.add(lamp);
  }
  const prow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 6), ghost); // proue spectrale
  prow.rotation.x = -Math.PI / 2.4; prow.position.set(0, 1.9, -4.2); g.add(prow);
  g.add(box(1.15, 0.5, 0.06, std(0x0d2b1e), -0.57, 8, -0.3)); // pavillon fantôme
  return g;
}

// Voilier de course moderne : coque élancée sombre, grande voile triangulaire blanche.
function buildPenDuick(cfg) {
  const g = new THREE.Group();
  const hullMat = std(cfg.color, { roughness: 0.35, metalness: 0.25 });
  const deckMat = std(cfg.deck, { roughness: 0.4 });
  const sailMat = std(cfg.sail, { roughness: 0.85 });
  const accentMat = std(cfg.accent, { roughness: 0.5 });

  // Coque élancée : étrave effilée avant (-Z), poupe fine arrière (+Z)
  g.add(box(1.7, 0.85, 7.6, hullMat, 0, 0.55, 0.4));
  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.2, 4), hullMat);
  bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4;
  bow.scale.set(1, 1, 0.42);
  bow.position.set(0, 0.55, -4.4);
  g.add(bow);
  const stern = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2.2, 4), hullMat);
  stern.rotation.x = Math.PI / 2; stern.rotation.y = Math.PI / 4;
  stern.scale.set(1, 1, 0.42);
  stern.position.set(0, 0.6, 5);
  g.add(stern);
  g.add(box(1.55, 0.22, 7.4, deckMat, 0, 1.05, 0.4));       // pont clair
  g.add(box(1.2, 0.55, 2.4, deckMat, 0, 1.35, 1.4));        // cockpit / rouf

  // Dérive + gouvernail (signature des voiliers de course)
  const fin = box(0.14, 1.7, 1.1, accentMat, 0, -0.55, 0.2); g.add(fin);
  g.add(box(0.12, 1.1, 0.7, hullMat, 0, -0.15, 4.6));

  // Grand mât haut + bôme
  const mast = cyl(0.09, 0.13, 8.2, std(0x222222, { metalness: 0.5, roughness: 0.35 }), 0, 5.1, -0.6);
  g.add(mast);
  const boom = cyl(0.07, 0.09, 3.6, std(0x222222, { metalness: 0.5 }), 0, 2.05, 1.1);
  boom.rotation.x = Math.PI / 2; g.add(boom);

  // Grande voile blanche triangulaire (grand-mât vers l'arrière), boom bordé au largue
  const main = triangleSail(3.6, 6.4, sailMat, 1);
  const mainPivot = swungSail(main, 0, 2.05, -0.6, -0.5);
  // Bandeau rouge sur la grand-voile (insigne de course), solidaire de la voile
  const band = box(0.06, 0.7, 2.6, accentMat, 0, 1.35, 1.3);
  band.rotation.x = 0.62; mainPivot.add(band);
  g.add(mainPivot);
  // Génois / foc avant (vers la proue)
  const jib = triangleSail(2.9, 5.6, sailMat, -1);
  jib.position.set(0, 1.9, -0.6);
  g.add(jib);
  // Flamme de tête de mât rouge
  g.add(box(0.95, 0.28, 0.05, accentMat, -0.48, 9.05, -0.6));
  return g;
}

function buildTiki(cfg) {
  const g = new THREE.Group();
  const wood = std(cfg.deck), darkWood = std(cfg.color);
  for (let i = 0; i < 5; i++) {                              // rondins du radeau
    const log = cyl(0.42, 0.42, 6.4, i % 2 ? wood : darkWood, -1.6 + i * 0.8, 0.5, 0.3);
    log.rotation.x = Math.PI / 2; g.add(log);
  }
  const mast = cyl(0.13, 0.18, 4.6, darkWood, 0, 2.9, -0.6); g.add(mast);
  const sail = triangleSail(2.6, 3.4, std(cfg.sail), 1); g.add(swungSail(sail, 0, 1.5, -0.6, -0.65));
  // Totem tiki à la proue
  const totem = cyl(0.5, 0.62, 2.4, darkWood, 0, 1.8, -3.2); g.add(totem);
  const faceMat = std(0x2b1608);
  g.add(box(0.62, 0.3, 0.2, faceMat, 0, 2.25, -3.85));
  g.add(box(0.5, 0.35, 0.2, std(cfg.accent), 0, 1.55, -3.85));
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 6), std(0x2e9e4f));
  crest.position.set(0, 3.4, -3.2); g.add(crest);
  for (const s of [-1, 1]) {                                 // feuilles latérales
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.6, 5), std(0x37b24d));
    leaf.rotation.z = s * 1.1; leaf.position.set(s * 1.5, 1.2, -2.4); g.add(leaf);
  }
  const drum = cyl(0.55, 0.55, 0.9, std(cfg.accent), 0, 1.4, 2.4); g.add(drum);
  return g;
}

// Voilier de régate moderne du skipper Tonio : carbone noir, liseré orange vif,
// mât très haut, voiles noires profilées, foils latéraux et bout-dehors.
function buildTonnerre(cfg) {
  const g = new THREE.Group();
  const carbon = std(cfg.color, { roughness: 0.3, metalness: 0.45 });
  const deckMat = std(cfg.deck, { roughness: 0.4, metalness: 0.2 });
  const sailMat = std(cfg.sail, { roughness: 0.55, metalness: 0.15 });
  const accentMat = std(cfg.accent, { roughness: 0.45, emissive: 0x441a00 });

  // Coque carbone élancée et étroite, proue fine (-Z), poupe effilée (+Z)
  g.add(box(1.5, 0.8, 7.8, carbon, 0, 0.55, 0.4));
  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.75, 3.4, 4), carbon);
  bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4;
  bow.scale.set(1, 1, 0.4);
  bow.position.set(0, 0.55, -4.5);
  g.add(bow);
  const stern = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.4, 4), carbon);
  stern.rotation.x = Math.PI / 2; stern.rotation.y = Math.PI / 4;
  stern.scale.set(1, 1, 0.4);
  stern.position.set(0, 0.6, 5.1);
  g.add(stern);
  // Liseré orange vif le long de la coque
  for (const s of [-1, 1]) g.add(box(0.08, 0.22, 7.4, accentMat, s * 0.78, 0.72, 0.4));
  g.add(box(1.35, 0.2, 7.6, deckMat, 0, 1.02, 0.4));        // pont carbone
  g.add(box(1.05, 0.5, 2.2, carbon, 0, 1.3, 1.5));          // cockpit bas

  // Foils latéraux (ailes hydrofoil) à pointes orange
  for (const s of [-1, 1]) {
    const foil = box(2.4, 0.12, 0.65, carbon, s * 1.7, 0.25, 0.6);
    foil.rotation.z = s * -0.18;
    g.add(foil);
    g.add(box(0.5, 0.16, 0.68, accentMat, s * 2.75, 0.05, 0.6));
  }
  // Dérive carbone + double gouvernail
  g.add(box(0.13, 1.9, 1.1, carbon, 0, -0.6, 0.1));
  g.add(box(0.13, 0.4, 1.1, accentMat, 0, -1.45, 0.1));
  for (const s of [-1, 1]) g.add(box(0.12, 1.2, 0.6, carbon, s * 0.55, -0.2, 4.8));

  // Bout-dehors orange à la proue
  const bowsprit = cyl(0.06, 0.09, 2.6, accentMat, 0, 0.75, -5.4);
  bowsprit.rotation.x = Math.PI / 2.25;
  g.add(bowsprit);

  // Mât très haut + bôme carbone
  g.add(cyl(0.08, 0.12, 9.2, carbon, 0, 5.6, -0.7));
  const boom = cyl(0.06, 0.09, 3.8, carbon, 0, 2.1, 1.15);
  boom.rotation.x = Math.PI / 2; g.add(boom);

  // Grand-voile noire profilée avec bandeau orange, boom au largue
  const main = triangleSail(3.8, 7.0, sailMat, 1);
  const mainPivot = swungSail(main, 0, 2.1, -0.7, -0.55);
  const band = box(0.07, 0.8, 2.9, accentMat, 0, 1.8, 1.45);
  band.rotation.x = 0.64; mainPivot.add(band);
  g.add(mainPivot);
  // Foc / génois noir vers l'avant
  const jib = triangleSail(3.1, 6.0, sailMat, -1);
  jib.position.set(0, 1.95, -0.7);
  g.add(jib);
  // Flamme orange de tête de mât
  g.add(box(1.1, 0.3, 0.05, accentMat, -0.55, 10.05, -0.7));
  return g;
}

const BUILDERS = { pearl: buildPearl, dutchman: buildDutchman, penduick: buildPenDuick, tiki: buildTiki, tonnerre: buildTonnerre };

export function createProceduralBoat(cfg) {
  const builder = BUILDERS[cfg.shape] || buildPearl;
  const group = builder(cfg);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return group;
}

// Filtre de sécurité : masque tout résidu plat resté sous la ligne de flottaison
// (triangles entièrement sous y < minY + 0.08, ex. socle Meshy sous la coque).
function stripBaseResidue(root) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.geometry.attributes.position) return;
    const geo = obj.geometry;
    const pos = geo.attributes.position;
    let minY = Infinity;
    for (let i = 1; i < pos.array.length; i += 3) {
      if (pos.array[i] < minY) minY = pos.array[i];
    }
    if (!Number.isFinite(minY)) return;
    const threshold = minY + 0.08;
    if (geo.index) {
      const idx = geo.index.array;
      const kept = [];
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const a = idx[i], b = idx[i + 1], c = idx[i + 2];
        const below = pos.getY(a) < threshold && pos.getY(b) < threshold && pos.getY(c) < threshold;
        if (!below) kept.push(a, b, c);
      }
      if (kept.length !== idx.length) geo.setIndex(kept);
    } else {
      // Géométrie non indexée : filtrer chaque triplet de sommets sur tous les attributs
      const vertCount = pos.count;
      const keepVert = new Uint8Array(vertCount);
      for (let v = 0; v < vertCount; v += 3) {
        const below = pos.getY(v) < threshold && pos.getY(v + 1) < threshold && pos.getY(v + 2) < threshold;
        if (!below) { keepVert[v] = keepVert[v + 1] = keepVert[v + 2] = 1; }
      }
      for (const name of Object.keys(geo.attributes)) {
        const attr = geo.attributes[name];
        const itemSize = attr.itemSize;
        const out = new Float32Array(attr.array.length);
        let w = 0;
        for (let v = 0; v < vertCount; v++) {
          if (!keepVert[v]) continue;
          for (let k = 0; k < itemSize; k++) out[w++] = attr.array[v * itemSize + k];
        }
        geo.setAttribute(name, new THREE.BufferAttribute(out.slice(0, w), itemSize));
      }
    }
  });
}

// Charge le .glb attendu ; oriente la proue vers l'avant (-Z, cfg.glbYaw),
// filtre le socle, normalise (longueur horizontale ~9 unités dans le jeu,
// centrée X/Z, base à Y=0) et branche l'AnimationMixer.
// En cas d'échec (fichier absent), retourne le modèle procédural.
export async function createBoat(id) {
  const cfg = BOATS[id] || BOATS.pearl;
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(`assets/models/${cfg.model}`);
    const model = gltf.scene;

    stripBaseResidue(model);
    enhanceMaterials(model);
    model.rotation.y = cfg.glbYaw || 0;

    const wrapper = new THREE.Group();
    wrapper.add(model);
    wrapper.updateMatrixWorld(true);
    const bbox = new THREE.Box3().setFromObject(wrapper);
    const size = new THREE.Vector3();
    bbox.getSize(size);
    // Échelle uniforme basée sur l'empreinte horizontale (longueur du bateau),
    // pour une taille en jeu cohérente entre les 5 navires.
    const horiz = Math.max(size.x, size.z) || 1;
    wrapper.scale.setScalar(9 / horiz);
    wrapper.updateMatrixWorld(true);
    const bbox2 = new THREE.Box3().setFromObject(wrapper);
    const center = new THREE.Vector3();
    bbox2.getCenter(center);
    wrapper.position.x -= center.x;
    wrapper.position.z -= center.z;
    wrapper.position.y -= bbox2.min.y;

    // Animation procédurale des voiles (Idle + Boost), sans rig/squelette
    const sailAnim = prepareSailAnimation(model);
    if (sailAnim) wrapper.userData.sailAnimator = sailAnim;

    if (gltf.animations && gltf.animations.length) {
      const mixer = new THREE.AnimationMixer(model);
      const clip = gltf.animations.find((a) => /idle|sail|voile/i.test(a.name)) || gltf.animations[0];
      mixer.clipAction(clip).play();
      wrapper.userData.mixer = mixer;
    }
    return wrapper;
  } catch (err) {
    return createProceduralBoat(cfg);
  }
}

export function updateBoatAnimations(boatGroup, dt) {
  const mixer = boatGroup && boatGroup.userData && boatGroup.userData.mixer;
  if (mixer) mixer.update(dt);
}

// ---------- Animation procédurale des voiles GLB (sans rig) ----------
// Idle : ondulation sinusoïdale sur l'axe Z local, proportionnelle à la hauteur
// (y > 1.1 unités locales = au-dessus du pont) et à la vitesse du vent réel.
// Boost : gonflement amplifié vers l'avant (proue Meshy en -X local, cf. glbYaw)
// + ventre latéral Z, voiles tendues à bloc sous Turbo Rhum.
export function prepareSailAnimation(root) {
  const meshes = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.geometry.attributes.position) return;
    const posAttr = obj.geometry.attributes.position;
    const base = new Float32Array(posAttr.array);
    const weights = new Float32Array(posAttr.count);
    let any = false;
    for (let v = 0; v < posAttr.count; v++) {
      const y = base[v * 3 + 1];
      if (y > 1.1) {
        const f = THREE.MathUtils.clamp((y - 1.1) / 1.8, 0, 1);
        weights[v] = Math.pow(f, 1.3);
        if (weights[v] > 0) any = true;
      }
    }
    if (!any) return;
    obj.geometry.computeBoundingSphere();
    if (obj.geometry.boundingSphere) {
      obj.geometry.boundingSphere.radius = obj.geometry.boundingSphere.radius * 1.2 + 0.5;
    }
    meshes.push({ posAttr, base, weights });
  });
  return meshes.length ? { meshes, boostBlend: 0, phase: 0 } : null;
}

export function updateSailAnimation(root, time, windNorm = 0.6, isTurbo = false, dt = 0.016, luff = 0) {
  const anim = root && root.userData && root.userData.sailAnimator;
  if (!anim) return;
  anim.boostBlend += ((isTurbo ? 1 : 0) - anim.boostBlend) * Math.min(1, dt * 4);
  const boost = anim.boostBlend;
  const wind = THREE.MathUtils.clamp(windNorm, 0, 2);
  const luffF = THREE.MathUtils.clamp(luff, 0, 1);
  // Phase accumulée : la fréquence s'accélère en Boost (et faseyement rapide face au vent) sans saut.
  anim.phase += dt * (2.2 + wind * 0.5 + boost * 3.0 + luffF * 16);
  const idleAmp = (0.016 + wind * 0.028) * (1 + boost * 0.8) * (1 + luffF * 2.2);
  const forwardBulge = 0.18 * boost; // gonflement vers l'avant (proue en -X local Meshy)
  const sideBulge = 0.05 * boost;    // ventre latéral sur Z local, amplifié en Boost
  for (const m of anim.meshes) {
    const arr = m.posAttr.array;
    const base = m.base;
    const wts = m.weights;
    for (let v = 0; v < m.posAttr.count; v++) {
      const w = wts[v];
      if (w === 0) continue;
      const i = v * 3;
      const bx = base[i], by = base[i + 1], bz = base[i + 2];
      const phase = anim.phase - by * 1.9 + bx * 0.8;
      const idle = (Math.sin(phase) + Math.sin(phase * 2.17 + 1.3) * 0.35) * idleAmp * w;
      arr[i] = bx - forwardBulge * w;
      arr[i + 2] = bz + idle - sideBulge * w;
    }
    m.posAttr.needsUpdate = true;
  }
}

// ---------- Correctif PBR des GLB Meshy : vraies couleurs des textures ----------
// Les exports Meshy ont souvent un metalness trop élevé : sous la lumière dorée,
// les diffuseurs paraissent marrons/sombres (sirène rose/turquoise terne,
// dauphins gris-bleu boueux). On borne metalness à 0.25 et roughness à >= 0.45
// sur TOUS les matériaux .glb (bateaux, sirènes, dauphins, îles, tonneaux,
// bouteilles) pour révéler les textures originales avec éclat. La carte
// d'environnement (scene.environment, PMREM/RoomEnvironment) fait le reste.
export function fixGLBPBRMaterials(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((mat) => {
      if (!mat.isMeshStandardMaterial) return;
      mat.metalness = Math.min(mat.metalness ?? 0, 0.25);
      mat.roughness = Math.max(mat.roughness ?? 0.5, 0.45);
      if (mat.envMapIntensity === 1) mat.envMapIntensity = 0.65;
    });
  });
}

// ---------- Rim-light + effet mouillé sur les matériaux PBR des GLB ----------
// Injection shader share​d : un seul couple d'uniformes pour tous les matériaux enrichis.
const _rimColor = { value: new THREE.Color(0xff9a3c) };
const _rimIntensity = { value: 0.5 };
const _enhancedMaterials = new Set();
const _rimCyan = new THREE.Color(0x18c8ff);
const _rimMagenta = new THREE.Color(0xff3df0);

export function enhanceMaterials(root) {
  if (!root) return;
  fixGLBPBRMaterials(root);
  const seen = new Set();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((mat) => {
      if (!mat.isMeshStandardMaterial || seen.has(mat)) return;
      seen.add(mat);
      // Bornes PBR Meshy (idempotent, appliqué avant le garde rim-light) :
      mat.metalness = Math.min(mat.metalness ?? 0, 0.25);
      mat.roughness = Math.max(mat.roughness ?? 0.5, 0.45);
      if (mat.envMapIntensity === 1) mat.envMapIntensity = 0.65;
      if (mat.userData._ccrRim) return;
      mat.userData._ccrRim = true;
      mat.userData._baseRoughness = mat.roughness;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uRimColor = _rimColor;
        shader.uniforms.uRimIntensity = _rimIntensity;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimIntensity;')
          .replace('#include <emissivemap_fragment>', [
            '#include <emissivemap_fragment>',
            'vec3 rimViewDir = normalize( vViewPosition );',
            'float rimFres = pow( clamp( 1.0 - abs( dot( normal, rimViewDir ) ), 0.0, 1.0 ), 4.0 );',
            'totalEmissiveRadiance += uRimColor * rimFres * uRimIntensity;'
          ].join('\n'));
      };
      mat.customProgramCacheKey = () => 'ccr-rim-v1';
      mat.needsUpdate = true;
      _enhancedMaterials.add(mat);
    });
  });
}

// Contre-jour selon l'ambiance : doré (Golden Hour), cyan/magenta pulsant (Tempête)
export function setRimLight(mode, time = 0) {
  if (mode === 'golden') {
    _rimColor.value.setHex(0xff9a3c);
    _rimIntensity.value = 0.3;
  } else if (mode === 'storm') {
    const k = (Math.sin(time * 0.7) + 1) / 2;
    _rimColor.value.lerpColors(_rimCyan, _rimMagenta, k);
    _rimIntensity.value = 0.3;
  } else if (mode === 'dawn') {
    _rimColor.value.setHex(0xffc98a);
    _rimIntensity.value = 0.3;
  } else if (mode === 'night') {
    _rimColor.value.setHex(0x18e0c8);
    _rimIntensity.value = 0.38;
  } else if (mode === 'rain') {
    _rimColor.value.setHex(0x18c8ff);
    _rimIntensity.value = 0.22;
  } else {
    _rimColor.value.setHex(0xbfe3ff);
    _rimIntensity.value = 0.18;
  }
}

// Effet mouillé : rugosité abaissée sous la pluie (bois brillant), restaurée au sec
export function setWetness(wet) {
  const w = THREE.MathUtils.clamp(wet, 0, 1);
  for (const mat of _enhancedMaterials) {
    mat.roughness = mat.userData._baseRoughness * (1 - 0.55 * w);
  }
}

// ---------- Sillage en V (shader) : écume bouillonnante qui se dissipe ----------
// Géométrie : origine à la poupe, s'étend vers l'arrière (+Z local du mesh).
export function createWakeMesh() {
  const geo = new THREE.PlaneGeometry(11, 17);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 7.5);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 0.5 } },
    transparent: true,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform float uTime;',
      'uniform float uIntensity;',
      'varying vec2 vUv;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'void main(){',
      '  float back = 1.0 - vUv.y;              // 0 à la poupe, 1 loin derrière',
      '  float side = abs(vUv.x - 0.5) * 2.0;   // 0 au centre, 1 au bord',
      '  float armX = mix(0.07, 0.98, pow(back, 0.75));',
      '  float arm = smoothstep(0.22, 0.02, abs(side - armX)) * pow(1.0 - back, 1.25);',
      '  float churn = smoothstep(0.55, 0.0, side) * smoothstep(0.32, 0.0, back);',
      '  float n = sin(vUv.x * 70.0 + sin(vUv.y * 36.0 - uTime * 7.0) * 2.0 - uTime * 9.0) * 0.5 + 0.5;',
      '  float stripes = 0.55 + 0.45 * sin(back * 46.0 - uTime * 10.0 + sin(vUv.x * 22.0) * 1.5);',
      '  float foam = (arm * (0.45 + 0.55 * n) + churn * 0.85) * stripes;',
      '  gl_FragColor = vec4(vec3(0.97, 1.0, 1.0), clamp(foam, 0.0, 1.0) * uIntensity);',
      '}'
    ].join('\n')
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- Particules d'éclaboussures (étrave, retombées de saut) ----------
export class SplashParticles {
  constructor(scene, max = 360) {
    this.max = max;
    this.cursor = 0;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    for (let i = 0; i < max; i++) this.positions[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const cnv = document.createElement('canvas');
    cnv.width = cnv.height = 64;
    const ctx = cnv.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const mat = new THREE.PointsMaterial({
      size: 0.55, map: new THREE.CanvasTexture(cnv), transparent: true,
      depthWrite: false, vertexColors: true, opacity: 0.95
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }

  spawn(x, y, z, dirX, dirZ, count = 8, power = 1) {
    const perpX = -dirZ;
    const perpZ = dirX;
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const side = (Math.random() * 2 - 1) * 1.6;
      this.positions[i * 3] = x + perpX * side;
      this.positions[i * 3 + 1] = y + Math.random() * 0.3;
      this.positions[i * 3 + 2] = z + perpZ * side;
      const fwd = (1 + Math.random() * 2.2) * power;
      this.vel[i * 3] = dirX * fwd + perpX * (Math.random() * 2 - 1) * 1.6 * power;
      this.vel[i * 3 + 1] = (2.5 + Math.random() * 3) * power;
      this.vel[i * 3 + 2] = dirZ * fwd + perpZ * (Math.random() * 2 - 1) * 1.6 * power;
      this.maxLife[i] = this.life[i] = 0.45 + Math.random() * 0.45;
    }
  }

  update(dt) {
    const pos = this.positions;
    const col = this.colors;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        pos[i * 3 + 1] = -999;
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0;
        continue;
      }
      this.vel[i * 3 + 1] -= 12 * dt;
      pos[i * 3] += this.vel[i * 3] * dt;
      pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      col[i * 3] = 0.92 * f * f;
      col[i * 3 + 1] = 0.98 * f * f;
      col[i * 3 + 2] = 1.0 * f * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
