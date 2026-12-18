#!/usr/bin/env python3
"""Nettoyage & normalisation des 5 modèles GLB Meshy du jeu.

Pour chaque fichier de assets/models/ (black-pearl, flying-dutchman,
pen-duick, tiki-raft, tonnerre-brule) :
  1. tiki-raft uniquement : suppression du socle plat (triangles horizontaux
     situés près du Y minimum, normale verticale ny > 0.85). Les triangles
     retirés sont remplacés par des triangles dégénérés (surface nulle,
     invisibles) afin de conserver exactement la taille du buffer d'indices
     et l'intégrité des textures embarquées.
  2. Centrage X=0 / Z=0 (bbox), ligne de flottaison à Y=0 (minY -> 0).
  3. Normalisation : plus grande dimension de la bbox = 4.0 unités.

Les ORIGINAUX sont sauvegardés dans assets/models/_originals/ (une seule fois).
Les modifications sont appliquées en patchant le blob binaire en place :
les bufferViews des textures images restent bit-à-bit identiques, et les
normales/tangentes restent valides (transformation uniforme + translation).

Prérequis : pip install pygltflib numpy
Usage      : python tools/clean_glb.py
"""
import os
import shutil
import sys

import numpy as np
from pygltflib import GLTF2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS_DIR = os.path.join(ROOT, "assets", "models")
BACKUP_DIR = os.path.join(MODELS_DIR, "_originals")
FILES = ["black-pearl.glb", "flying-dutchman.glb", "pen-duick.glb", "tiki-raft.glb", "tonnerre-brule.glb"]
TARGET_MAX_DIM = 4.0
SOCLE_FRAC = 0.055  # hauteur max (fraction de la hauteur totale) pour les triangles du socle

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def get_accessor(gltf, blob, idx):
    """Retourne (array, start, itemsize) pour un accesseur non entrelacé."""
    acc = gltf.accessors[idx]
    bv = gltf.bufferViews[acc.bufferView]
    dtype = np.dtype(COMP[acc.componentType])
    ncomp = NCOMP[acc.type]
    itemsize = dtype.itemsize * ncomp
    stride = bv.byteStride or itemsize
    start = (bv.byteOffset or 0) + (acc.byteOffset or 0)
    if stride != itemsize:
        raise ValueError(f"Accesseur entrelacé non géré (stride={stride}, item={itemsize})")
    arr = np.frombuffer(blob, dtype=dtype, count=acc.count * ncomp, offset=start).reshape(acc.count, ncomp).copy()
    return arr, start, itemsize


def clean_file(path):
    name = os.path.basename(path)
    gltf = GLTF2.load(path)
    if len(gltf.meshes or []) != 1 or len(gltf.meshes[0].primitives) != 1:
        raise ValueError(f"{name}: structure inattendue (attendu 1 mesh / 1 primitive)")
    prim = gltf.meshes[0].primitives[0]
    blob = bytearray(gltf.binary_blob())

    pos_idx = prim.attributes.POSITION
    pos, pos_start, _ = get_accessor(gltf, blob, pos_idx)
    pos = pos.astype(np.float64)
    idx_arr, idx_start, _ = get_accessor(gltf, blob, prim.indices)
    tris = idx_arr.ravel().reshape(-1, 3)

    removed = 0
    used_verts = np.arange(len(pos))
    if name == "tiki-raft.glb":
        min_y = pos[:, 1].min()
        height = pos[:, 1].max() - min_y
        tri_pos = pos[tris]
        tri_max_y = tri_pos[:, :, 1].max(axis=1)
        tri_min_y = tri_pos[:, :, 1].min(axis=1)
        tri_centroid_y = tri_pos[:, :, 1].mean(axis=1)
        tri_y_range = tri_max_y - tri_min_y
        normals = np.cross(tri_pos[:, 1] - tri_pos[:, 0], tri_pos[:, 2] - tri_pos[:, 0])
        lens = np.linalg.norm(normals, axis=1)
        lens[lens == 0] = 1.0
        ny_abs = np.abs(normals[:, 1] / lens)
        # Socle = plaque horizontale basale : (a) haut plat + normale verticale (critère principal),
        # (b) très plat et bas (bord ondulé de la flaque), (c) entièrement dans la tranche basale 2,8 %.
        socle_mask = (
            ((tri_max_y <= min_y + SOCLE_FRAC * height) & (ny_abs > 0.85))
            | ((tri_centroid_y <= min_y + 0.035 * height) & (tri_y_range <= 0.012 * height))
            | (tri_max_y <= min_y + 0.028 * height)
        )
        removed = int(socle_mask.sum())
        kept = tris[~socle_mask]
        # Padding dégénéré (indices répétés -> surface nulle, invisible)
        padded = np.empty_like(tris)
        padded[:len(kept)] = kept
        if len(kept) < len(tris):
            ghost = tris[socle_mask][:, 0]
            padded[len(kept):] = np.column_stack([ghost, ghost, ghost])
        idx_bytes = padded.ravel().astype(np.uint32).tobytes()
        blob[idx_start:idx_start + len(idx_bytes)] = idx_bytes
        used_verts = np.unique(kept.ravel())
        # Effondre les sommets orphelins du socle sur leur sommet utile le plus proche :
        # tout triangle résiduel devient dégénéré (invisible) au lieu de flotter sous la coque.
        unused = np.setdiff1d(np.arange(len(pos)), used_verts)
        if len(unused):
            ref = pos[used_verts]
            for start in range(0, len(unused), 512):
                chunk = unused[start:start + 512]
                d2 = ((pos[chunk][:, None, :] - ref[None, :, :]) ** 2).sum(axis=2)
                pos[chunk] = ref[np.argmin(d2, axis=1)]
        print(f"  socle tiki : {removed} triangles horizontaux bas supprimés (remplacés par dégénérés)")

    # BBox sur les sommets réellement utilisés (post-socle pour le tiki)
    used = pos[used_verts]
    bmin = used.min(axis=0)
    bmax = used.max(axis=0)
    size = bmax - bmin
    scale = TARGET_MAX_DIM / float(size.max())
    center_x = (bmin[0] + bmax[0]) / 2.0
    center_z = (bmin[2] + bmax[2]) / 2.0
    new_pos = pos.copy()
    new_pos[:, 0] = (pos[:, 0] - center_x) * scale
    new_pos[:, 1] = (pos[:, 1] - bmin[1]) * scale
    new_pos[:, 2] = (pos[:, 2] - center_z) * scale

    pos_bytes = new_pos.astype(np.float32).tobytes()
    blob[pos_start:pos_start + len(pos_bytes)] = pos_bytes

    # Mettre à jour les min/max des accesseurs dans le JSON GLTF
    acc_pos = gltf.accessors[pos_idx]
    acc_pos.min = [float(v) for v in new_pos.min(axis=0)]
    acc_pos.max = [float(v) for v in new_pos.max(axis=0)]
    acc_idx = gltf.accessors[prim.indices]
    acc_idx.min = [0]
    acc_idx.max = [int(new_pos.shape[0]) - 1]

    gltf.set_binary_blob(bytes(blob))
    gltf.save_binary(path)

    # Vérification par relecture
    check = GLTF2.load(path)
    prim2 = check.meshes[0].primitives[0]
    blob2 = check.binary_blob()
    pos2, _, _ = get_accessor(check, blob2, prim2.attributes.POSITION)
    used2 = pos2[used_verts] if removed else pos2
    mn, mx = used2.min(axis=0), used2.max(axis=0)
    dims = mx - mn
    print(f"  {name}: supprimés={removed} | bbox finale min={np.round(mn,4)} max={np.round(mx,4)} | "
          f"maxDim={dims.max():.4f} (cible {TARGET_MAX_DIM}) | centreXZ=({(mn[0]+mx[0])/2:.4f},{(mn[2]+mx[2])/2:.4f}) | minY={mn[1]:.4f}")
    assert abs(dims.max() - TARGET_MAX_DIM) < 1e-3, "normalisation incorrecte"
    assert abs(mn[1]) < 1e-3, "minY non nul"
    assert abs((mn[0] + mx[0]) / 2) < 1e-3 and abs((mn[2] + mx[2]) / 2) < 1e-3, "centrage incorrect"
    return removed


def main():
    os.makedirs(BACKUP_DIR, exist_ok=True)
    for name in FILES:
        path = os.path.join(MODELS_DIR, name)
        if not os.path.exists(path):
            print(f"ERREUR: {path} introuvable", file=sys.stderr)
            sys.exit(1)
        backup = os.path.join(BACKUP_DIR, name)
        if not os.path.exists(backup):
            shutil.copy2(path, backup)
            print(f"sauvegarde original -> {os.path.relpath(backup, ROOT)}")
    for name in FILES:
        print(f"--- {name} ---")
        clean_file(os.path.join(MODELS_DIR, name))
    print("\nNettoyage terminé : 5 GLB centrés (X=0,Z=0), base Y=0, longueur max = 4.0")


if __name__ == "__main__":
    main()
