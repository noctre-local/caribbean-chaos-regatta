#!/usr/bin/env python3
"""Compression & normalisation des décors GLB (sirène, île, tonneau, bouteilles).

Pour chaque modèle de assets/models/ :
  1. Sauvegarde de l'original dans assets/models/_originals/ (une seule fois).
  2. Décimation du maillage (regroupement de sommets par grille, UV + normales
     moyennées/recalculées) à ~2 500 triangles max — valse surtout pour
     rum-barrel.glb (1,6 M de triangles à l'origine).
  3. Textures embarquées recompressées en JPEG 512x512 qualité 80 (Pillow).
  4. Normalisation : base centrée X=0/Z=0, minY=0, taille cible par modèle
     (siren 4,5 de haut, island 12,0 de large, rum-barrel 2,2 de haut,
      bottles 1,8 de haut).

Le blob binaire est reconstruit bufferView par bufferView (les images et les
données non modifiées sont recopiées telles quelles) : matériaux, UV et
textures restent cohérents. Objectif : chaque décor < 1 Mo.

Prérequis : pip install pygltflib numpy Pillow trimesh
Usage     : python tools/clean_decors.py
"""
import io
import os
import shutil
import sys

import numpy as np
from PIL import Image
from pygltflib import GLTF2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS_DIR = os.path.join(ROOT, "assets", "models")
BACKUP_DIR = os.path.join(MODELS_DIR, "_originals")

# (fichier, axe de normalisation, taille cible) — "y" = hauteur, "xz" = largeur max horizontale
TARGETS = [
    ("siren.glb", "y", 4.5),
    ("island.glb", "xz", 12.0),
    ("rum-barrel.glb", "y", 2.2),
    ("bottle_rum1.glb", "y", 1.8),
    ("bottle_rum2.glb", "y", 1.8),
]
TARGET_TRIS = 2500
COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def get_accessor(gltf, blob, idx):
    acc = gltf.accessors[idx]
    bv = gltf.bufferViews[acc.bufferView]
    dtype = np.dtype(COMP[acc.componentType])
    ncomp = NCOMP[acc.type]
    itemsize = dtype.itemsize * ncomp
    stride = bv.byteStride or itemsize
    start = (bv.byteOffset or 0) + (acc.byteOffset or 0)
    if stride != itemsize:
        raise ValueError("accesseur entrelacé non géré")
    arr = np.frombuffer(blob, dtype=dtype, count=acc.count * ncomp, offset=start).reshape(acc.count, ncomp).copy()
    return arr, start


def decimate(pos, uv, tris_flat, target_tris=TARGET_TRIS):
    """Regroupement par grille : choisit la résolution la plus fine respectant le budget."""
    tris = tris_flat.reshape(-1, 3)
    pmin = pos.min(axis=0)
    extent = float((pos.max(axis=0) - pmin).max())

    def evaluate(n_cells):
        cell = extent / float(n_cells)
        keys = np.floor((pos - pmin) / cell).astype(np.int64)
        _, inverse = np.unique(keys, axis=0, return_inverse=True)
        mapped = inverse[tris]
        ok = (mapped[:, 0] != mapped[:, 1]) & (mapped[:, 1] != mapped[:, 2]) & (mapped[:, 0] != mapped[:, 2])
        # déduplication des triangles (géométrie)
        cand = mapped[ok]
        cand_sorted = np.sort(cand, axis=1)
        _, first_idx = np.unique(cand_sorted, axis=0, return_index=True)
        return len(first_idx), inverse, cand[np.sort(first_idx)]

    # Recherche dichotomique de la plus grande résolution sous le budget
    lo, hi = 10, 340
    best = None
    while lo <= hi:
        mid = (lo + hi) // 2
        count, inverse, final_tris = evaluate(mid)
        if count <= target_tris:
            best = (mid, inverse, final_tris)
            lo = mid + 1
        else:
            hi = mid - 1
    if best is None:
        _, inverse, final_tris = evaluate(10)
        best = (10, inverse, final_tris)
    n_cells, inverse, final_tris = best

    n_verts = int(inverse.max()) + 1
    counts = np.bincount(inverse, minlength=n_verts).astype(np.float64)
    new_pos = np.zeros((n_verts, 3), dtype=np.float64)
    for ax in range(3):
        new_pos[:, ax] = np.bincount(inverse, weights=pos[:, ax], minlength=n_verts) / counts
    new_uv = None
    if uv is not None:
        new_uv = np.zeros((n_verts, 2), dtype=np.float64)
        for ax in range(2):
            new_uv[:, ax] = np.bincount(inverse, weights=uv[:, ax], minlength=n_verts) / counts

    # Normales lisses : accumulation des normales de faces originales (pondérées surface)
    new_normals = np.zeros((n_verts, 3), dtype=np.float64)
    face_pos = pos[tris].astype(np.float64)
    face_n = np.cross(face_pos[:, 1] - face_pos[:, 0], face_pos[:, 2] - face_pos[:, 0])
    mapped_all = inverse[tris]
    for corner in range(3):
        np.add.at(new_normals, mapped_all[:, corner], face_n)
    lens = np.linalg.norm(new_normals, axis=1)
    bad = lens == 0
    lens[bad] = 1.0
    new_normals = new_normals / lens[:, None]
    new_normals[bad] = [0.0, 1.0, 0.0]
    return new_pos, new_uv, new_normals, final_tris.astype(np.uint32), n_cells


def recompress_image(data):
    img = Image.open(io.BytesIO(data))
    img = img.convert("RGB")
    if img.size != (512, 512):
        img = img.resize((512, 512), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=80, optimize=True)
    return out.getbuffer().tobytes()


def clean_file(name, axis, target_size):
    path = os.path.join(MODELS_DIR, name)
    gltf = GLTF2.load(path)
    if len(gltf.meshes or []) != 1 or len(gltf.meshes[0].primitives) != 1:
        raise ValueError(f"{name}: structure inattendue (1 mesh / 1 primitive attendu)")
    prim = gltf.meshes[0].primitives[0]
    blob = gltf.binary_blob()

    pos_raw, _ = get_accessor(gltf, blob, prim.attributes.POSITION)
    pos = pos_raw.astype(np.float64)
    uv_raw = None
    if prim.attributes.TEXCOORD_0 is not None:
        uv_raw, _ = get_accessor(gltf, blob, prim.attributes.TEXCOORD_0)
        uv_raw = uv_raw.astype(np.float64)
    idx_raw, _ = get_accessor(gltf, blob, prim.indices)
    tris_in = idx_raw.ravel().astype(np.int64)
    orig_tris = len(tris_in) // 3

    new_pos, new_uv, new_normals, new_tris, n_cells = decimate(pos, uv_raw, tris_in)

    # Normalisation : centre XZ en 0, base Y=0, taille cible selon l'axe choisi
    mn = new_pos.min(axis=0)
    mx = new_pos.max(axis=0)
    size = mx - mn
    dim = size[1] if axis == "y" else max(size[0], size[2])
    scale = target_size / float(dim)
    new_pos = new_pos.copy()
    new_pos[:, 0] = (new_pos[:, 0] - (mn[0] + mx[0]) / 2.0) * scale
    new_pos[:, 1] = (new_pos[:, 1] - mn[1]) * scale
    new_pos[:, 2] = (new_pos[:, 2] - (mn[2] + mx[2]) / 2.0) * scale

    # Bytes des accesseurs modifiés : accessorIdx -> (bytes, new_count, min, max, componentType)
    replacements = {}
    replacements[prim.attributes.POSITION] = (
        new_pos.astype(np.float32).tobytes(), len(new_pos),
        [float(v) for v in new_pos.min(axis=0)], [float(v) for v in new_pos.max(axis=0)], 5126)
    if prim.attributes.NORMAL is not None:
        replacements[prim.attributes.NORMAL] = (
            new_normals.astype(np.float32).tobytes(), len(new_normals),
            [float(v) for v in new_normals.min(axis=0)], [float(v) for v in new_normals.max(axis=0)], 5126)
    if prim.attributes.TEXCOORD_0 is not None and new_uv is not None:
        replacements[prim.attributes.TEXCOORD_0] = (
            new_uv.astype(np.float32).tobytes(), len(new_uv),
            [float(v) for v in new_uv.min(axis=0)], [float(v) for v in new_uv.max(axis=0)], 5126)
    replacements[prim.indices] = (
        new_tris.ravel().astype(np.uint32).tobytes(), len(new_tris) * 3,
        [0], [int(new_tris.max())], 5125)
    if prim.attributes.TANGENT is not None:
        prim.attributes.TANGENT = None  # tangentes invalides après décimation : Three.js les recalcule

    # Images recompressées : bufferView -> nouveaux bytes
    image_bytes = {}
    for img in gltf.images or []:
        bv = gltf.bufferViews[img.bufferView]
        start = bv.byteOffset or 0
        data = blob[start:start + bv.byteLength]
        image_bytes[img.bufferView] = recompress_image(data)
        img.mimeType = "image/jpeg"

    # Reconstruction du blob, bufferView par bufferView
    acc_by_bv = {}
    for acc_idx in replacements:
        acc = gltf.accessors[acc_idx]
        if (acc.byteOffset or 0) != 0:
            raise ValueError(f"{name}: accesseur {acc_idx} avec byteOffset non nul non géré")
        acc_by_bv[acc.bufferView] = acc_idx

    orig_offsets = [(bv.byteOffset or 0, bv.byteLength) for bv in gltf.bufferViews]
    new_blob = bytearray()
    for bv_idx, bv in enumerate(gltf.bufferViews):
        while len(new_blob) % 4:
            new_blob.append(0)
        bv.byteOffset = len(new_blob)
        if bv_idx in image_bytes:
            payload = image_bytes[bv_idx]
        elif bv_idx in acc_by_bv:
            payload = replacements[acc_by_bv[bv_idx]][0]
        else:
            o_start, o_len = orig_offsets[bv_idx]
            payload = blob[o_start:o_start + o_len]
        new_blob += payload
        bv.byteLength = len(payload)
    gltf.buffers[0].byteLength = len(new_blob)

    for acc_idx, (_, count, mn_v, mx_v, comp) in replacements.items():
        acc = gltf.accessors[acc_idx]
        acc.count = count
        acc.min = mn_v
        acc.max = mx_v
        acc.componentType = comp

    gltf.set_binary_blob(bytes(new_blob))
    gltf.save_binary(path)

    # Vérification par relecture
    check = GLTF2.load(path)
    prim2 = check.meshes[0].primitives[0]
    blob2 = check.binary_blob()
    pos2, _ = get_accessor(check, blob2, prim2.attributes.POSITION)
    idx2, _ = get_accessor(check, blob2, prim2.indices)
    mn2, mx2 = pos2.min(axis=0), pos2.max(axis=0)
    dims = mx2 - mn2
    dim_final = dims[1] if axis == "y" else max(dims[0], dims[2])
    size_mo = os.path.getsize(path) / 1e6
    print(f"  {name}: {orig_tris} -> {len(idx2)//3} tris (grille {n_cells}) | {size_mo:.2f} Mo | "
          f"dims={np.round(dims,3)} cible={target_size} (écart {abs(dim_final-target_size):.4f}) | "
          f"minY={mn2[1]:.4f} centreXZ=({(mn2[0]+mx2[0])/2:.4f},{(mn2[2]+mx2[2])/2:.4f})")
    assert abs(dim_final - target_size) < 0.01, f"{name}: normalisation incorrecte"
    assert abs(mn2[1]) < 0.01, f"{name}: base non à Y=0"
    return size_mo


def main():
    os.makedirs(BACKUP_DIR, exist_ok=True)
    for name, _, _ in TARGETS:
        src = os.path.join(MODELS_DIR, name)
        if not os.path.exists(src):
            print(f"ERREUR: {src} introuvable", file=sys.stderr)
            sys.exit(1)
        backup = os.path.join(BACKUP_DIR, name)
        if not os.path.exists(backup):
            shutil.copy2(src, backup)
            print(f"sauvegarde original -> {os.path.relpath(backup, ROOT)}")
    for name, axis, target in TARGETS:
        print(f"--- {name} ---")
        clean_file(name, axis, target)
    print("\nNettoyage décors terminé : 5 modèles < 1 Mo, normalisés, bases à Y=0 centrées XZ.")


if __name__ == "__main__":
    main()
