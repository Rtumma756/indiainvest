# validate_auri_v3.py — verify public/auri/auri-v3.glb against the Phase 3
# redesign brief §1–§3: 20-bone skeleton, digital face (visor eyes + mouth
# morphs), 11 clips (loop clips LINEAR, one-shots CUBICSPLINE), materials,
# skinning, winding, and animation values at key frames.
# Adapted from the Phase 2 67-check validator (same JSON + re-import pattern).
# Run: blender --background --python docs/auri-lookdev/blender-v3/validate_auri_v3.py
import json
import math
import os
import struct

import bpy
from mathutils import Vector

ROOT = os.path.expanduser("~/workspace/indiainvest")
GLB = os.path.join(ROOT, "public/auri/auri-v3.glb")
RAW = os.path.join(ROOT, "docs/auri-lookdev/blender-v3/auri-v3-raw.glb")

EXPECTED_EYE_MORPHS = ["blink", "happy", "concerned", "brow_raise", "brow_lower"]
EXPECTED_MOUTH_MORPHS = ["mouth_open", "smile", "frown", "AA", "EE", "IH",
                         "OO", "UU", "MBP", "FV", "concerned", "apologetic"]
EXPECTED_CLIPS = {"idle": 6.0, "greeting": 2.5, "listening": 3.0,
                  "thinking": 3.0, "researching": 3.0, "speaking": 2.0,
                  "positive": 1.5, "negative": 2.0, "explaining": 3.0,
                  "error": 2.5, "goodbye": 2.5}
LOOP_CLIPS = {"idle", "listening", "thinking", "researching", "speaking",
              "explaining"}
EXPECTED_BONES = ["Root", "SpineBase", "SpineMid", "Head", "Antenna",
                  "TailA", "TailB", "TailC",
                  "ShoulderL", "ElbowL", "WristL",
                  "FingerThumbL", "FingerIndexL", "FingerRestL",
                  "ShoulderR", "ElbowR", "WristR",
                  "FingerThumbR", "FingerIndexR", "FingerRestR"]
# clips that must carry morph (weights) channels
MORPH_CLIPS = {"greeting", "listening", "thinking", "researching", "speaking",
               "positive", "negative", "explaining", "error", "goodbye"}

failures = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        failures.append(msg)


def glb_json(path):
    data = open(path, "rb").read()
    clen, = struct.unpack("<I", data[12:16])
    return json.loads(data[20:20 + clen]), len(data)


def main():
    js, total = glb_json(GLB)
    import gzip
    print(f"GLB size: {total} bytes ({total/1024:.1f} KiB), "
          f"gzip-9: {len(gzip.compress(open(GLB,'rb').read(), compresslevel=9))} bytes")
    raw_js, raw_total = glb_json(RAW)
    print(f"raw GLB size: {raw_total} bytes")
    check(total <= 250000, f"GLB <= 250 KB aim ({total} bytes)")

    print("extensionsUsed:", js.get("extensionsUsed"))
    check("KHR_draco_mesh_compression" in (js.get("extensionsUsed") or []),
          "Draco extension present")
    check("KHR_materials_unlit" in (js.get("extensionsUsed") or []),
          "KHR_materials_unlit extension present (eyes + mouth)")

    # --- materials ---
    for m in js.get("materials", []):
        exts = list(m.get("extensions", {}).keys())
        print(f"material {m['name']}: extensions={exts} "
              f"base={m.get('pbrMetallicRoughness', {}).get('baseColorFactor')} "
              f"emissive={m.get('emissiveFactor')} alphaMode={m.get('alphaMode')}")
    for unlit_name in ("AuriEye", "AuriMouth"):
        mat = [m for m in js["materials"] if m["name"] == unlit_name]
        check(bool(mat) and "KHR_materials_unlit" in mat[0].get("extensions", {}),
              f"{unlit_name} is KHR_materials_unlit")
        if mat:
            bc = mat[0].get("pbrMetallicRoughness", {}).get("baseColorFactor")
            # #F2A93B sRGB -> linear (0.888, 0.397, 0.044)
            check(bc is not None and abs(bc[0] - 0.888) < 0.02
                  and abs(bc[1] - 0.397) < 0.02 and abs(bc[2] - 0.044) < 0.02,
                  f"{unlit_name} baseColor is linear #F2A93B (got {bc})")
    tail = [m for m in js["materials"] if m["name"] == "AuriTail"]
    check(bool(tail) and tail[0].get("alphaMode") == "BLEND",
          "AuriTail is transparent (BLEND)")
    if tail:
        bc = tail[0].get("pbrMetallicRoughness", {}).get("baseColorFactor")
        check(bc is not None and abs(bc[3] - 0.6) < 0.02,
              f"AuriTail alpha is 0.6 (got {bc})")

    # --- animations (JSON level) ---
    anims = {a["name"]: a for a in js.get("animations", [])}
    print("animations:", sorted(anims.keys()))
    check(set(anims.keys()) == set(EXPECTED_CLIPS.keys()),
          f"exactly the 11 expected clips (got {sorted(anims.keys())})")
    nodes = js["nodes"]
    for name, dur in EXPECTED_CLIPS.items():
        if name not in anims:
            continue
        a = anims[name]
        tmax = 0.0
        for s in a["samplers"]:
            inp = js["accessors"][s["input"]]
            tmax = max(tmax, inp["max"][0])
        interps = sorted({s.get("interpolation", "LINEAR") for s in a["samplers"]})
        print(f"  clip {name}: {len(a['channels'])} channels, "
              f"duration {tmax:.3f}s (expected {dur}s), interp={interps}")
        check(abs(tmax - dur) < 0.05, f"clip {name} duration {tmax:.3f}s ~= {dur}s")
        paths = {(nodes[ch["target"]["node"]].get("name"), ch["target"]["path"])
                 for ch in a["channels"]}
        has_bone = any(p in ("translation", "rotation") for _, p in paths)
        has_morph = any(p == "weights" for _, p in paths)
        has_panel = any(n == "AuriHoloPanel" and p == "scale" for n, p in paths)
        check(has_bone, f"clip {name} has bone channels")
        if name in MORPH_CLIPS:
            check(has_morph, f"clip {name} has morph (weights) channels")
        check(has_panel, f"clip {name} has holo-panel scale channel")
        want = "LINEAR" if name in LOOP_CLIPS else "CUBICSPLINE"
        check(interps == [want],
              f"clip {name} interpolation is {want} (got {interps})")
        # weights-channel wiring (Blender 4.5.3 exporter mis-wires some
        # weights channels onto bone samplers — see build_auri_v3.py
        # repair_weights_channels; the repaired GLB must wire every
        # weights channel at the SCALAR accessor with the right count)
        morph_counts = {}
        for n in nodes:
            if "mesh" in n:
                m = js["meshes"][n["mesh"]]
                morph_counts[n.get("name")] = len(
                    m["primitives"][0].get("targets", []))
        for ch in a["channels"]:
            if ch["target"]["path"] != "weights":
                continue
            nn = nodes[ch["target"]["node"]].get("name")
            s = a["samplers"][ch["sampler"]]
            inp = js["accessors"][s["input"]]
            out = js["accessors"][s["output"]]
            keys = inp["count"]
            want_n = keys * morph_counts[nn] * (
                3 if s.get("interpolation") == "CUBICSPLINE" else 1)
            check(out["type"] == "SCALAR" and out["count"] == want_n,
                  f"clip {name}/{nn} weights wired to SCALAR[{want_n}] "
                  f"(got {out['type']}[{out['count']}])")

    # --- animation values (JSON level, exact) ------------------------------
    data = open(GLB, "rb").read()
    clen, = struct.unpack("<I", data[12:16])
    off = 20 + clen
    blen, = struct.unpack("<I", data[off:off + 4])
    binc = data[off + 8:off + 8 + blen]

    def acc_vals(ai):
        ac = js["accessors"][ai]
        bv = js["bufferViews"][ac["bufferView"]]
        o = bv.get("byteOffset", 0) + ac.get("byteOffset", 0)
        n = ac["count"] * {"SCALAR": 1, "VEC2": 2, "VEC3": 3,
                           "VEC4": 4}[ac["type"]]
        return struct.unpack_from("<%df" % n, binc, o)

    def mesh_for_node(node_name):
        node = next(n for n in nodes if n.get("name") == node_name)
        return js["meshes"][node["mesh"]]

    def sampler_vals(anim_name, node_name, path):
        a = anims[anim_name]
        for ch in a["channels"]:
            if (nodes[ch["target"]["node"]].get("name") == node_name
                    and ch["target"]["path"] == path):
                sm = a["samplers"][ch["sampler"]]
                interp = sm.get("interpolation", "LINEAR")
                times = acc_vals(sm["input"])
                vals = acc_vals(sm["output"])
                if path == "weights":
                    # width = morph count on that node's mesh
                    mesh = mesh_for_node(node_name)
                    w = len(mesh["primitives"][0].get("targets", []))
                else:
                    w = {"translation": 3, "rotation": 4, "scale": 3}[path]
                if interp == "CUBICSPLINE":
                    stride = 3 * w
                    out_vals = [vals[stride * k + w: stride * k + 2 * w]
                                for k in range(len(times))]
                else:
                    out_vals = [vals[w * k: w * (k + 1)]
                                for k in range(len(times))]
                return list(times), out_vals, interp
        return None, None, None

    # idle Root: bob peaks ~+0.05..0.07, starts/ends at ~0 (loop closes)
    times, tvals, _ = sampler_vals("idle", "Root", "translation")
    ys = [v[1] for v in tvals]
    print(f"idle Root Y keys: {[round(y, 3) for y in ys]}")
    check(max(ys) > 0.045 and min(ys) < -0.04,
          "idle Root bob peaks +/-0.05")
    check(abs(ys[0]) < 0.01 and abs(ys[-1]) < 0.01,
          "idle Root bob starts/ends at 0 (loop closes)")
    # speaking visemes: AA peaks ~0.85, blink peaks 1.0 mid-cycle
    times, wvals, _ = sampler_vals("speaking", "AuriMouth", "weights")
    ai = EXPECTED_MOUTH_MORPHS.index("AA")
    aa_max = max(w[ai] for w in wvals)
    print(f"speaking AA max over keys: {aa_max:.3f} (expect ~0.85)")
    check(abs(aa_max - 0.85) < 0.05, "speaking AA peaks at 0.85")
    times, wvals, _ = sampler_vals("speaking", "AuriEye_L", "weights")
    bi = EXPECTED_EYE_MORPHS.index("blink")
    bl_max = max(w[bi] for w in wvals)
    print(f"speaking eye blink max over keys: {bl_max:.3f} (expect 1.0)")
    check(abs(bl_max - 1.0) < 0.02, "speaking blinks (eye blink peaks at 1.0)")
    # greeting: smile peaks 1.0, wrist wag present (rotation channel)
    times, wvals, _ = sampler_vals("greeting", "AuriMouth", "weights")
    si = EXPECTED_MOUTH_MORPHS.index("smile")
    smax = max(w[si] for w in wvals)
    print(f"greeting smile max: {smax:.3f} (expect 1.0)")
    check(abs(smax - 1.0) < 0.02, "greeting smile peaks at 1.0")
    times, rvals, _ = sampler_vals("greeting", "ShoulderR", "rotation")
    check(rvals is not None and len(rvals) > 0,
          "greeting has ShoulderR rotation keys (raised arm)")
    # thinking: elbow bent to hand-to-chin (rotation sampler exists and
    # differs from identity at the hold keys)
    times, rvals, _ = sampler_vals("thinking", "ElbowR", "rotation")
    dev = max(max(abs(v[j] - (1 if j == 3 else 0)) for j in range(4))
              for v in rvals) if rvals else 0.0
    print(f"thinking ElbowR rotation max deviation from identity: {dev:.3f}")
    check(dev > 0.3, "thinking bends ElbowR (hand to chin)")
    # researching: panel scale == 1.0 at every key; idle panel == 0.001
    times, svals, _ = sampler_vals("researching", "AuriHoloPanel", "scale")
    print(f"researching panel scale keys: {[round(v[0], 3) for v in svals]}")
    check(all(abs(v[0] - 1.0) < 0.01 for v in svals),
          "researching holds panel scale at 1.0")
    times, svals, _ = sampler_vals("idle", "AuriHoloPanel", "scale")
    check(all(abs(v[0] - 0.001) < 0.001 for v in svals),
          "idle holds panel scale at 0.001 (hidden)")
    # positive: smile 0.9; negative: concerned 0.8 + frown 0.7;
    # error: apologetic 0.9; explaining: index point (FingerRest curled)
    times, wvals, _ = sampler_vals("positive", "AuriMouth", "weights")
    check(abs(max(w[si] for w in wvals) - 0.9) < 0.02,
          "positive smile peaks at 0.9")
    times, wvals, _ = sampler_vals("negative", "AuriMouth", "weights")
    fi = EXPECTED_MOUTH_MORPHS.index("frown")
    check(abs(max(w[fi] for w in wvals) - 0.7) < 0.02,
          "negative frown peaks at 0.7")
    times, wvals, _ = sampler_vals("negative", "AuriEye_L", "weights")
    ci = EXPECTED_EYE_MORPHS.index("concerned")
    check(abs(max(w[ci] for w in wvals) - 0.8) < 0.02,
          "negative eye concerned peaks at 0.8")
    times, wvals, _ = sampler_vals("error", "AuriMouth", "weights")
    api = EXPECTED_MOUTH_MORPHS.index("apologetic")
    check(abs(max(w[api] for w in wvals) - 0.9) < 0.02,
          "error apologetic peaks at 0.9")
    times, rvals, _ = sampler_vals("explaining", "FingerRestR", "rotation")
    dev = max(max(abs(v[j] - (1 if j == 3 else 0)) for j in range(4))
              for v in rvals) if rvals else 0.0
    check(dev > 0.2, "explaining curls FingerRestR (pointing hand)")
    # goodbye: wrist wag keys exist
    times, rvals, _ = sampler_vals("goodbye", "WristR", "rotation")
    check(rvals is not None and len(rvals) >= 4,
          "goodbye has WristR rotation keys (wave)")

    # --- skins ---
    for sk in js.get("skins", []):
        joints = [nodes[j].get("name") for j in sk["joints"]]
        print("skin joints:", joints)
        check(sorted(joints) == sorted(EXPECTED_BONES),
              f"skin joints are exactly the 20 bones (got {len(joints)}; "
              f"order is the exporter's node order, not the spec order)")

    # --- meshes (JSON level) ---
    tot_v = tot_t = 0
    for m in js.get("meshes", []):
        prim = m["primitives"][0]
        v = js["accessors"][prim["attributes"]["POSITION"]]["count"]
        idx = js["accessors"][prim["indices"]]["count"] // 3 if "indices" in prim else 0
        tot_v += v
        tot_t += idx
        print(f"mesh {m['name']}: {v} verts, {idx} tris, "
              f"morphs={len(prim.get('targets', []))}")
    print(f"TOTAL: {tot_v} verts, {tot_t} tris")
    check("Sphere" not in [m["name"] for m in js["meshes"]],
          "no default 'Sphere' mesh names left")
    for ename in ("AuriEye_L", "AuriEye_R"):
        m = mesh_for_node(ename)
        check(len(m["primitives"][0].get("targets", [])) == 5,
              f"{ename} has 5 morph targets")
    m = mesh_for_node("AuriMouth")
    check(len(m["primitives"][0].get("targets", [])) == 12,
          "AuriMouth has 12 morph targets")

    # --- figure bounds (raw GLB, Y-up positions) ---
    # simpler: min/max from accessor min/max fields (positions only)
    mins = [1e9, 1e9, 1e9]
    maxs = [-1e9, -1e9, -1e9]
    for m in raw_js.get("meshes", []):
        prim = m["primitives"][0]
        a = raw_js["accessors"][prim["attributes"]["POSITION"]]
        if "min" in a:
            for i in range(3):
                mins[i] = min(mins[i], a["min"][i])
                maxs[i] = max(maxs[i], a["max"][i])
    print(f"figure bounds (raw, Y-up): x[{mins[0]:.2f},{maxs[0]:.2f}] "
          f"y[{mins[1]:.2f},{maxs[1]:.2f}] z[{mins[2]:.2f},{maxs[2]:.2f}]")
    check(maxs[1] > 2.5 and mins[1] < -1.5,
          "figure spans y -1.5..2.5 (antenna to tail tip)")

    # --- re-import and inspect live -----------------------------------------
    # NOTE: the glTF importer renames objects on collision (AuriEye_L ->
    # AuriEye_L.001; the mouth object takes its mesh name AuriMouthGeo),
    # so match morph meshes by shape-key content, not by exact object name.
    import re as _re

    def norm_name(n):
        n = _re.sub(r"\.\d+$", "", n)
        return {"AuriMouthGeo": "AuriMouth"}.get(n, n)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    # fps MUST be set before the import: the importer bakes glTF times to
    # frames at the scene fps (default 24), and the live checks below
    # compute frames at 30 fps. (Root cause of the earlier false
    # 'speaking AA 0.73 / error apologetic 1.00' live failures.)
    bpy.context.scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=GLB)
    arm = None
    morph_meshes = {}
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE":
            arm = obj
        if obj.type == "MESH" and obj.data.shape_keys:
            morph_meshes[norm_name(obj.name)] = obj
    check(arm is not None, "armature imported")
    print("morph meshes imported:", sorted(morph_meshes.keys()))
    check(set(morph_meshes.keys()) == {"AuriEye_L", "AuriEye_R", "AuriMouth"},
          "exactly the 3 morph meshes import with shape keys")
    if arm:
        bones = [b.name for b in arm.data.bones]
        print("imported bones:", bones)
        check(sorted(bones) == sorted(EXPECTED_BONES),
              "imported bone list matches spec (order-insensitive)")
    for mname, expected in (("AuriEye_L", EXPECTED_EYE_MORPHS),
                            ("AuriEye_R", EXPECTED_EYE_MORPHS),
                            ("AuriMouth", EXPECTED_MOUTH_MORPHS)):
        obj = morph_meshes.get(mname)
        if not obj:
            check(False, f"{mname} imported")
            continue
        keys = [kb.name for kb in obj.data.shape_keys.key_blocks]
        print(f"imported shape keys {mname}:", keys)
        check(keys[1:] == expected,
              f"{mname} morph targets have exact names")
        basis = obj.data.shape_keys.key_blocks["Basis"].data
        for kb in obj.data.shape_keys.key_blocks[1:]:
            md = max((kb.data[i].co - basis[i].co).length
                     for i in range(len(basis)))
            print(f"  morph {mname}.{kb.name}: max displacement {md:.4f}")
            check(md > 0.01, f"morph {mname}.{kb.name} actually displaces vertices")

    # --- winding: convex meshes must be outward ---------------------------
    # The centroid test is only reliable for convex-ish meshes (Phase 2
    # note): the tail is a non-convex comma, and the eyes/mouth are CURVED
    # capsules (banana-shaped, centroid sits on the concave side), so those
    # three are reported, not asserted. The visor IS a convex patch and is
    # asserted — it was genuinely inverted (0/672) before the fix.
    def outward_frac(obj, ref):
        m = obj.data
        out = tot = 0
        for p in m.polygons:
            if p.normal.dot(p.center - ref) > 0:
                out += 1
            tot += 1
        return out, tot

    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        name = norm_name(obj.name)
        if name not in ("AuriHead", "AuriVisor", "AuriEye_L", "AuriEye_R",
                        "AuriMouth", "AuriTail", "AuriTorso"):
            continue
        c = Vector((0, 0, 0))
        for v in obj.data.vertices:
            c += obj.matrix_world @ v.co
        c /= len(obj.data.vertices)
        o, t = outward_frac(obj, c)
        print(f"winding {name}: {o}/{t} outward by centroid")
        if name in ("AuriTail", "AuriEye_L", "AuriEye_R", "AuriMouth"):
            print(f"  ({name} is curved/non-convex; {o}/{t} is "
                  f"informational only — the capsule/tube builders are "
                  f"the same winding as the validated head/torso)")
        else:
            check(o > 0.9 * t, f"{name} is outward-wound")

    # --- skin weights: no vertex on neutral_bone (raw GLB) ------------------
    rdata = open(RAW, "rb").read()
    clen, = struct.unpack("<I", rdata[12:16])
    rjs = json.loads(rdata[20:20 + clen])
    off = 20 + clen
    blen, = struct.unpack("<I", rdata[off:off + 4])
    bin_data = rdata[off + 8:off + 8 + blen]

    def racc(ai):
        a = rjs["accessors"][ai]
        bv = rjs["bufferViews"][a["bufferView"]]
        o = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        n = a["count"] * {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        ct = a["componentType"]
        if ct == 5121:
            return struct.unpack_from("<%dB" % n, bin_data, o)
        if ct == 5123:
            return struct.unpack_from("<%dH" % n, bin_data, o)
        return ()

    njoints = len(rjs["skins"][0]["joints"]) if rjs.get("skins") else 0
    bad = 0
    for m in rjs["meshes"]:
        prim = m["primitives"][0]
        if "JOINTS_0" not in prim["attributes"]:
            continue
        vals = racc(prim["attributes"]["JOINTS_0"])
        for i in range(0, len(vals), 4):
            if njoints in vals[i:i + 4]:
                bad += 1
    check(bad == 0, f"no vertices assigned to neutral_bone (found {bad})")

    # --- evaluate animations live (morph values + Root bob) ------------------
    # NOTE: Blender 4.5.3's glTF importer reconstructs this armature wrong
    # (pose bones land too high), so live bone POSITION checks are limited
    # to the Root bob (origin-anchored, robust). Arm poses are verified at
    # the JSON level above; morph values evaluate correctly on re-import.
    if arm:
        scene = bpy.context.scene
        scene.render.fps = 30

        def set_clip(name):
            act = bpy.data.actions.get(name)
            assert act is not None, f"action {name} missing after import"
            if arm.animation_data is None:
                arm.animation_data_create()
            arm.animation_data.action = act
            for obj in morph_meshes.values():
                sk = obj.data.shape_keys
                if sk.animation_data is None:
                    sk.animation_data_create()
                sk.animation_data.action = act
            scene.frame_set(1)
            bpy.context.view_layer.update()

        def morph_val(mesh_name, mname, frame):
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            return morph_meshes[mesh_name].data.shape_keys.key_blocks[mname].value

        def key_frames(clip):
            a = anims[clip]
            sm0 = a["samplers"][0]
            ac = js["accessors"][sm0["input"]]
            bv = js["bufferViews"][ac["bufferView"]]
            o = bv.get("byteOffset", 0) + ac.get("byteOffset", 0)
            ts = struct.unpack_from("<%df" % ac["count"], binc, o)
            return [max(1, int(round(t * 30))) for t in ts]

        # greeting: smile peaks 1.0 mid-clip (live morph evaluation)
        set_clip("greeting")
        kf = key_frames("greeting")
        sm_peak = max(morph_val("AuriMouth", "smile", f) for f in kf)
        print(f"greeting smile live peak: {sm_peak:.2f} (expect 1.0)")
        check(abs(sm_peak - 1.0) < 0.05, "greeting smile peaks at 1.0 (live)")
        # speaking: AA cycles (live)
        set_clip("speaking")
        kf = key_frames("speaking")
        aa_peak = max(morph_val("AuriMouth", "AA", f) for f in kf)
        print(f"speaking AA live peak: {aa_peak:.2f} (expect ~0.85)")
        check(abs(aa_peak - 0.85) < 0.1, "speaking AA peaks at ~0.85 (live)")
        bl_peak = max(morph_val("AuriEye_L", "blink", f) for f in kf)
        print(f"speaking blink live peak: {bl_peak:.2f} (expect 1.0)")
        check(abs(bl_peak - 1.0) < 0.1, "speaking blink peaks at 1.0 (live)")
        # thinking: eye concerned holds 0.3
        set_clip("thinking")
        kf = key_frames("thinking")
        th = morph_val("AuriEye_L", "concerned", kf[0])
        print(f"thinking eye concerned: {th:.2f} (expect 0.3)")
        check(abs(th - 0.3) < 0.02, "thinking holds eye concerned 0.3 (live)")
        # error: apologetic 0.9
        set_clip("error")
        kf = key_frames("error")
        ap = max(morph_val("AuriMouth", "apologetic", f) for f in kf)
        print(f"error apologetic live peak: {ap:.2f} (expect 0.9)")
        check(abs(ap - 0.9) < 0.05, "error apologetic peaks at 0.9 (live)")

    print()
    if failures:
        print(f"VALIDATION FAILED: {len(failures)} check(s)")
        for f in failures:
            print("  - " + f)
    else:
        print("VALIDATION PASSED: all checks green")


main()
