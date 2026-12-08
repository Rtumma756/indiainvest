# quantize_glb.py — shrink public/auri/auri-body.glb for the bundle budget.
#
# The lazy three chunk alone is ~180 KB gzip; the total AURI budget is
# <=200 KB gzip, so the GLB must land at ~<=20 KB gzip. The raw Blender
# export is ~69 KB raw / ~54 KB gzip — too big. This post-processor:
#   1. Drops NORMAL accessors (the loader recomputes smooth normals with
#      computeVertexNormals — the mesh is indexed with shared vertices,
#      so the recomputed normals are smooth).
#   2. Drops TEXCOORD accessors (no textures).
#   3. Quantizes POSITION float32 -> uint16 normalized, KHR_mesh_quantization
#      style (accessor min/max carry the dequantization range).
#   4. Keeps INDEX as uint16, repacks the BIN chunk from scratch.
# The raw export is kept at docs/auri-lookdev/blender/auri-body-raw.glb.
#
# Run: python3 docs/auri-lookdev/blender/quantize_glb.py
# (run after build_auri_body.py; re-run after any re-export)

import json
import os
import struct

ROOT = os.path.expanduser("~/workspace/indiainvest")
SRC = os.path.join(ROOT, "public/auri/auri-body.glb")
RAW_KEEP = os.path.join(ROOT, "docs/auri-lookdev/blender/auri-body-raw.glb")


def read_glb(path):
    data = open(path, "rb").read()
    assert data[:4] == b"glTF", "not a GLB"
    _ver, length = struct.unpack("<II", data[4:12])
    assert length == len(data), "truncated GLB"
    clen, ctype = struct.unpack("<II", data[12:20])
    assert ctype == 0x4E4F534A, "first chunk is not JSON"
    js = json.loads(data[20 : 20 + clen])
    off = 20 + clen
    blen, btype = struct.unpack("<II", data[off : off + 8])
    assert btype == 0x004E4942, "second chunk is not BIN"
    bin_data = data[off + 8 : off + 8 + blen]
    return js, bin_data


def accessor_data(js, bin_data, acc_idx):
    acc = js["accessors"][acc_idx]
    bv = js["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    comp = acc["componentType"]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    count = acc["count"]
    if comp == 5126:  # FLOAT
        fmt = "<%df" % (count * ncomp)
        return list(struct.unpack_from(fmt, bin_data, off)), ncomp
    if comp == 5123:  # UNSIGNED_SHORT
        fmt = "<%dH" % (count * ncomp)
        return list(struct.unpack_from(fmt, bin_data, off)), ncomp
    if comp == 5125:  # UNSIGNED_INT
        fmt = "<%dI" % (count * ncomp)
        return list(struct.unpack_from(fmt, bin_data, off)), ncomp
    raise ValueError(f"unsupported componentType {comp}")


def main():
    js, bin_data = read_glb(SRC)
    os.makedirs(os.path.dirname(RAW_KEEP), exist_ok=True)
    # keep the raw export for reference / re-quantizing
    with open(SRC, "rb") as f, open(RAW_KEEP, "wb") as g:
        g.write(f.read())

    new_bin = bytearray()
    new_bvs = []
    new_accs = []

    def add_buffer_view(blob: bytes):
        # 4-byte align
        while len(new_bin) % 4:
            new_bin.append(0)
        off = len(new_bin)
        new_bin.extend(blob)
        new_bvs.append({"buffer": 0, "byteOffset": off, "byteLength": len(blob)})
        return len(new_bvs) - 1

    for mesh in js.get("meshes", []):
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            # --- POSITION: quantize float32 -> uint16 normalized ---
            pos_idx = attrs["POSITION"]
            vals, ncomp = accessor_data(js, bin_data, pos_idx)
            assert ncomp == 3
            count = js["accessors"][pos_idx]["count"]
            mins = [min(vals[i * 3 + k] for i in range(count)) for k in range(3)]
            maxs = [max(vals[i * 3 + k] for i in range(count)) for k in range(3)]
            q = bytearray()
            for i in range(count):
                for k in range(3):
                    span = maxs[k] - mins[k]
                    v = 0 if span == 0 else (vals[i * 3 + k] - mins[k]) / span
                    q += struct.pack("<H", round(v * 65535))
            bv = add_buffer_view(bytes(q))
            new_accs.append(
                {
                    "bufferView": bv,
                    "componentType": 5123,
                    "count": count,
                    "type": "VEC3",
                    "normalized": True,
                    "min": mins,
                    "max": maxs,
                }
            )
            prim["attributes"] = {"POSITION": len(new_accs) - 1}
            # --- INDEX: keep uint16 ---
            idx_acc = js["accessors"][prim["indices"]]
            idx_vals, _ = accessor_data(js, bin_data, prim["indices"])
            assert max(idx_vals) < 65536, "index overflow for uint16"
            bv = add_buffer_view(struct.pack("<%dH" % len(idx_vals), *idx_vals))
            new_accs.append(
                {
                    "bufferView": bv,
                    "componentType": 5123,
                    "count": len(idx_vals),
                    "type": "SCALAR",
                }
            )
            prim["indices"] = len(new_accs) - 1
            # NORMAL / TEXCOORD / anything else: dropped

    js["accessors"] = new_accs
    js["bufferViews"] = new_bvs
    js["buffers"] = [{"byteLength": len(new_bin)}]
    js["extensionsUsed"] = ["KHR_mesh_quantization"]

    json_bytes = json.dumps(js, separators=(",", ":")).encode()
    while len(json_bytes) % 4:
        json_bytes += b" "
    while len(new_bin) % 4:
        new_bin.append(0)
    total = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    out = struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    out += struct.pack("<II", len(new_bin), 0x004E4942) + bytes(new_bin)
    with open(SRC, "wb") as f:
        f.write(out)
    print(f"quantized GLB: {SRC} ({len(out)} bytes)")
    import gzip

    print(f"gzip -9: {len(gzip.compress(out, compresslevel=9))} bytes")


main()
