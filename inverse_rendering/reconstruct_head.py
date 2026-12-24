#!/usr/bin/env python3
"""
Shaolin Soccer 3D — Photometric Inverse Rendering Head Pipeline
從單張角色正面人像反推出完整的 PBR 3D 頭模 (.glb)：
  1. 3DMM 先驗解剖臉部網格 (眉骨 / 眼窩 / 鼻樑 / 鼻翼 / 顴骨 / 嘴唇 / 下顎位移)
  2. 9-Band Spherical Harmonics (球諧函數) 最小二乘光照估計與 De-lighting -> 純淨 Albedo Map
  3. 幾何斜率 + 高頻 Shape-from-Shading 梯度 -> Tangent-Space Normal Map
  4. 臉部解剖 T-Zone 汗水/油脂高光分佈 -> glTF PBR Metallic-Roughness Map
  5. 打包成含完整三張 PBR 貼圖與法線/切線的標準 glTF 2.0 Binary (.glb)

用法:
  python3 reconstruct_head.py --hero sing --input photos/sing.png --backend inverse_pbr
  python3 reconstruct_head.py --hero sing --input deca_out/sing.obj --backend deca
"""

import argparse
import io
import json
import math
import struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

DEFAULT_OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "heads"


def face_depth_field(u, v):
    """
    3DMM 風格的參數化人臉解剖深度場 (u, v in [0, 1], center=(0.5, 0.5))。
    回傳每個正面點的前凸位移量 (meters)，塑造眉骨、眼窩、鼻樑、顴骨、嘴唇、下巴。
    """
    x = (u - 0.5) * 2.0  # -1..1 (左到右)
    y = (0.5 - v) * 2.0  # -1..1 (下到上)

    # 1. 基礎臉部橢圓遮罩
    mask = np.exp(-((x / 0.78) ** 2 + (y / 0.88) ** 2) * 1.4)

    # 2. 眉骨隆起 (brow ridge)
    brow = 0.032 * np.exp(-((y - 0.22) / 0.09) ** 2) * np.exp(-((np.abs(x) - 0.24) / 0.22) ** 2)

    # 3. 雙眼眼窩凹陷 (eye sockets)
    eye_l = -0.042 * np.exp(-(((x + 0.24) / 0.13) ** 2 + ((y - 0.09) / 0.085) ** 2))
    eye_r = -0.042 * np.exp(-(((x - 0.24) / 0.13) ** 2 + ((y - 0.09) / 0.085) ** 2))

    # 4. 立體鼻樑與鼻尖 (nose bridge + tip + nostrils)
    nose_bridge = 0.095 * np.exp(-((x / 0.095) ** 2)) * np.exp(-(((y + 0.04) / 0.22) ** 2))
    nose_tip = 0.075 * np.exp(-((x / 0.09) ** 2 + ((y + 0.18) / 0.08) ** 2))
    nose_wing = 0.025 * np.exp(-(((np.abs(x) - 0.11) / 0.06) ** 2 + ((y + 0.21) / 0.055) ** 2))

    # 5. 顴骨微隆 (cheekbones)
    cheek_l = 0.030 * np.exp(-(((x + 0.34) / 0.18) ** 2 + ((y + 0.11) / 0.15) ** 2))
    cheek_r = 0.030 * np.exp(-(((x - 0.34) / 0.18) ** 2 + ((y + 0.11) / 0.15) ** 2))

    # 6. 上下嘴唇立體弧度 + 人中微凹
    philtrum = -0.014 * np.exp(-((x / 0.055) ** 2 + ((y + 0.30) / 0.045) ** 2))
    upper_lip = 0.034 * np.exp(-((x / 0.18) ** 2 + ((y + 0.37) / 0.042) ** 2))
    lower_lip = 0.038 * np.exp(-((x / 0.16) ** 2 + ((y + 0.45) / 0.048) ** 2))
    mouth_crease = -0.022 * np.exp(-((x / 0.17) ** 2 + ((y + 0.41) / 0.018) ** 2))

    # 7. 下巴前凸 (chin)
    chin = 0.045 * np.exp(-((x / 0.19) ** 2 + ((y + 0.68) / 0.13) ** 2))

    return (brow + eye_l + eye_r + nose_bridge + nose_tip + nose_wing +
            cheek_l + cheek_r + philtrum + upper_lip + lower_lip + mouth_crease + chin) * mask


def estimate_sh_delighting(img_rgb: np.ndarray, depth_map: np.ndarray):
    """
    9 階球諧函數 (Spherical Harmonics) 逆向光照估計與 De-lighting：
    由深度圖推算表面法線 -> 最小二乘解出環境光照係數 L_0..L_8 -> 去除原照片方向性陰影，還原純 Albedo。
    """
    h, w, _ = img_rgb.shape
    # 由深度場計算平滑表面法線 (nx, ny, nz)
    gy, gx = np.gradient(depth_map)
    scale = 26.0
    nx = -gx * scale
    ny = gy * scale
    nz = np.ones_like(depth_map)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= nlen; ny /= nlen; nz /= nlen

    # 疊加球面基底法線讓側臉光影過渡更自然
    yy, xx = np.mgrid[0:h, 0:w]
    sx = (xx / w - 0.5) * 1.65
    sy = (0.5 - yy / h) * 1.65
    sz = np.sqrt(np.clip(1.0 - np.clip(sx * sx + sy * sy, 0.0, 0.92), 0.08, 1.0))
    nx = nx * 0.45 + sx * 0.55
    ny = ny * 0.45 + sy * 0.55
    nz = nz * 0.45 + sz * 0.55
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= nlen; ny /= nlen; nz /= nlen

    # 臉部核心取樣遮罩（避免背景干擾球諧光照估計）
    face_mask = (sx * sx + sy * sy) < 0.58

    # 構建 9 階球諧基底 Y_0..Y_8
    Y = np.stack([
        np.ones_like(nx),
        ny,
        nz,
        nx,
        nx * ny,
        ny * nz,
        3.0 * nz * nz - 1.0,
        nx * nz,
        nx * nx - ny * ny,
    ], axis=-1)  # (H, W, 9)

    lum = (0.299 * img_rgb[..., 0] + 0.587 * img_rgb[..., 1] + 0.114 * img_rgb[..., 2])
    A = Y[face_mask]
    b = lum[face_mask]

    # Ridge regularized least squares (穩定估計低頻光照場)
    reg = np.eye(9) * 18.0
    reg[0, 0] = 0.01
    sh_coeffs = np.linalg.solve(A.T @ A + reg, A.T @ b)

    shading = np.tensordot(Y, sh_coeffs, axes=([-1], [0]))
    mean_sh = float(np.mean(shading[face_mask])) + 1e-5
    # 正規化光照比例並限制極端增益，避免把暗部雜訊拉爆
    rel_light = np.clip(shading / mean_sh, 0.68, 1.42)
    delit = np.clip(img_rgb / rel_light[..., None], 0.0, 1.0)
    # 混合 72% 去光照 Albedo + 28% 原圖保留自然膚色層次
    albedo = np.clip(delit * 0.72 + img_rgb * 0.28, 0.0, 1.0)
    return albedo, sh_coeffs


def build_pbr_maps(img_path: Path, tex_size=512):
    """從單張正面人像生成 (albedo_png, normal_png, rough_png, height_map_np)。"""
    img = Image.open(img_path).convert("RGB")
    # 居中裁切正方形
    w0, h0 = img.size
    side = min(w0, h0)
    left = (w0 - side) // 2
    top = (h0 - side) // 2
    img = img.crop((left, top, left + side, top + side)).resize((tex_size, tex_size), Image.Resampling.LANCZOS)
    rgb = np.asarray(img, dtype=np.float32) / 255.0

    # 1. 3DMM 先驗解剖深度圖 + 高頻細節融合
    vv, uu = np.mgrid[0:tex_size, 0:tex_size]
    u = uu / (tex_size - 1.0)
    v = vv / (tex_size - 1.0)
    prior_depth = face_depth_field(u, v).astype(np.float32)

    # 高通亮度細節 (Shape-from-Shading micro-relief: 眉弓、眼瞼、嘴角、毛孔)
    gray_img = img.convert("L")
    blur_img = gray_img.filter(ImageFilter.GaussianBlur(radius=6))
    high_pass = (np.asarray(gray_img, dtype=np.float32) - np.asarray(blur_img, dtype=np.float32)) / 255.0
    combined_height = prior_depth + high_pass * 0.016

    # 2. 9-Band Spherical Harmonics De-lighting -> 純淨 Albedo Map
    albedo_np, sh_coeffs = estimate_sh_delighting(rgb, prior_depth)

    # 3. 切線空間 Normal Map (Tangent-Space Normal)
    gy, gx = np.gradient(combined_height)
    strength = 42.0
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(combined_height)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= nlen; ny /= nlen; nz /= nlen
    normal_rgb = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    normal_rgb = np.clip(normal_rgb * 255.0, 0, 255).astype(np.uint8)

    # 4. PBR Metallic-Roughness Map (glTF: G = Roughness, B = Metallic)
    # T-Zone (額頭、鼻樑、顴骨、嘴唇) 較低粗糙度呈現運動汗水/油光，其餘皮膚與髮絲較霧面
    x = (u - 0.5) * 2.0
    y = (0.5 - v) * 2.0
    t_zone = (
        np.exp(-((x / 0.14) ** 2 + ((y + 0.08) / 0.25) ** 2)) +  # 鼻樑
        0.75 * np.exp(-((x / 0.42) ** 2 + ((y - 0.42) / 0.18) ** 2)) +  # 額頭
        0.65 * np.exp(-(((np.abs(x) - 0.34) / 0.16) ** 2 + ((y + 0.12) / 0.14) ** 2)) +  # 顴骨
        0.85 * np.exp(-((x / 0.18) ** 2 + ((y + 0.41) / 0.07) ** 2))  # 嘴唇
    )
    roughness = np.clip(0.72 - np.clip(t_zone, 0.0, 1.0) * 0.36, 0.26, 0.85)
    mr_rgb = np.zeros((tex_size, tex_size, 3), dtype=np.uint8)
    mr_rgb[..., 1] = (roughness * 255.0).astype(np.uint8)  # G = Roughness
    mr_rgb[..., 2] = 10  # B = Metallic (~0.04)

    def to_png_bytes(arr_u8):
        buf = io.BytesIO()
        Image.fromarray(arr_u8, mode="RGB").save(buf, format="PNG", optimize=True)
        return buf.getvalue()

    albedo_u8 = np.clip(albedo_np * 255.0, 0, 255).astype(np.uint8)
    return to_png_bytes(albedo_u8), to_png_bytes(normal_rgb), to_png_bytes(mr_rgb), combined_height, sh_coeffs


def build_sculpted_head_mesh(height_map: np.ndarray, lat_seg=44, lon_seg=56):
    """建立 3DMM 解剖雕刻人頭網格，融合深度圖位移並重新計算平滑頂點法線。"""
    h_tex, w_tex = height_map.shape
    num_v = (lat_seg + 1) * (lon_seg + 1)
    pos = np.zeros((num_v, 3), dtype=np.float32)
    uv = np.zeros((num_v, 2), dtype=np.float32)

    idx_v = 0
    for i in range(lat_seg + 1):
        v = i / lat_seg
        phi = v * math.pi
        sin_p, cos_p = math.sin(phi), math.cos(phi)
        for j in range(lon_seg + 1):
            u = j / lon_seg
            theta = (u - 0.5) * 2.0 * math.pi
            nx = sin_p * math.sin(theta)
            ny = cos_p
            nz = sin_p * math.cos(theta)

            # 下顎線條與顱骨自然比例
            jaw = 1.0 - max(0.0, -ny) * 0.24
            px = nx * 0.40 * jaw
            py = ny * 0.49
            pz = nz * 0.44

            # 正面平面 UV 投影 (面向 +Z)
            if nz > -0.05:
                fu = float(np.clip(0.5 + (px / 0.76), 0.02, 0.98))
                fv = float(np.clip(0.5 - (py / 0.92), 0.02, 0.98))
                # 採樣 3DMM + SFS 位移場施加真實 3D 幾何起伏
                tx = int(fu * (w_tex - 1))
                ty = int(fv * (h_tex - 1))
                front_fade = max(0.0, min(1.0, (nz + 0.05) / 0.35))
                disp = float(height_map[ty, tx]) * front_fade * 1.15
                pz += disp
            else:
                fu = 0.03 if px < 0 else 0.97
                fv = float(np.clip(0.5 - (py / 0.96), 0.02, 0.98))

            pos[idx_v] = (px, py, pz)
            uv[idx_v] = (fu, fv)
            idx_v += 1

    indices = []
    for i in range(lat_seg):
        for j in range(lon_seg):
            a = i * (lon_seg + 1) + j
            b = a + (lon_seg + 1)
            indices.extend([a, b, a + 1, b, b + 1, a + 1])
    indices_arr = np.array(indices, dtype=np.uint16)

    # 依實際位移後的三角形重新計算平滑頂點法線
    norms = np.zeros_like(pos)
    tris = indices_arr.reshape(-1, 3)
    v0 = pos[tris[:, 0]]
    v1 = pos[tris[:, 1]]
    v2 = pos[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    np.add.at(norms, tris[:, 0], fn)
    np.add.at(norms, tris[:, 1], fn)
    np.add.at(norms, tris[:, 2], fn)
    nlen = np.linalg.norm(norms, axis=1, keepdims=True) + 1e-6
    norms /= nlen

    return pos, norms, uv, indices_arr


def write_pbr_glb(out_path: Path, pos: np.ndarray, norms: np.ndarray, uv: np.ndarray, indices: np.ndarray,
                  albedo_png: bytes, normal_png: bytes, mr_png: bytes):
    """封裝完整三貼圖 PBR (BaseColor + Normal + MetallicRoughness) glTF 2.0 Binary (.glb)。"""
    def pad4(b: bytes) -> bytes:
        rem = len(b) % 4
        return b + (b"\x00" * (4 - rem) if rem else b"")

    pos_b = pos.astype("<f4").tobytes()
    norm_b = norms.astype("<f4").tobytes()
    uv_b = uv.astype("<f4").tobytes()
    idx_b = indices.astype("<u2").tobytes()

    raw_chunks = [pos_b, norm_b, uv_b, idx_b, albedo_png, normal_png, mr_png]
    offsets, lengths, padded = [], [], []
    cur = 0
    for c in raw_chunks:
        offsets.append(cur)
        lengths.append(len(c))
        p = pad4(c)
        padded.append(p)
        cur += len(p)
    bin_blob = b"".join(padded)

    gltf = {
        "asset": {"version": "2.0", "generator": "ShaolinSoccer3D-PhotometricInverseRendering"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "InverseRenderedHead"}],
        "meshes": [{
            "primitives": [{
                "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                "indices": 3,
                "material": 0,
            }]
        }],
        "materials": [{
            "name": "InverseRenderedSkinPBR",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicRoughnessTexture": {"index": 2},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": 1, "scale": 1.35},
        }],
        "textures": [{"source": 0}, {"source": 1}, {"source": 2}],
        "images": [
            {"bufferView": 4, "mimeType": "image/png"},
            {"bufferView": 5, "mimeType": "image/png"},
            {"bufferView": 6, "mimeType": "image/png"},
        ],
        "buffers": [{"byteLength": len(bin_blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": offsets[0], "byteLength": lengths[0], "target": 34962},
            {"buffer": 0, "byteOffset": offsets[1], "byteLength": lengths[1], "target": 34962},
            {"buffer": 0, "byteOffset": offsets[2], "byteLength": lengths[2], "target": 34962},
            {"buffer": 0, "byteOffset": offsets[3], "byteLength": lengths[3], "target": 34963},
            {"buffer": 0, "byteOffset": offsets[4], "byteLength": lengths[4]},
            {"buffer": 0, "byteOffset": offsets[5], "byteLength": lengths[5]},
            {"buffer": 0, "byteOffset": offsets[6], "byteLength": lengths[6]},
        ],
        "accessors": [
            {
                "bufferView": 0, "componentType": 5126, "count": len(pos), "type": "VEC3",
                "min": pos.min(axis=0).tolist(), "max": pos.max(axis=0).tolist(),
            },
            {"bufferView": 1, "componentType": 5126, "count": len(norms), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": len(uv), "type": "VEC2"},
            {"bufferView": 3, "componentType": 5123, "count": len(indices), "type": "SCALAR"},
        ],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    json_hdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    bin_hdr = struct.pack("<II", len(bin_blob), 0x004E4942)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + json_hdr + json_bytes + bin_hdr + bin_blob)


def run_inverse_pbr(input_path: Path, out_path: Path):
    albedo_png, normal_png, mr_png, height_map, sh = build_pbr_maps(input_path)
    pos, norms, uv, indices = build_sculpted_head_mesh(height_map)
    write_pbr_glb(out_path, pos, norms, uv, indices, albedo_png, normal_png, mr_png)
    print(f"[inverse_pbr] {input_path.name} -> {out_path.name} ({out_path.stat().st_size // 1024} KB) | SH0={sh[0]:.2f}, SH_dir=({sh[3]:.2f},{sh[1]:.2f},{sh[2]:.2f})")


def run_trimesh_normalize(input_path: Path, out_path: Path, backend: str):
    try:
        import trimesh
    except ImportError:
        raise SystemExit(f"[{backend}] 請先安裝 trimesh: pip install trimesh")
    mesh = trimesh.load(str(input_path), force="scene")
    bounds = mesh.bounds
    center = (bounds[0] + bounds[1]) * 0.5
    size = bounds[1] - bounds[0]
    scale = 0.92 / max(float(size.max()), 1e-5)
    mesh.apply_translation(-center)
    mesh.apply_scale(scale)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    mesh.export(str(out_path))
    print(f"[{backend}] Normalized -> {out_path}")


def main():
    parser = argparse.ArgumentParser(description="Shaolin Soccer 3D Photometric Inverse Rendering Head Builder")
    parser.add_argument("--hero", required=True, choices=["sing", "ironhead", "wheel", "thunder", "ghost", "mui"])
    parser.add_argument("--input", required=True, help="正面人像 (.png/.jpg) 或 DECA/Hunyuan3D .obj/.glb")
    parser.add_argument("--backend", default="inverse_pbr", choices=["inverse_pbr", "photo_proj", "deca", "hunyuan3d"])
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    in_path = Path(args.input)
    if not in_path.exists():
        raise SystemExit(f"找不到輸入檔案: {in_path}")
    out_path = Path(args.out) if args.out else (DEFAULT_OUT_DIR / f"{args.hero}.glb")

    if args.backend in ("inverse_pbr", "photo_proj"):
        run_inverse_pbr(in_path, out_path)
    else:
        run_trimesh_normalize(in_path, out_path, args.backend)


if __name__ == "__main__":
    main()
