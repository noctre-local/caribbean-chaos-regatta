// Allègement des décors GLB SANS mélanger les couleurs : la simplification respecte les coutures
// de la texture (meshoptimizer), contrairement à l'ancien regroupement par grille.
// Usage : npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//         node tools/decors.mjs <dossier des originaux> <dossier de sortie>
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, flatten, join, textureCompress, transformMesh } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { statSync } from 'node:fs';

const [src, out] = process.argv.slice(2);
// fichier : [axe, taille en jeu, triangles visés, texture]
const T = { 'siren.glb': ['y', 4.5, 14000, 1024], 'island.glb': ['xz', 12, 12000, 1024], 'bottle_rum1.glb': ['y', 1.8, 2500, 512], 'bottle_rum2.glb': ['y', 1.8, 2500, 512] };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const tris = (d) => d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3, 0);
for (const [f, [axis, size, target, tex]] of Object.entries(T)) {
  const d = await io.read(`${src}/${f}`);
  const before = tris(d);
  await d.transform(flatten(), join(), weld());
  await d.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, target / tris(d)), error: 0.02 }));
  await d.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [tex, tex], quality: 86 }));
  const scene = d.getRoot().listScenes()[0], b = getBounds(scene);
  const dim = axis === 'y' ? b.max[1] - b.min[1] : Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]), k = size / dim;
  const M = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -k * (b.min[0] + b.max[0]) / 2, -k * b.min[1], -k * (b.min[2] + b.max[2]) / 2, 1];
  for (const n of d.getRoot().listNodes()) if (n.getMesh()) {
    const w = n.getWorldMatrix(); transformMesh(n.getMesh(), w); transformMesh(n.getMesh(), M);
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  await io.write(`${out}/${f}`, d);
  console.log(f, before, '->', tris(d), 'triangles', Math.round(statSync(`${out}/${f}`).size / 1024) + ' Ko');
}
