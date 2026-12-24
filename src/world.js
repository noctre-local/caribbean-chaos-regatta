// Monde infini recyclé : îles, rochers, anneaux de rhum, zones de sirènes, bouées,
// bouteilles à la mer. Décors GLB (siren/island/rum-barrel/bottles) chargés en asynchrone
// avec fallbacks procéduraux immédiats.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { waveHeight, rand } from './config.js';
import { enhanceMaterials, fixGLBPBRMaterials } from './boatFactory.js';

const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...opts });
const SIREN_PINK = new THREE.Color(0xff4fa3);
const SIREN_CYAN = new THREE.Color(0x35e0ff);
const _faunaTarget = new THREE.Vector3();
const _faunaDelta = new THREE.Vector3();
// Mouettes (mobile) : altitude plancher + distance de sécurité au bateau/caméra,
// sinon elles frôlent la lentille et masquent tout l'écran.
const GULL_MIN_ALTITUDE = 10;
const GULL_MIN_DISTANCE = 18;

export class World {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.rocks = [];
    this.islands = [];
    this.rings = [];
    this.sirens = [];
    this.buoys = [];
    this.bottles = [];
    this.gates = [];
    this.difficulty = 0;
    this.kraken = null;
    this.krakenArmed = false;
    this.krakenEvent = null;
    this._krakenTimer = rand(38, 52);
    this.invader = null;
    this.dolphins = [];
    this.gulls = [];
    this.faunaArmed = false;
    this.gullCryEvent = false;
    this.onSplash = null;
    this._dolphinMode = 'away';
    this._dolphinTimer = rand(8, 16);
    this._escortTimer = 0;
    this._dolphinLeaving = false;
    this._gullCryTimer = rand(3, 7);

    // Rochers
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = std(0x6b7280);
    const rockMat2 = std(0x4b5563);
    for (let i = 0; i < 22; i++) {
      const mesh = new THREE.Mesh(rockGeo, Math.random() < 0.5 ? rockMat : rockMat2);
      const s = rand(1.6, 3.4);
      mesh.scale.set(s * rand(0.8, 1.3), s * rand(0.7, 1.1), s * rand(0.8, 1.3));
      mesh.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
      this.group.add(mesh);
      this.rocks.push({ mesh, radius: s * 1.15, hitCooldown: 0, nearCooldown: 0 });
    }

    // Îles désertiques (sable + palmiers)
    for (let i = 0; i < 14; i++) {
      const island = this._makeIsland();
      this.group.add(island.group);
      this.islands.push({ mesh: island.group, radius: island.radius, baseRadius: island.radius, hitCooldown: 0, isGLB: false, scaleAbs: 1 });
    }

    // Anneaux de rhum
    const ringGeo = new THREE.TorusGeometry(4.2, 0.45, 10, 28);
    const ringMat = std(0xffb703, { emissive: 0x8a5a00, emissiveIntensity: 0.7, roughness: 0.35 });
    const coreGeo = new THREE.SphereGeometry(1, 10, 8);
    const coreMat = std(0xff6b35, { emissive: 0xff4400, emissiveIntensity: 0.8 });
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      const torus = new THREE.Mesh(ringGeo, ringMat);
      const core = new THREE.Mesh(coreGeo, coreMat);
      g.add(torus, core);
      this.group.add(g);
      this.rings.push({ mesh: g, torus, core, barrel: null, cooldown: 0, phase: rand(0, Math.PI * 2) });
    }

    // Texture de note de musique pour les sprites flottants de sirène
    const noteCanvas = document.createElement('canvas');
    noteCanvas.width = noteCanvas.height = 128;
    const nctx = noteCanvas.getContext('2d');
    nctx.font = 'bold 96px Georgia, serif';
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.fillStyle = '#ffffff';
    nctx.fillText('♪', 64, 68);
    this._noteTexture = new THREE.CanvasTexture(noteCanvas);

    // Zones du Chant des Sirènes
    const discGeo = new THREE.CircleGeometry(1, 28);
    for (let i = 0; i < 5; i++) {
      const radius = rand(11, 17);
      const g = new THREE.Group();
      const discMat = new THREE.MeshBasicMaterial({ color: 0xff4fa3, transparent: true, opacity: 0.28, depthWrite: false });
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.rotation.x = -Math.PI / 2; disc.scale.setScalar(radius);
      g.add(disc);
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.35, 8, 36),
        std(0xff4fa3, { emissive: 0xff2d92, emissiveIntensity: 1.1, transparent: true, opacity: 0.9 })
      );
      rim.rotation.x = Math.PI / 2;
      g.add(rim);
      disc.visible = rim.visible = false; // la zone est dessinée dans l'eau par sea.js (setSirens)
      // Halo lumineux (actif surtout en Tempête Électrique, voir update)
      const haloMat = new THREE.MeshBasicMaterial({ color: 0xff4fa3, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const halo = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.3, 28), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.16;
      halo.visible = false;
      g.add(halo);
      // Rayon lumineux vertical visible de loin dans la brume
      const beamMat = new THREE.MeshBasicMaterial({ color: 0xff4fa3, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.3, 26, 12, 1, true), beamMat);
      beam.position.y = 13;
      g.add(beam);
      // Notes de musique flottantes en orbite autour de la sirène
      const notes = [];
      for (let n = 0; n < 4; n++) {
        const mat = new THREE.SpriteMaterial({ map: this._noteTexture, color: n % 2 ? 0x35e0ff : 0xff7ac0, transparent: true, opacity: 0.85, depthWrite: false });
        const spr = new THREE.Sprite(mat);
        spr.scale.set(1.5, 1.5, 1);
        g.add(spr);
        notes.push({ spr, phase: (n / 4) * Math.PI * 2, speed: rand(0.5, 0.9), radius: rand(3, 4.6), height: rand(3.2, 6) });
      }
      // Récif central vers lequel les sirènes attirent le bateau
      const reefGroup = new THREE.Group();
      g.add(reefGroup);
      for (let j = 0; j < 4; j++) {
        const reef = new THREE.Mesh(new THREE.ConeGeometry(rand(0.8, 1.6), rand(1.6, 3), 6), std(0x7a4a63));
        reef.position.set(rand(-3, 3), 0.6, rand(-3, 3));
        reefGroup.add(reef);
      }
      this.group.add(g);
      this.sirens.push({ mesh: g, reef: reefGroup, discMat, haloMat, beamMat, notes, radius, phase: rand(0, Math.PI * 2), model: null });
    }

    // Bouées délimitant le chenal (x = ±38, tous les 55 m)
    const buoyMat = std(0xe63946);
    const buoyTopMat = std(0xf1fa8c, { emissive: 0x666600 });
    for (let i = 0; i < 28; i++) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), buoyMat);
      base.scale.y = 0.75;
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), buoyTopMat);
      top.position.y = 1.1;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.4, 6), buoyMat);
      pole.position.y = 0.7;
      g.add(base, top, pole);
      const side = i % 2 === 0 ? -1 : 1;
      g.position.set(side * 38, 0, -i * 55);
      this.group.add(g);
      this.buoys.push({ mesh: g, side });
    }

    // Bouteilles à la mer (ramassables : mini-boost Turbo + moral) — fallback procédural immédiat
    const bottleColors = [0x2e7d4f, 0x8a5a1f];
    for (let i = 0; i < 8; i++) {
      const kind = i % 2;
      const g = new THREE.Group();
      g.add(this._makeBottle(bottleColors[kind]));
      this.group.add(g);
      this.bottles.push({ mesh: g, kind, cooldown: 0, phase: rand(0, Math.PI * 2), model: null });
    }

    // Portes de régate : paires de bouées à fanions colorés à franchir (bonus temps/score)
    const gateColors = [0xe63946, 0x2ec4b6, 0xffb703, 0xf15bb5, 0x4361ee, 0xff6b35];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const color = gateColors[i % gateColors.length];
      const flagMat = std(color, { emissive: color, emissiveIntensity: 0.35, side: THREE.DoubleSide });
      for (const s of [-1, 1]) {
        const base = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), std(0xf1faee));
        base.scale.y = 0.7;
        base.position.set(s * 8, 0, 0);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 6), std(0xdddad0));
        pole.position.set(s * 8, 2.6, 0);
        const flagShape = new THREE.Shape();
        flagShape.moveTo(0, 0); flagShape.lineTo(s * 2.3, -0.55); flagShape.lineTo(0, -1.1); flagShape.lineTo(0, 0);
        const flag = new THREE.Mesh(new THREE.ShapeGeometry(flagShape), flagMat);
        flag.position.set(s * 8, 5.1, 0);
        g.add(base, pole, flag);
      }
      const beamMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.2), beamMat);
      beam.position.y = 2.2;
      g.add(beam);
      this.group.add(g);
      this.gates.push({ mesh: g, beamMat, passed: false, phase: rand(0, Math.PI * 2) });
    }

    // Kraken : fallback procédural immédiat, remplacé par kraken-boss.glb au chargement
    const krakenGroup = this._makeKraken();
    krakenGroup.visible = false;
    this.group.add(krakenGroup);
    this.kraken = {
      mesh: krakenGroup,
      active: false, sinking: false, display: false, hitDone: false,
      tentacles: krakenGroup.userData.tentacles || [],
      eyeMats: krakenGroup.userData.eyeMats || []
    };

    // Easter egg : Invader voxel néon sur le parcours (une fois par run)
    this.invader = { mesh: this._buildInvader(), collected: false };
    this.group.add(this.invader.mesh);

    this._buildFauna();
    this._buildFinish();
    this._loadDecors();
    this.reset(0);
  }

  // ---------- Arrivée Pigeon Point (3 000 m) : plage, jetée, cabane, arche pavoisée ----------
  _trinidadFlagTexture() {
    const cnv = document.createElement('canvas');
    cnv.width = 128;
    cnv.height = 80;
    const c = cnv.getContext('2d');
    c.fillStyle = '#da291c';
    c.fillRect(0, 0, 128, 80);
    c.save();
    c.translate(64, 40);
    c.rotate(-Math.atan2(80, 128));
    c.fillStyle = '#ffffff';
    c.fillRect(-110, -13, 220, 26);
    c.fillStyle = '#111111';
    c.fillRect(-110, -6.5, 220, 13);
    c.restore();
    return new THREE.CanvasTexture(cnv);
  }

  _bannerTexture() {
    const cnv = document.createElement('canvas');
    cnv.width = 512;
    cnv.height = 72;
    const c = cnv.getContext('2d');
    c.fillStyle = '#a81e14';
    c.fillRect(0, 0, 512, 72);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 4;
    c.strokeRect(4, 4, 504, 64);
    c.fillStyle = '#ffffff';
    c.font = '900 38px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('PIGEON POINT · TRINIDAD', 256, 38);
    return new THREE.CanvasTexture(cnv);
  }

  _buildFinish() {
    const g = new THREE.Group();
    g.position.set(0, 0, -3000);
    this.finishGroup = g;
    this._finishFlags = [];
    this.finishCelebration = false;
    this._fwTimer = 0;

    // Grande plage de sable blanc décalée à tribord... bâbord (canal libre devant l'arche)
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(44, 52, 3, 26), std(0xf7e7bd, { roughness: 1 }));
    sand.position.set(-40, 0.4, -34);
    g.add(sand);

    // Cocotiers sur la plage
    for (let i = 0; i < 7; i++) {
      const palm = new THREE.Group();
      const trunkH = rand(4.5, 6.5);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, trunkH, 7), std(0x8a5a2b));
      trunk.position.y = trunkH / 2;
      trunk.rotation.z = rand(-0.16, 0.16);
      palm.add(trunk);
      for (let j = 0; j < 6; j++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3.6, 5), std(0x2e9e4f));
        const la = (j / 6) * Math.PI * 2;
        leaf.position.set(Math.cos(la) * 1.5, trunkH + 0.4, Math.sin(la) * 1.5);
        leaf.rotation.set(Math.sin(la) * 1.15, 0, -Math.cos(la) * 1.15);
        palm.add(leaf);
      }
      const pa = rand(0, Math.PI * 2);
      const pr = rand(4, 32);
      palm.position.set(-40 + Math.cos(pa) * pr, 1.9, -34 + Math.sin(pa) * pr);
      g.add(palm);
    }

    // Jetée en bois sur pilotis, de la plage vers le chenal
    const wood = std(0x8a5a2b);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(27, 0.5, 3.4), wood);
    deck.position.set(-15, 1.6, 0);
    g.add(deck);
    for (let x = -26; x <= -3; x += 4.6) {
      for (const zs of [-1.2, 1.2]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 3.6, 7), std(0x6b4423));
        pile.position.set(x, 0, zs);
        g.add(pile);
      }
    }

    // Petite cabane au toit de chaume au bout de la jetée
    const hut = new THREE.Group();
    const walls = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 3), std(0xb98d5f));
    walls.position.y = 1.2;
    hut.add(walls);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.1, 1.9, 4), std(0xb98d4f, { roughness: 1 }));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 3.35;
    hut.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.7, 0.08), std(0x3a2410));
    door.position.set(0, 0.85, 1.53);
    hut.add(door);
    const winMat = std(0xffd98a, { emissive: 0xffb703, emissiveIntensity: 1.4 });
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.08), winMat);
    win.position.set(1.1, 1.5, 1.53);
    hut.add(win);
    hut.position.set(-4, 1.85, 0);
    g.add(hut);

    // Arche d'arrivée pavoisée aux couleurs de Trinité-et-Tobago
    const redMat = std(0xda291c, { emissive: 0x550000, emissiveIntensity: 0.4 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 12, 10), redMat);
      post.position.set(s * 14, 6, 0);
      g.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), std(0xffd23e, { emissive: 0x8a5a00, emissiveIntensity: 0.7 }));
      cap.position.set(s * 14, 12.3, 0);
      g.add(cap);
      // Drapeau de Trinité-et-Tobago au sommet de chaque poteau
      const flagTex = this._trinidadFlagTexture();
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 2.1, 6, 1),
        new THREE.MeshBasicMaterial({ map: flagTex, side: THREE.DoubleSide })
      );
      flag.position.set(s * 15.8, 11.2, 0);
      g.add(flag);
      this._finishFlags.push({ mesh: flag, phase: rand(0, Math.PI * 2), side: s });
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(30, 1.3, 1.1), std(0x6b4423));
    beam.position.y = 11.2;
    g.add(beam);
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(17, 2.4),
      new THREE.MeshBasicMaterial({ map: this._bannerTexture(), side: THREE.DoubleSide })
    );
    banner.position.set(0, 9.5, 0.62);
    g.add(banner);
    // Fanions triangulaires sous la poutre (rouge / noir / blanc)
    const pennantColors = [0xda291c, 0x111111, 0xffffff];
    for (let i = 0; i < 13; i++) {
      const shape = new THREE.Shape();
      shape.moveTo(-0.55, 0); shape.lineTo(0.55, 0); shape.lineTo(0, -1.15); shape.lineTo(-0.55, 0);
      const pen = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        std(pennantColors[i % 3], { side: THREE.DoubleSide, emissive: pennantColors[i % 3], emissiveIntensity: 0.25 })
      );
      pen.position.set(-13 + i * 2.17, 10.5, 0.3);
      g.add(pen);
      this._finishFlags.push({ mesh: pen, phase: rand(0, Math.PI * 2), side: 1, pennant: true });
    }
    this.group.add(g);

    // Feux d'artifice : points colorés propulsés par salves
    const MAX_FW = 300;
    this._fwPos = new Float32Array(MAX_FW * 3);
    this._fwCol = new Float32Array(MAX_FW * 3);
    this._fwBaseCol = new Float32Array(MAX_FW * 3);
    this._fwVel = new Float32Array(MAX_FW * 3);
    this._fwLife = new Float32Array(MAX_FW);
    this._fwMaxLife = new Float32Array(MAX_FW);
    this._fwCursor = 0;
    for (let i = 0; i < MAX_FW; i++) this._fwPos[i * 3 + 1] = -999;
    const fwGeo = new THREE.BufferGeometry();
    fwGeo.setAttribute('position', new THREE.BufferAttribute(this._fwPos, 3));
    fwGeo.setAttribute('color', new THREE.BufferAttribute(this._fwCol, 3));
    const fc = document.createElement('canvas');
    fc.width = fc.height = 32;
    const fx = fc.getContext('2d');
    const fg = fx.createRadialGradient(16, 16, 1, 16, 16, 15);
    fg.addColorStop(0, 'rgba(255,255,255,1)'); fg.addColorStop(1, 'rgba(255,255,255,0)');
    fx.fillStyle = fg; fx.fillRect(0, 0, 32, 32);
    const fwMat = new THREE.PointsMaterial({ size: 0.9, map: new THREE.CanvasTexture(fc), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this._fwPoints = new THREE.Points(fwGeo, fwMat);
    this._fwPoints.frustumCulled = false;
    this._fwPoints.renderOrder = 4;
    this.group.add(this._fwPoints);
  }

  _spawnFirework(x, y, z, colorHex) {
    const c = new THREE.Color(colorHex);
    for (let n = 0; n < 38; n++) {
      const i = this._fwCursor;
      this._fwCursor = (this._fwCursor + 1) % 300;
      this._fwPos[i * 3] = x;
      this._fwPos[i * 3 + 1] = y;
      this._fwPos[i * 3 + 2] = z;
      const th = rand(0, Math.PI * 2);
      const ph = Math.acos(rand(-1, 1));
      const sp = rand(5, 12);
      this._fwVel[i * 3] = Math.sin(ph) * Math.cos(th) * sp;
      this._fwVel[i * 3 + 1] = Math.cos(ph) * sp;
      this._fwVel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
      this._fwBaseCol[i * 3] = c.r;
      this._fwBaseCol[i * 3 + 1] = c.g;
      this._fwBaseCol[i * 3 + 2] = c.b;
      this._fwLife[i] = this._fwMaxLife[i] = rand(0.9, 1.6);
    }
  }

  celebrateFinish() {
    this.finishCelebration = true;
    this._fwTimer = 0;
    const colors = [0xff4fa3, 0xffd23e, 0x35e0ff, 0x4ade80, 0xff6b35];
    for (let k = 0; k < 5; k++) {
      this._spawnFirework(rand(-14, 14), rand(13, 21), -3000 + rand(-12, 12), colors[k % colors.length]);
    }
  }

  resetFinish() {
    this.finishCelebration = false;
    if (this._fwLife) this._fwLife.fill(0);
    if (this._fwPos) {
      for (let i = 0; i < this._fwPos.length; i += 3) this._fwPos[i + 1] = -999;
    }
  }

  _updateFinish(dt, t) {
    for (const f of this._finishFlags || []) {
      if (f.pennant) f.mesh.rotation.x = Math.sin(t * 3.2 + f.phase) * 0.35;
      else f.mesh.rotation.y = f.side * (0.25 + Math.sin(t * 2.1 + f.phase) * 0.18);
    }
    if (this.finishCelebration) {
      this._fwTimer -= dt;
      if (this._fwTimer <= 0) {
        this._fwTimer = 0.9;
        const colors = [0xff4fa3, 0xffd23e, 0x35e0ff, 0x4ade80, 0xff6b35];
        this._spawnFirework(rand(-14, 14), rand(13, 21), -3000 + rand(-12, 12), colors[Math.floor(Math.random() * colors.length)]);
      }
    }
    if (this._fwLife) {
      for (let i = 0; i < this._fwLife.length; i++) {
        if (this._fwLife[i] <= 0) continue;
        this._fwLife[i] -= dt;
        if (this._fwLife[i] <= 0) {
          this._fwPos[i * 3 + 1] = -999;
          this._fwCol[i * 3] = this._fwCol[i * 3 + 1] = this._fwCol[i * 3 + 2] = 0;
          continue;
        }
        this._fwVel[i * 3 + 1] -= 3 * dt;
        this._fwPos[i * 3] += this._fwVel[i * 3] * dt;
        this._fwPos[i * 3 + 1] += this._fwVel[i * 3 + 1] * dt;
        this._fwPos[i * 3 + 2] += this._fwVel[i * 3 + 2] * dt;
        const f = this._fwLife[i] / this._fwMaxLife[i];
        this._fwCol[i * 3] = this._fwBaseCol[i * 3] * f;
        this._fwCol[i * 3 + 1] = this._fwBaseCol[i * 3 + 1] * f;
        this._fwCol[i * 3 + 2] = this._fwBaseCol[i * 3 + 2] * f;
      }
      this._fwPoints.geometry.attributes.position.needsUpdate = true;
      this._fwPoints.geometry.attributes.color.needsUpdate = true;
    }
  }

  // Jeu qui attend le bateau : l'Invader voxel, ou un lot de caisses néon pour Cale en vrac
  setTrip(kind) {
    const m = this.invader.mesh;
    if (!this._aquaLot) {
      this._aquaVoxels = [...m.children];
      this._aquaLot = new THREE.Group();
      const geo = new THREE.BoxGeometry(1.7, 1.7, 1.7), edge = new THREE.EdgesGeometry(geo);
      [[-1, -1, 0x2ec4d6], [0, -1, 0x2ec4d6], [1, -1, 0x2ec4d6], [-1, 0, 0xffb02e], [-1, 1, 0xffb02e], [1, 1, 0xff6b9d], [1, 0, 0xff6b9d]].forEach(([x, y, c]) => {
        const box = new THREE.Mesh(geo, std(c, { emissive: c, emissiveIntensity: 0.7, roughness: 0.4 }));
        box.position.set(x * 1.8, y * 1.8, 0);
        box.add(new THREE.LineSegments(edge, new THREE.LineBasicMaterial({ color: 0xffffff })));
        this._aquaLot.add(box);
      });
      m.add(this._aquaLot);
    }
    this._aquaLot.visible = kind === 'cale';
    for (const v of this._aquaVoxels) v.visible = kind !== 'cale';
  }

  // Invader voxel en cubes lumineux vert/magenta (pixel-art 11×8), pivote au-dessus des vagues
  _buildInvader() {
    const pattern = [
      '..#.....#..',
      '...#...#...',
      '..#######..',
      '.##.###.##.',
      '###########',
      '#.#######.#',
      '#.#.....#.#',
      '...##.##...'
    ];
    const cell = 0.52;
    const geo = new THREE.BoxGeometry(cell * 0.92, cell * 0.92, cell * 0.92);
    const matGreen = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 1.8, 0.35) });
    const matMagenta = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.25, 1.4) });
    const g = new THREE.Group();
    pattern.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        if (ch !== '#') return;
        const m = new THREE.Mesh(geo, (r === 4 || r === 5) ? matMagenta : matGreen);
        m.position.set((c - 5) * cell, (7 - r) * cell, 0);
        g.add(m);
      });
    });
    return g;
  }

  // ---------- Faune marine procédurale légère : dauphins + mouettes ----------
  _makeDolphin() {
    const g = new THREE.Group();
    const topMat = std(0x8fb3cc, { roughness: 0.5, metalness: 0.25 });
    const bellyMat = std(0xe8f1f4, { roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), topMat);
    body.scale.set(0.85, 0.78, 2.1);
    g.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), bellyMat);
    belly.scale.set(0.72, 0.62, 1.8);
    belly.position.set(0, -0.14, 0.18);
    g.add(belly);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.75, 8), topMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.06, 1.45);
    g.add(beak);
    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 4), topMat);
    dorsal.scale.set(0.35, 1, 1.3);
    dorsal.position.set(0, 0.52, -0.25);
    dorsal.rotation.x = -0.35;
    g.add(dorsal);
    for (const s of [-1, 1]) {
      const flipper = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 4), topMat);
      flipper.scale.set(1, 1, 0.4);
      flipper.position.set(s * 0.5, -0.25, 0.55);
      flipper.rotation.z = s * -2.0;
      g.add(flipper);
    }
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.05, -1.05);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.15, 4), topMat);
    tail.rotation.x = -Math.PI / 2;
    tail.scale.set(1.5, 1, 0.3);
    tail.position.z = -0.5;
    tailPivot.add(tail);
    g.add(tailPivot);
    g.userData.tail = tailPivot;
    return g;
  }

  _makeGull() {
    const g = new THREE.Group();
    const white = std(0xf7f9fa, { roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), white);
    body.scale.set(0.8, 0.7, 1.7);
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), white);
    head.position.set(0, 0.18, 0.55);
    g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 6), std(0xffb703, { emissive: 0x664400, emissiveIntensity: 0.4 }));
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.14, 0.82);
    g.add(beak);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.5), white);
    tail.position.set(0, 0.02, -0.62);
    g.add(tail);
    const wings = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.18, 0.22, 0.1);
      const wingMat = std(0xf7f9fa, { roughness: 0.9 });
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 0.55), wingMat);
      wing.position.x = s * 0.85;
      pivot.add(wing);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.5), std(0x3a3f44, { roughness: 0.9 }));
      tip.position.x = s * 1.85;
      pivot.add(tip);
      g.add(pivot);
      wings.push({ pivot, side: s });
    }
    g.userData.wings = wings;
    return g;
  }

  _buildFauna() {
    for (let i = 0; i < 3; i++) {
      const m = this._makeDolphin();
      m.visible = false;
      this.group.add(m);
      this.dolphins.push({
        mesh: m,
        side: i === 1 ? -1 : 1,
        dist: rand(7, 11),
        longOff: rand(-8, 2) + i * 3,
        jumpT: i * 0.33,
        jumpDur: rand(1.2, 2.6),
        phase: rand(0, Math.PI * 2),
        headOff: rand(-0.38, 0.38),
        mixSpeed: rand(0.85, 1.18),
        tail: m.userData.tail,
        mixer: null
      });
    }
    for (let i = 0; i < 10; i++) {
      const m = this._makeGull();
      m.position.set(rand(-45, 45), rand(14, 22), rand(-45, 45)); // départ en altitude, jamais sur la lentille
      this.group.add(m);
      this.gulls.push({
        mesh: m,
        wings: m.userData.wings,
        mode: i % 2 ? 'follow' : 'island',
        side: i % 2 ? 1 : -1,
        angle: rand(0, Math.PI * 2),
        radius: rand(18, 30),
        height: rand(13, 22),
        speed: rand(0.25, 0.45) * (Math.random() < 0.5 ? -1 : 1),
        phase: rand(0, Math.PI * 2),
        switchTimer: rand(10, 24),
        island: null,
        prevPos: new THREE.Vector3(),
        yaw: 0
      });
    }
  }

  _nearestIsland(x, z, maxDist = 260) {
    let best = null;
    let bestD = maxDist * maxDist;
    for (const isl of this.islands) {
      const dx = isl.mesh.position.x - x;
      const dz = isl.mesh.position.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; best = isl; }
    }
    return best;
  }

  _updateFauna(dt, t, playerPos, amp, stormy, playerYaw, playerSpeedKn, turboOn, cameraPos = null) {
    const fwdX = Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = Math.sin(playerYaw);

    // --- Dauphins : escorte dès que le bateau file (> 18 nœuds ou Turbo) ---
    if (this.faunaArmed) {
      if (this._dolphinMode === 'away' && !this._dolphinLeaving) {
        if (playerSpeedKn > 18 || turboOn) {
          this._dolphinTimer -= dt;
          if (this._dolphinTimer <= 0) {
            this._dolphinMode = 'escort';
            this._dolphinLeaving = false;
            this._escortTimer = rand(24, 38);
            for (const d of this.dolphins) {
              d.mesh.visible = true;
              d.mesh.position.set(
                playerPos.x + rightX * d.side * d.dist + fwdX * d.longOff,
                waveHeight(playerPos.x, playerPos.z, t, amp) - 0.5,
                playerPos.z + rightZ * d.side * d.dist + fwdZ * d.longOff
              );
            }
          }
        }
      } else if (this._dolphinMode === 'escort') {
        this._escortTimer -= dt;
        if (this._escortTimer <= 0) this._dolphinLeaving = true;
        let hiddenCount = 0;
        for (const d of this.dolphins) {
          const m = d.mesh;
          const dynDist = d.dist + Math.sin(t * 0.23 + d.phase * 1.7) * 2.2;
          const dynLong = d.longOff + Math.sin(t * 0.17 + d.phase) * 2.5;
          const tx = playerPos.x + rightX * d.side * dynDist + fwdX * dynLong;
          const tz = playerPos.z + rightZ * d.side * dynDist + fwdZ * dynLong;
          const k = Math.min(1, dt * 2.2);
          const prevX = m.position.x;
          const prevZ = m.position.z;
          m.position.x += (tx - m.position.x) * k;
          m.position.z += (tz - m.position.z) * k;
          const wh = waveHeight(m.position.x, m.position.z, t, amp);
          if (this._dolphinLeaving) {
            m.position.y -= dt * 3.5;
            if (m.position.y < wh - 3.5) {
              m.visible = false;
              hiddenCount++;
            }
          } else {
            const jumpBefore = d.jumpT;
            d.jumpT += dt / d.jumpDur;
            // Le corps traverse vraiment la surface : une gerbe à la sortie, une plus grosse au plongeon
            const wvx = (m.position.x - prevX) / dt, wvz = (m.position.z - prevZ) / dt;
            if (this.onDolphin && jumpBefore < 0.12 && d.jumpT >= 0.12) this.onDolphin('out', m.position.x, wh, m.position.z, wvx, wvz);
            if (this.onDolphin && jumpBefore < 0.9 && d.jumpT >= 0.9) this.onDolphin('in', m.position.x, wh, m.position.z, wvx, wvz);
            if (d.jumpT >= 1) d.jumpT -= 1;
            if (this.onDolphin && (d.jumpT < 0.14 || d.jumpT > 0.88)) this.onDolphin('swim', m.position.x, wh, m.position.z, wvx, wvz);
            const arc = Math.pow(Math.max(0, Math.sin(d.jumpT * Math.PI)), 0.8);
            m.position.y = wh - 1.0 + arc * 3.3;
            m.rotation.x = -Math.cos(d.jumpT * Math.PI) * 0.75 + Math.sin(t * 2.2 + d.phase) * 0.06;
          }
          const vx = m.position.x - prevX;
          const vz = m.position.z - prevZ;
          if (Math.hypot(vx, vz) > 0.001) {
            const headOff = (d.headOff || 0) + Math.sin(t * 0.13 + d.phase * 2) * 0.16;
            m.rotation.y = Math.PI - playerYaw - headOff + Math.sin(t * 0.9 + d.phase) * 0.06;
          }
          m.rotation.z = Math.sin(t * 1.3 + d.phase) * 0.12 - d.side * 0.08;
          if (d.tail) d.tail.rotation.x = Math.sin(t * 6 + d.phase) * 0.35;
          if (d.mixer) d.mixer.update(dt);
        }
        if (this._dolphinLeaving && hiddenCount >= this.dolphins.length) {
          this._dolphinMode = 'away';
          this._dolphinLeaving = false;
          this._dolphinTimer = rand(22, 45);
        }
      }
    }

    // --- Mouettes : cercles au-dessus des îles ou sillage du bateau à mi-hauteur ---
    for (const gull of this.gulls) {
      gull.switchTimer -= dt;
      if (gull.switchTimer <= 0) {
        gull.switchTimer = rand(12, 26);
        gull.mode = gull.mode === 'follow' ? 'island' : 'follow';
        if (gull.mode === 'island') gull.island = this._nearestIsland(playerPos.x, playerPos.z);
      }
      if (gull.mode === 'island' && !gull.island) gull.island = this._nearestIsland(playerPos.x, playerPos.z);

      const target = _faunaTarget;
      if (gull.mode === 'island' && gull.island) {
        gull.angle += dt * gull.speed;
        target.set(
          gull.island.mesh.position.x + Math.cos(gull.angle) * gull.radius,
          Math.max(GULL_MIN_ALTITUDE, gull.height + Math.sin(t * 0.7 + gull.phase) * 1.5),
          gull.island.mesh.position.z + Math.sin(gull.angle) * gull.radius
        );
      } else {
        // Sillage du bateau mais loin derrière/latéralement (>= 18, visé ~26) et en altitude (>= 10, visé 12-16)
        target.set(
          playerPos.x - fwdX * 20 + rightX * gull.side * 16,
          14 + Math.sin(t * 0.9 + gull.phase) * 2,
          playerPos.z - fwdZ * 20 + rightZ * gull.side * 16
        );
      }
      const pos = gull.mesh.position;
      _faunaDelta.copy(target).sub(pos);
      const dist = _faunaDelta.length();
      if (dist > 0.01) {
        const step = Math.min(dist, 14 * dt);
        pos.addScaledVector(_faunaDelta.normalize(), step);
      }
      // Distance de sécurité dure (mobile) : y >= 10 et >= 18 unités (horizontales,
      // donc aussi en 3D) du bateau ET de la caméra — repousse radiale après chaque pas,
      // 2 itérations pour satisfaire les deux références sans oscillation.
      pos.y = Math.max(pos.y, GULL_MIN_ALTITUDE);
      for (let iter = 0; iter < 2; iter++) {
        for (const ref of [playerPos, cameraPos]) {
          if (!ref) continue;
          const dx = pos.x - ref.x;
          const dz = pos.z - ref.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < GULL_MIN_DISTANCE * GULL_MIN_DISTANCE) {
            const d = Math.sqrt(d2);
            const ux = d > 0.001 ? dx / d : 1;
            const uz = d > 0.001 ? dz / d : 0;
            pos.x = ref.x + ux * GULL_MIN_DISTANCE;
            pos.z = ref.z + uz * GULL_MIN_DISTANCE;
          }
        }
      }
      pos.y = Math.max(pos.y, GULL_MIN_ALTITUDE);
      if (dt > 0) {
        const vx = (pos.x - gull.prevPos.x) / dt;
        const vz = (pos.z - gull.prevPos.z) / dt;
        if (Math.hypot(vx, vz) > 0.5) {
          const targetYaw = Math.atan2(vx, vz);
          let dy = targetYaw - gull.yaw;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          gull.yaw += dy * Math.min(1, dt * 3);
        }
      }
      gull.prevPos.copy(pos);
      gull.mesh.rotation.y = gull.yaw;
      // Battement alterne avec des phases de plané (enveloppe lente), banque dans les virages
      const gate = Math.max(0, Math.sin(t * 0.45 + gull.phase));
      const flap = Math.sin(t * 9 + gull.phase) * 0.65 * gate * gate + 0.07;
      for (const w of gull.wings) w.pivot.rotation.z = w.side * flap;
    }

    // Cris de mouettes lointains, hors tempête
    if (this.faunaArmed && !stormy) {
      this._gullCryTimer -= dt;
      if (this._gullCryTimer <= 0) {
        this.gullCryEvent = true;
        this._gullCryTimer = rand(4, 10);
      }
    }
  }

  // Kraken procédural de secours : tête + yeux lumineux + tentacules ondulantes
  _makeKraken() {
    const g = new THREE.Group();
    const skin = std(0x5b2a86, { roughness: 0.55, emissive: 0x1a0530, emissiveIntensity: 0.35 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 12), skin);
    head.scale.set(1, 0.85, 1);
    head.position.y = 3.2;
    g.add(head);
    const eyeMat = std(0x111111, { emissive: 0x35e0ff, emissiveIntensity: 2 });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), eyeMat);
      eye.position.set(s * 1.0, 3.4, 2.2);
      g.add(eye);
    }
    const tentacles = [];
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(ang) * 1.9, 1.1, Math.sin(ang) * 1.9);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.55, 5.5, 7), skin);
      tent.position.y = 2.2;
      const baseRx = Math.sin(ang) * 0.45;
      const baseRz = -Math.cos(ang) * 0.45;
      tent.rotation.set(baseRx, 0, baseRz);
      pivot.add(tent);
      g.add(pivot);
      tentacles.push({ mesh: tent, phase: rand(0, Math.PI * 2), baseRx, baseRz });
    }
    g.userData.tentacles = tentacles;
    g.userData.eyeMats = [eyeMat];
    return g;
  }

  // Choisit au hasard quel Kraken 3D surgit (si plusieurs modèles sont chargés)
  _pickKrakenVariant() {
    const V = this.kraken && this.kraken.variants;
    if (!V || !V.length) return;
    const pick = V[Math.floor(Math.random() * V.length)];
    for (const v of V) v.visible = v === pick;
    this.kraken.bodyH = pick.userData.bodyH;
    this.kraken.bodyR = pick.userData.bodyR;
  }

  triggerKraken(px, pz, yaw) {
    const K = this.kraken;
    if (!K || K.active || K.sinking || K.display) return;
    this._pickKrakenVariant();
    const dirx = Math.sin(yaw), dirz = -Math.cos(yaw);
    const rx = -dirz, rz = dirx;
    const side = Math.random() < 0.5 ? -1 : 1;
    K.mesh.position.set(px + dirx * 36 + rx * side * rand(4, 12), -7, pz + dirz * 36 + rz * side * rand(4, 12));
    K.mesh.rotation.set(0, 0, 0);
    K.mesh.visible = true;
    K.active = true;
    K.sinking = false;
    K.display = false;
    K.hitDone = false;
    this.krakenEvent = 'alert';
  }

  // Le Kraken est un corps solide : corps + base des tentacules. Renvoie null s'il est sous l'eau.
  krakenBody(t, amp) {
    const K = this.kraken;
    if (!K || !K.mesh.visible || K.display) return null;
    const q = K.mesh.position;
    return q.y + (K.bodyH || 9) - 0.5 - waveHeight(q.x, q.z, t, amp) > 1.6 ? { x: q.x, z: q.z, radius: K.bodyR || 4.7 } : null;
  }

  joltKraken(dirX, dirZ, force) {
    const K = this.kraken;
    K.kx = dirX * 9 * force; K.kz = dirZ * 9 * force; K.jolt = 1;
  }

  showKrakenGameOver(px, pz, yaw) {
    const K = this.kraken;
    if (!K) return;
    const dirx = Math.sin(yaw), dirz = -Math.cos(yaw);
    const rx = -dirz, rz = dirx;
    K.mesh.position.set(px + dirx * 9 + rx * 10, -7, pz + dirz * 9 + rz * 10);
    K.mesh.rotation.set(0, 0, 0);
    K.mesh.visible = true;
    K.active = true;
    K.sinking = false;
    K.display = true;
    K.hitDone = true;
  }

  hideKraken() {
    const K = this.kraken;
    if (!K) return;
    K.active = false;
    K.sinking = false;
    K.display = false;
    K.mesh.visible = false;
    K.mesh.rotation.set(0, 0, 0);
  }

  // Bouteille procédurale de secours (verre + goulot + liège + étiquette), couchée sur le côté
  _makeBottle(color) {
    const g = new THREE.Group();
    const glass = std(color, { transparent: true, opacity: 0.85, roughness: 0.25 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 1.15, 10), glass);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.24, 0.6, 10), glass);
    neck.position.y = 0.85;
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8), std(0xd9b380));
    cork.position.y = 1.22;
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.72), std(0xf2e3bb));
    g.add(body, neck, cork, label);
    g.rotation.z = Math.PI / 2;
    return g;
  }

  // Apparence aléatoire d'une île : rotation Y 0-360°, échelle 0.8-1.5, miroir X aléatoire
  _randomizeIsland(isl) {
    const s = rand(0.8, 1.5);
    const mirror = Math.random() < 0.5 ? -1 : 1;
    isl.mesh.rotation.y = rand(0, Math.PI * 2);
    isl.mesh.scale.set(s * mirror, s, s);
    isl.scaleAbs = s;
    isl.radius = isl.baseRadius * s;
  }

  async _loadDecors() {
    const loader = new GLTFLoader();
    const load = async (url) => {
      try {
        const g = await loader.loadAsync(url);
        g.scene.userData.animations = g.animations;
        return g.scene;
      } catch (e) { return null; }
    };
    const [sirenTpl, islandTpl, barrelTpl, bottle1Tpl, bottle2Tpl, krakenTpl, dolphinTpl, kraken2Tpl] = await Promise.all([
      load('assets/models/siren.glb'),
      load('assets/models/island.glb'),
      load('assets/models/rum-barrel.glb'),
      load('assets/models/bottle_rum1.glb'),
      load('assets/models/bottle_rum2.glb'),
      load('assets/models/kraken-boss.glb'),
      load('assets/models/dolphin.glb'),
      load('assets/models/kraken2.glb')
    ]);

    // PBR Meshy corrigé (metalness <= 0.25, roughness >= 0.45 : vraies couleurs
    // sirène rose/turquoise, dauphin bleu-gris...) + rim-light/mouillé sur tous les décors GLB
    [sirenTpl, islandTpl, barrelTpl, bottle1Tpl, bottle2Tpl, krakenTpl, dolphinTpl, kraken2Tpl].forEach((tpl) => {
      if (!tpl) return;
      fixGLBPBRMaterials(tpl);
      enhanceMaterials(tpl);
    });

    // Sirène au centre de chaque zone d'attraction (fallback : récif procédural)
    if (sirenTpl) {
      for (const zone of this.sirens) {
        const m = sirenTpl.clone(true);
        m.scale.setScalar(1.25);
        m.position.y = -0.75;
        if (zone.reef) zone.reef.visible = false; // elle a son propre rocher
        zone.mesh.add(m);
        zone.model = m;
      }
    }

    // Îlots GLB : clones avec randomisation à chaque apparition (miroir => DoubleSide)
    if (islandTpl) {
      islandTpl.traverse((o) => {
        if (o.isMesh && o.material) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((mt) => { mt.side = THREE.DoubleSide; });
        }
      });
      for (const isl of this.islands) {
        isl.mesh.clear();
        isl.mesh.add(islandTpl.clone(true));
        isl.isGLB = true;
        isl.baseRadius = 6; // modèle normalisé : 12 unités de large
        this._randomizeIsland(isl);
      }
    }

    // Tonneau au centre des anneaux de courant, reflet doré émissif
    if (barrelTpl) {
      barrelTpl.traverse((o) => {
        if (o.isMesh && o.material && o.material.isMeshStandardMaterial) {
          o.material.emissive.setHex(0x7a4d00);
          o.material.emissiveIntensity = 0.35;
        }
      });
      for (const ring of this.rings) {
        const m = barrelTpl.clone(true);
        m.scale.setScalar(0.85);
        ring.mesh.add(m);
        ring.core.visible = false;
        ring.barrel = m;
      }
    }

    // Bouteilles GLB en alternance (remplacent les fallbacks procéduraux)
    const bottleTpls = [bottle1Tpl, bottle2Tpl];
    for (const b of this.bottles) {
      const tpl = bottleTpls[b.kind];
      if (!tpl) continue;
      b.mesh.clear();
      const m = tpl.clone(true);
      m.rotation.z = Math.PI / 2 * 0.94; // couchée, flottante
      m.position.y = 0.3;
      b.mesh.add(m);
      b.model = m;
    }

    // Dauphins GLB riggés : un clone animé par dauphin (Swim_Cruise), longueur 3,0 normalisée.
    // Le modèle fait face à +Z local : aucune rotation d'orientation nécessaire.
    if (dolphinTpl) {
      const dolphinClips = dolphinTpl.userData.animations || [];
      for (const d of this.dolphins) {
        const holder = new THREE.Group();
        const clone = skeletonClone(dolphinTpl); // clone adapté aux meshes skinnés (bones re-branchés)
        holder.add(clone);
        let bb = new THREE.Box3().setFromObject(holder);
        const bs = new THREE.Vector3();
        bb.getSize(bs);
        const ds = 3.0 / Math.max(bs.x, bs.z);
        holder.scale.setScalar(ds);
        holder.updateMatrixWorld(true);
        bb = new THREE.Box3().setFromObject(holder);
        const bc = new THREE.Vector3();
        bb.getCenter(bc);
        clone.position.x -= bc.x / ds;
        clone.position.z -= bc.z / ds;
        clone.position.y -= bb.min.y / ds;
        let mixer = null;
        if (dolphinClips.length) {
          mixer = new THREE.AnimationMixer(clone);
          const clip = dolphinClips.find((a) => /swim_cruise/i.test(a.name))
            || dolphinClips.find((a) => /swim/i.test(a.name))
            || dolphinClips[0];
          // Root motion retirée (piste translation racine) : l'escorte maintient la position,
          // seules les rotations des os (nage, queue, nageoires) sont conservées.
          const swimClip = clip.clone();
          swimClip.tracks = swimClip.tracks.filter((tr) => tr.propertyName !== 'position');
          const act = mixer.clipAction(swimClip);
          act.play();
          act.time = (d.phase / (Math.PI * 2)) * clip.duration; // phases de nage désynchronisées entre dauphins
          act.timeScale = d.mixSpeed || 1;
        }
        d.mesh.clear();
        d.mesh.add(holder);
        d.tail = null;
        d.mixer = mixer;
      }
    }

    // Kraken 3D : deux variantes (kraken-boss.glb + kraken2.glb), normalisées
    // (hauteur max 9, base à Y=0). À chaque attaque, l'une des deux est tirée au sort.
    const krakenModels = [krakenTpl, kraken2Tpl].filter(Boolean);
    if (krakenModels.length && this.kraken) {
      this.kraken.mesh.clear();
      for (const tpl of krakenModels) {
        const kb = new THREE.Box3().setFromObject(tpl);
        const ks = new THREE.Vector3();
        kb.getSize(ks);
        tpl.scale.setScalar(9 / Math.max(ks.x, ks.y, ks.z));
        tpl.updateMatrixWorld(true);
        const kb2 = new THREE.Box3().setFromObject(tpl);
        const kc = new THREE.Vector3();
        kb2.getCenter(kc);
        tpl.position.x -= kc.x;
        tpl.position.z -= kc.z;
        tpl.position.y -= kb2.min.y;
        // gabarit propre à chaque Kraken, pour les chocs et les éclaboussures
        const sz = new THREE.Vector3();
        kb2.getSize(sz);
        tpl.userData.bodyH = sz.y;
        tpl.userData.bodyR = Math.min(4.7, Math.max(2.6, sz.x * 0.45 + sz.z * 0.2));
        tpl.visible = false;
        this.kraken.mesh.add(tpl);
      }
      this.kraken.variants = krakenModels;
      this._pickKrakenVariant();
      this.kraken.tentacles = [];
      this.kraken.eyeMats = [];
    }
  }

  _makeIsland() {
    const g = new THREE.Group();
    const r = rand(6, 11);
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 1.25, 1.6, 14), std(0xf2d492));
    sand.position.y = 0.4;
    g.add(sand);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.85, 1.6, 12), std(0x4caf50));
    top.position.y = 1.6;
    g.add(top);
    const palms = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < palms; i++) {
      const palm = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, rand(3.5, 5), 7), std(0x8a5a2b));
      trunk.position.y = 2.2; trunk.rotation.z = rand(-0.18, 0.18);
      palm.add(trunk);
      for (let j = 0; j < 5; j++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3.2, 5), std(0x2e9e4f));
        leaf.position.set(Math.cos(j * 1.26) * 1.3, 4.4, Math.sin(j * 1.26) * 1.3);
        leaf.rotation.set(Math.sin(j * 1.26) * 1.1, 0, -Math.cos(j * 1.26) * 1.1);
        palm.add(leaf);
      }
      palm.position.set(rand(-r * 0.4, r * 0.4), 2.1, rand(-r * 0.4, r * 0.4));
      g.add(palm);
    }
    return { group: g, radius: r * 1.1 };
  }

  _randomLaneX() { return rand(-46, 46); }

  reset(startZ) {
    this.resetFinish();
    this.rocks.forEach((rock, i) => {
      rock.mesh.position.set(this._randomLaneX() * (Math.random() < 0.3 ? 1.6 : 1), 0, startZ - 50 - i * 42 - rand(0, 30));
      rock.hitCooldown = 0; rock.nearCooldown = 0;
    });
    this.islands.forEach((isl, i) => {
      const side = Math.random() < 0.5 ? -1 : 1;
      isl.mesh.position.set(side * rand(58, 95), 0, startZ - 120 - i * 85 - rand(0, 50));
      isl.hitCooldown = 0;
      this._randomizeIsland(isl);
    });
    this.rings.forEach((ring, i) => {
      ring.mesh.position.set(this._randomLaneX(), 0, startZ - 60 - i * 68 - rand(0, 24));
      ring.cooldown = 0;
    });
    this.sirens.forEach((siren, i) => {
      siren.mesh.position.set(this._randomLaneX(), 0, startZ - 220 - i * 210 - rand(0, 80));
    });
    this.bottles.forEach((bottle, i) => {
      bottle.mesh.position.set(this._randomLaneX(), 0, startZ - 90 - i * 105 - rand(0, 40));
      bottle.cooldown = 0;
    });
    if (this.invader) {
      this.invader.collected = false;
      this.invader.mesh.visible = true;
      this.invader.mesh.position.set(rand(-25, 25), 0, startZ - rand(650, 1000));
    }
    this.gates.forEach((gate, i) => {
      gate.mesh.position.set(rand(-30, 30), 0, startZ - 260 - i * 320 - rand(0, 60));
      gate.passed = false;
    });
  }

  respawnAhead(mesh, playerZ, distMin = 520, distMax = 820) {
    mesh.position.x = this._randomLaneX();
    mesh.position.z = playerZ - rand(distMin, distMax);
  }

  // Points d'écume pour le shader océanique : îles et gros rochers les plus proches
  getCalmSpots(playerPos) {
    const near = [];
    for (const isl of this.islands) {
      const d2 = (isl.mesh.position.x - playerPos.x) ** 2 + (isl.mesh.position.z - playerPos.z) ** 2;
      if (d2 < 400 * 400) near.push({ x: isl.mesh.position.x, z: isl.mesh.position.z, radius: isl.radius, d2 });
    }
    return near.sort((a, b) => a.d2 - b.d2).slice(0, 10);
  }

  getFoamSpots(playerPos) {
    const spots = [];
    for (const isl of this.islands) {
      const dx = isl.mesh.position.x - playerPos.x;
      const dz = isl.mesh.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 280 * 280) spots.push({ x: isl.mesh.position.x, z: isl.mesh.position.z, radius: isl.radius + 0.6, strength: 0.9, d2 });
    }
    for (const rock of this.rocks) {
      if (rock.radius < 2) continue;
      const dx = rock.mesh.position.x - playerPos.x;
      const dz = rock.mesh.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 240 * 240) spots.push({ x: rock.mesh.position.x, z: rock.mesh.position.z, radius: rock.radius + 2, strength: 0.65, d2 });
    }
    spots.sort((a, b) => a.d2 - b.d2);
    return spots.slice(0, 24).map((s) => ({ x: s.x, z: s.z, radius: s.radius, strength: s.strength }));
  }

  update(dt, t, playerPos, amp, stormy = false, playerYaw = 0, shielded = false, playerSpeedKn = 0, turboOn = false, cameraPos = null) {
    const recycleZ = playerPos.z + 95;

    for (const rock of this.rocks) {
      rock.hitCooldown = Math.max(0, rock.hitCooldown - dt);
      rock.nearCooldown = Math.max(0, rock.nearCooldown - dt);
      if (rock.mesh.position.z > recycleZ) {
        this.respawnAhead(rock.mesh, playerPos.z, 480 - 120 * this.difficulty, 760 - 200 * this.difficulty);
        if (Math.random() < 0.3) rock.mesh.position.x *= 1.7; // quelques rochers hors chenal
      }
      rock.mesh.position.y = waveHeight(rock.mesh.position.x, rock.mesh.position.z, t, amp) - 0.4;
    }

    for (const isl of this.islands) {
      isl.hitCooldown = Math.max(0, isl.hitCooldown - dt);
      if (isl.mesh.position.z > recycleZ) {
        this.respawnAhead(isl.mesh, playerPos.z, 520, 840);
        isl.mesh.position.x = (Math.random() < 0.5 ? -1 : 1) * rand(58, 100);
        this._randomizeIsland(isl); // nouvelle apparition = nouvelle rotation/échelle/miroir
      }
      // Îlot GLB = « île volante » à cône rocheux (14,4 u de haut) : enfoncement profond pour planter
      // la roche dans l'océan ; fallback procédural : léger enfoncement classique.
      isl.mesh.position.y = isl.isGLB
        ? -5.1 * (isl.scaleAbs || 1) // l'eau arrive au bord du sable, tout le rocher est immergé
        : waveHeight(isl.mesh.position.x, isl.mesh.position.z, t, amp) * 0.35 - 0.9 * (isl.scaleAbs || 1);
    }

    for (const ring of this.rings) {
      ring.cooldown = Math.max(0, ring.cooldown - dt);
      if (ring.mesh.position.z > recycleZ) this.respawnAhead(ring.mesh, playerPos.z, 500 - 120 * this.difficulty, 800 - 200 * this.difficulty);
      const h = waveHeight(ring.mesh.position.x, ring.mesh.position.z, t, amp);
      ring.mesh.position.y = h + 3.1 + Math.sin(t * 1.6 + ring.phase) * 0.35;
      ring.torus.rotation.y = t * 0.9 + ring.phase;
      ring.torus.rotation.x = Math.sin(t * 0.7 + ring.phase) * 0.25;
      ring.core.rotation.y = -t * 1.4;
      const pulse = 1 + Math.sin(t * 3 + ring.phase) * 0.12;
      ring.core.scale.setScalar(pulse);
      // Tonneau de rhum tournant au centre de l'anneau
      if (ring.barrel) {
        ring.barrel.rotation.y = t * 0.8 + ring.phase;
        ring.barrel.rotation.z = Math.sin(t * 1.3 + ring.phase) * 0.18;
        ring.barrel.position.y = Math.sin(t * 1.7 + ring.phase) * 0.22;
      }
      ring.mesh.visible = ring.cooldown <= 0;
    }

    for (const siren of this.sirens) {
      if (siren.mesh.position.z > recycleZ) this.respawnAhead(siren.mesh, playerPos.z, 560 - 140 * this.difficulty, 860 - 220 * this.difficulty);
      const h = waveHeight(siren.mesh.position.x, siren.mesh.position.z, t, amp);
      siren.mesh.position.y = h + 0.3;
      siren.discMat.opacity = 0.22 + Math.sin(t * 2 + siren.phase) * 0.09;
      const s = 1 + Math.sin(t * 1.4 + siren.phase) * 0.03;
      siren.mesh.scale.set(s, 1, s);
      // Oscillation de chant : la sirène tangue et hoche doucement sur les vagues
      if (siren.model) {
        siren.model.position.y = -0.75 + Math.sin(t * 1.4 + siren.phase) * 0.12;
        siren.model.rotation.z = Math.sin(t * 0.9 + siren.phase) * 0.10;
        siren.model.rotation.x = Math.sin(t * 1.25 + siren.phase * 1.7) * 0.06;
        siren.model.rotation.y = Math.sin(t * 0.5 + siren.phase) * 0.35;
      }
      // Halo rose/cyan pulsant en Tempête Électrique
      if (siren.haloMat) {
        if (stormy) {
          const k = (Math.sin(t * 2.2 + siren.phase) + 1) / 2;
          siren.haloMat.color.lerpColors(SIREN_PINK, SIREN_CYAN, k);
          siren.haloMat.opacity = 0.22 + Math.sin(t * 5 + siren.phase) * 0.08;
        } else {
          siren.haloMat.opacity *= 0.9;
        }
      }
      // Rayon vertical + notes en orbite autour de la sirène
      if (siren.beamMat) {
        siren.beamMat.opacity = stormy ? 0.16 + Math.sin(t * 3 + siren.phase) * 0.04 : 0.035;
        siren.beamMat.color.lerpColors(SIREN_PINK, SIREN_CYAN, stormy ? (Math.sin(t * 2.2 + siren.phase) + 1) / 2 : 0.25);
      }
      for (const note of siren.notes || []) {
        const a = t * note.speed + note.phase;
        note.spr.position.set(Math.cos(a) * note.radius, note.height + Math.sin(t * 1.3 + note.phase * 2) * 0.5, Math.sin(a) * note.radius);
      }
    }

    for (const bottle of this.bottles) {
      bottle.cooldown = Math.max(0, bottle.cooldown - dt);
      if (bottle.mesh.position.z > recycleZ) this.respawnAhead(bottle.mesh, playerPos.z, 420 - 100 * this.difficulty, 780 - 180 * this.difficulty);
      const h = waveHeight(bottle.mesh.position.x, bottle.mesh.position.z, t, amp);
      bottle.mesh.position.y = h + 0.35 + Math.sin(t * 1.8 + bottle.phase) * 0.14;
      bottle.mesh.rotation.y = t * 0.35 + bottle.phase;
      bottle.mesh.rotation.x = Math.sin(t * 1.4 + bottle.phase) * 0.12;
      bottle.mesh.visible = bottle.cooldown <= 0;
    }

    // Invader easter egg : flotte et pivote au-dessus des vagues jusqu'à être touché
    if (this.invader && !this.invader.collected) {
      const im = this.invader.mesh;
      if (im.position.z > recycleZ) {
        im.position.x = rand(-28, 28);
        im.position.z = playerPos.z - rand(650, 1000);
      }
      im.position.y = waveHeight(im.position.x, im.position.z, t, amp) + 4.6 + Math.sin(t * 1.4) * 0.5;
      im.rotation.y = t * 0.5;
      im.rotation.z = Math.sin(t * 1.1) * 0.07;
    }

    // Portes de régate : flottent sur les vagues, la prochaine est surlignée
    let nextGate = null;
    let nextGateDist = Infinity;
    for (const gate of this.gates) {
      if (gate.mesh.position.z > recycleZ) {
        gate.mesh.position.x = rand(-32, 32);
        gate.mesh.position.z = playerPos.z - rand(520, 820);
        gate.passed = false;
      }
      const h = waveHeight(gate.mesh.position.x, gate.mesh.position.z, t, amp);
      gate.mesh.position.y = h + 0.2;
      gate.mesh.rotation.x = Math.sin(t * 1.2 + gate.phase) * 0.06;
      gate.mesh.rotation.z = Math.cos(t * 1.1 + gate.phase) * 0.06;
      const ahead = playerPos.z - gate.mesh.position.z;
      if (ahead > 0 && ahead < nextGateDist) { nextGateDist = ahead; nextGate = gate; }
    }
    for (const gate of this.gates) {
      gate.beamMat.opacity = gate === nextGate ? 0.2 + Math.sin(t * 4) * 0.06 : 0.07;
    }

    // Kraken : surgissement périodique (~45 s), approche, répulsion au Turbo/Corne, frappe sinon
    const K = this.kraken;
    if (K) {
      if (this.krakenArmed && !K.active && !K.sinking && !K.display) {
        this._krakenTimer -= dt;
        if (this._krakenTimer <= 0) this.triggerKraken(playerPos.x, playerPos.z, playerYaw);
      }
      if (K.active) {
        const m = K.mesh;
        const targetY = waveHeight(m.position.x, m.position.z, t, amp) - 1.2;
        m.position.y += (targetY - m.position.y) * Math.min(1, dt * 0.9);
        m.rotation.y = Math.atan2(playerPos.x - m.position.x, playerPos.z - m.position.z);
        m.rotation.z = Math.sin(t * 0.9) * 0.06;
        for (const tn of K.tentacles) {
          tn.mesh.rotation.x = tn.baseRx + Math.sin(t * 1.7 + tn.phase) * 0.28;
          tn.mesh.rotation.z = tn.baseRz + Math.cos(t * 1.3 + tn.phase) * 0.28;
        }
        for (const em of K.eyeMats) em.emissiveIntensity = 1.6 + Math.sin(t * 4) * 0.7;
        if (!K.display) {
          const dx = playerPos.x - m.position.x;
          const dz = playerPos.z - m.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 15) {
            const sp = (2.4 * dt) / dist;
            m.position.x += dx * sp;
            m.position.z += dz * sp;
          }
          if (shielded && dist < 26) {
            K.active = false;
            K.sinking = true;
            this._krakenTimer = rand(40, 55);
            this.krakenEvent = 'repelled';
          } else if (dist < 13 && !K.hitDone) {
            K.hitDone = true;
            K.linger = 1.5; // il reste dressé, bien solide, avant de replonger
            K.lunge = 1;
            this.krakenEvent = 'hit';
          } else if (dist > 75 && !K.hitDone) {
            K.hitDone = true; K.linger = 0; // semé : il replonge au lieu de rester planté là
          }
          if (K.hitDone && K.active) {
            K.linger -= dt;
            if (K.linger <= 0) {
              K.active = false;
              K.sinking = true;
              this._krakenTimer = rand(35, 50);
            }
          }
        }
      }
      // Coup de tentacule vers l'avant, puis recul et secousse quand on le percute
      K.lunge = Math.max(0, (K.lunge || 0) - dt * 1.6);
      K.mesh.rotation.x = Math.sin(K.lunge * Math.PI) * 0.42;
      if (K.jolt > 0.01) {
        K.mesh.position.x += (K.kx || 0) * K.jolt * dt;
        K.mesh.position.z += (K.kz || 0) * K.jolt * dt;
        K.mesh.rotation.z += Math.sin(t * 38) * 0.16 * K.jolt;
        K.jolt *= Math.exp(-dt * 3.2);
      } else K.jolt = 0;
      if (K.sinking) {
        K.mesh.position.y -= dt * 3;
        K.mesh.rotation.z += dt * 0.2;
        if (K.mesh.position.y < -9) {
          K.mesh.visible = false;
          K.sinking = false;
          K.mesh.rotation.z = 0;
        }
      }
    }

    this._updateFauna(dt, t, playerPos, amp, stormy, playerYaw, playerSpeedKn, turboOn, cameraPos);
    this._updateFinish(dt, t);

    for (const buoy of this.buoys) {
      if (buoy.mesh.position.z > recycleZ) buoy.mesh.position.z -= 28 * 55;
      const h = waveHeight(buoy.mesh.position.x, buoy.mesh.position.z, t, amp);
      buoy.mesh.position.y = h + 0.2;
      buoy.mesh.rotation.x = Math.sin(t * 1.3 + buoy.mesh.position.z) * 0.14;
      buoy.mesh.rotation.z = Math.cos(t * 1.1 + buoy.mesh.position.x) * 0.14;
    }
  }
}
