# validate_auri_character.py — re-import public/auri/auri.glb in Blender
# headless and verify the deliverable against AURI-PHASE2-DESIGN.md §5:
# skeleton, morph targets, clips (merged bone+morph), materials, skinning,
# winding, and animation values at key frames.
# Run: blender --background --python docs/auri-lookdev/blender/validate_auri_character.py
import json
import math
import os
import struct

import bpy
from mathutils import Vector

ROOT = os.path.expanduser("~/workspace/indiainvest")
GLB = os.path.join(ROOT, "public/auri/auri.glb")
RAW = os.path.join(ROOT, "docs/auri-lookdev/blender/auri-character-raw.glb")

EXPECTED_MORPHS = ["blink_L", "blink_R", "smile", "frown", "brow_raise",
                   "brow_lower", "mouth_open", "AA", "EE", "IH", "OO", "UU",
                   "MBP", "FV"]
EXPECTED_CLIPS = {"idle": 4.0, "listening": 3.0, "thinking": 3.0,
                  "speaking": 2.0, "explaining": 3.0, "success": 1.2,
                  "warning": 1.5, "sleeping": 6.0}
EXPECTED_BONES = ["Root", "SpineBase", "SpineMid", "Head", "TailA", "TailB"]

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

    print("extensionsUsed:", js.get("extensionsUsed"))
    check("KHR_draco_mesh_compression" in (js.get("extensionsUsed") or []),
          "Draco extension present")
    check("KHR_materials_unlit" in (js.get("extensionsUsed") or []),
          "KHR_materials_unlit extension present (eyes)")

    # --- materials ---
    for m in js.get("materials", []):
        exts = list(m.get("extensions", {}).keys())
        print(f"material {m['name']}: extensions={exts} "
              f"base={m.get('pbrMetallicRoughness', {}).get('baseColorFactor')} "
              f"emissive={m.get('emissiveFactor')} alphaMode={m.get('alphaMode')}")
    eye = [m for m in js["materials"] if m["name"] == "AuriEye"]
    check(bool(eye) and "KHR_materials_unlit" in eye[0].get("extensions", {}),
          "AuriEye is KHR_materials_unlit")
    if eye:
        # baseColorFactor is LINEAR; #EAB254 sRGB -> linear
        # (0.823, 0.445, 0.089). (Pre-fix it was the raw sRGB numbers,
        # which rendered as #F6DA9B in three.js.)
        bc = eye[0].get("pbrMetallicRoughness", {}).get("baseColorFactor")
        check(bc is not None and abs(bc[0] - 0.823) < 0.01
              and abs(bc[1] - 0.445) < 0.01 and abs(bc[2] - 0.089) < 0.01,
              f"AuriEye baseColor is linear #EAB254 (got {bc})")

    # --- animations (JSON level) ---
    anims = {a["name"]: a for a in js.get("animations", [])}
    print("animations:", sorted(anims.keys()))
    check(set(anims.keys()) == set(EXPECTED_CLIPS.keys()),
          f"exactly the 8 expected clips (got {sorted(anims.keys())})")
    nodes = js["nodes"]
    for name, dur in EXPECTED_CLIPS.items():
        if name not in anims:
            continue
        a = anims[name]
        # duration from max input time
        tmax = 0.0
        for s in a["samplers"]:
            inp = js["accessors"][s["input"]]
            tmax = max(tmax, inp["max"][0])
        print(f"  clip {name}: {len(a['channels'])} channels, "
              f"duration {tmax:.3f}s (expected {dur}s), "
              f"interp={sorted({s.get('interpolation','LINEAR') for s in a['samplers']})}")
        check(abs(tmax - dur) < 0.05, f"clip {name} duration {tmax:.3f}s ~= {dur}s")
        paths = {(nodes[ch["target"]["node"]].get("name"), ch["target"]["path"])
                 for ch in a["channels"]}
        has_bone = any(p in ("translation", "rotation") for _, p in paths)
        has_morph = any(p == "weights" for _, p in paths)
        print(f"    targets: {sorted(paths)}")
        check(has_bone, f"clip {name} has bone channels")
        if name in ("listening", "thinking", "explaining", "success",
                    "warning", "sleeping"):
            check(has_morph, f"clip {name} has morph (weights) channels")

    # --- animation values (JSON level, exact) ------------------------------
    # Regression check for the matrix_basis rotation bug: a bone with no
    # pose rotation must have animation rotation values equal to its static
    # node rotation at every key. (Build 2 had a constant -90 deg X baked
    # into every bone's rotation channel, disagreeing with the static
    # identity rotation, so the figure snapped on clip start.)
    static_rot = {}
    for n in js["nodes"]:
        if n.get("name") in EXPECTED_BONES:
            static_rot[n["name"]] = n.get("rotation", [0, 0, 0, 1])

    def sampler_vals(anim_name, node_name, path):
        a = anims[anim_name]
        for ch in a["channels"]:
            if (nodes[ch["target"]["node"]].get("name") == node_name
                    and ch["target"]["path"] == path):
                sm = a["samplers"][ch["sampler"]]
                interp = sm.get("interpolation", "LINEAR")
                inp = js["accessors"][sm["input"]]
                out = js["accessors"][sm["output"]]
                # read raw accessor data from the BIN chunk
                import struct as _st
                data = open(GLB, "rb").read()
                clen, = _st.unpack("<I", data[12:16])
                off = 20 + clen
                blen, = _st.unpack("<I", data[off:off + 4])
                binc = data[off + 8:off + 8 + blen]

                def _acc(ai):
                    ac = js["accessors"][ai]
                    bv = js["bufferViews"][ac["bufferView"]]
                    o = bv.get("byteOffset", 0) + ac.get("byteOffset", 0)
                    n = ac["count"] * {"SCALAR": 1, "VEC2": 2, "VEC3": 3,
                                       "VEC4": 4}[ac["type"]]
                    return _st.unpack_from("<%df" % n, binc, o)
                times = _acc(sm["input"])
                vals = _acc(sm["output"])
                # weights: one value per morph target per keyframe
                # (CUBICSPLINE stores in/value/out tangents, 3x per key).
                if path == "weights":
                    w = len(EXPECTED_MORPHS)
                else:
                    w = {"translation": 3, "rotation": 4, "scale": 3}[path]
                # CUBICSPLINE stride is 3*w, value at offset w
                if interp == "CUBICSPLINE":
                    stride = 3 * w
                    out_vals = [vals[stride * k + w: stride * k + 2 * w]
                                for k in range(len(times))]
                else:
                    out_vals = [vals[w * k: w * (k + 1)]
                                for k in range(len(times))]
                return list(times), out_vals, interp
        return None, None, None

    # idle Root: translation Y must be the 0.07 sine, rotation constant ==
    # static (identity). Times are shifted +1 frame (0.033) by the exporter.
    times, tvals, _ = sampler_vals("idle", "Root", "translation")
    ys = [v[1] for v in tvals]
    print(f"idle Root Y keys: {[round(y, 3) for y in ys]}")
    check(max(ys) > 0.065 and min(ys) < -0.065,
          "idle Root bob peaks +/-0.07")
    check(abs(ys[0]) < 0.005 and abs(ys[-1]) < 0.005,
          "idle Root bob starts/ends at 0 (loop closes)")
    times, rvals, _ = sampler_vals("idle", "Root", "rotation")
    sr = static_rot["Root"]
    maxrot = max(max(abs(rvals[k][j] - sr[j]) for j in range(4))
                 for k in range(len(times)))
    print(f"idle Root rotation max deviation from static: {maxrot:.4f}")
    check(maxrot < 0.01,
          "idle Root rotation == static node rotation at every key")
    # speaking Root Y: 0.06 bob, 2.0 Hz, closes
    times, tvals, _ = sampler_vals("speaking", "Root", "translation")
    ys = [v[1] for v in tvals]
    check(max(ys) > 0.055 and abs(ys[0]) < 0.005 and abs(ys[-1]) < 0.005,
          "speaking Root bob peaks 0.06 and closes")
    # sleeping weights: blink_L/R == 1 at every key
    times, wvals, _ = sampler_vals("sleeping", "AuriHead", "weights")
    # morph order in the weights array == mesh target order
    head_mesh = next(m for m in js["meshes"] if m["name"] == "AuriHead")
    # target order from the imported names is the same as EXPECTED_MORPHS
    bi = EXPECTED_MORPHS.index("blink_L")
    br = EXPECTED_MORPHS.index("blink_R")
    all_closed = all(abs(w[bi] - 1.0) < 0.01 and abs(w[br] - 1.0) < 0.01
                     for w in wvals)
    print(f"sleeping blink_L/R per key: "
          f"{[(round(w[bi], 2), round(w[br], 2)) for w in wvals[:3]]} ...")
    check(all_closed, "sleeping holds blink_L/R at 1.0 at every key")
    # warning holds brow_lower 0.5 / frown 0.4 (JSON-exact)
    times, wvals, _ = sampler_vals("warning", "AuriHead", "weights")
    bl = EXPECTED_MORPHS.index("brow_lower")
    fr = EXPECTED_MORPHS.index("frown")
    blmax = max(w[bl] for w in wvals)
    frmax = max(w[fr] for w in wvals)
    print(f"warning brow_lower max={blmax:.3f} frown max={frmax:.3f} (expect 0.5 / 0.4)")
    check(abs(blmax - 0.5) < 0.02 and abs(frmax - 0.4) < 0.02,
          "warning holds brow_lower 0.5 / frown 0.4 at keys")
    # success smile peaks 1.0
    times, wvals, _ = sampler_vals("success", "AuriHead", "weights")
    si = EXPECTED_MORPHS.index("smile")
    smax = max(w[si] for w in wvals)
    print(f"success smile max over keys: {smax:.3f}")
    check(abs(smax - 1.0) < 0.02, "success smile peaks at 1.0")

    # --- skins ---
    for sk in js.get("skins", []):
        joints = [nodes[j].get("name") for j in sk["joints"]]
        print("skin joints:", joints)
        check(joints == EXPECTED_BONES, f"skin joints are exactly the 6 bones (got {joints})")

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

    # --- re-import and inspect live -----------------------------------------
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB)
    arm = None
    head = None
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE":
            arm = obj
        if obj.type == "MESH" and obj.data.shape_keys:
            head = obj
    check(arm is not None, "armature imported")
    check(head is not None and head.name.startswith("AuriHead"),
          f"head mesh with shape keys imported ({head.name if head else None})")
    if arm:
        bones = [b.name for b in arm.data.bones]
        print("imported bones:", bones)
        check(bones == EXPECTED_BONES, "imported bone list matches spec")
    if head:
        keys = [kb.name for kb in head.data.shape_keys.key_blocks]
        print("imported shape keys:", keys)
        check(keys[1:] == EXPECTED_MORPHS,
              "all 14 morph targets present with exact names")
        basis = head.data.shape_keys.key_blocks["Basis"].data
        for kb in head.data.shape_keys.key_blocks[1:]:
            md = max((kb.data[i].co - basis[i].co).length
                     for i in range(len(basis)))
            print(f"  morph {kb.name}: max displacement {md:.4f}")
            check(md > 0.01, f"morph {kb.name} actually displaces vertices")

    # --- winding: head + body + eyes must be outward ------------------------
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
        c = Vector((0, 0, 0))
        for v in obj.data.vertices:
            c += obj.matrix_world @ v.co
        c /= len(obj.data.vertices)
        # centroid test is only reliable for convex-ish meshes; report only
        if obj.name in ("AuriHead", "AuriEye_L", "AuriEye_R",
                        "AuriAura_L", "AuriAura_R"):
            o, t = outward_frac(obj, c)
            print(f"winding {obj.name}: {o}/{t} outward by centroid")
            check(o > 0.9 * t, f"{obj.name} is outward-wound")

    # --- skin weights: no vertex on neutral_bone -----------------------------
    # (checked at JSON level on the raw GLB, where joints are readable)
    data = open(RAW, "rb").read()
    clen, = struct.unpack("<I", data[12:16])
    rjs = json.loads(data[20:20 + clen])
    off = 20 + clen
    blen, = struct.unpack("<I", data[off:off + 4])
    bin_data = data[off + 8:off + 8 + blen]

    def acc_vals(ai):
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

    rnodes = rjs["nodes"]
    njoints = len(rjs["skins"][0]["joints"]) if rjs.get("skins") else 0
    bad = 0
    for m in rjs["meshes"]:
        prim = m["primitives"][0]
        if "JOINTS_0" not in prim["attributes"]:
            continue
        vals = acc_vals(prim["attributes"]["JOINTS_0"])
        for i in range(0, len(vals), 4):
            if njoints in vals[i:i + 4]:
                bad += 1
    check(bad == 0, f"no vertices assigned to neutral_bone (found {bad})")

    # --- evaluate animations live --------------------------------------------
    if arm and head:
        sk = head.data.shape_keys
        scene = bpy.context.scene
        scene.render.fps = 30

        def set_clip(name):
            act = bpy.data.actions.get(name)
            assert act is not None, f"action {name} missing after import"
            if arm.animation_data is None:
                arm.animation_data_create()
            arm.animation_data.action = act
            if sk.animation_data is None:
                sk.animation_data_create()
            sk.animation_data.action = act
            scene.frame_set(1)
            bpy.context.view_layer.update()

        def bone_loc(bone, frame):
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            pb = arm.pose.bones[bone]
            # pose location in armature space -> design y is Blender z
            return pb.matrix.translation

        def morph_val(mname, frame):
            scene.frame_set(frame)
            bpy.context.view_layer.update()
            return sk.key_blocks[mname].value

        # NOTE: the exporter's keyframe times are shifted +1 frame
        # (t=0.033, 0.300, ...), so live evaluation reads the pose at the
        # GLB's actual keyframe frames, where values are exact. Between
        # keys, CUBICSPLINE tangents can overshoot slightly (e.g. warning
        # brow 0.55 vs key 0.5) — that is interpolation, not a rig error.
        def key_frames(clip):
            a = anims[clip]
            tmax = 0.0
            for sm in a["samplers"]:
                tmax = max(tmax, js["accessors"][sm["input"]]["max"][0])
            # first and last keyframe times from the first sampler
            import struct as _st
            data = open(GLB, "rb").read()
            clen, = _st.unpack("<I", data[12:16])
            off = 20 + clen
            blen, = _st.unpack("<I", data[off:off + 4])
            binc = data[off + 8:off + 8 + blen]
            sm0 = a["samplers"][0]
            ac = js["accessors"][sm0["input"]]
            bv = js["bufferViews"][ac["bufferView"]]
            o = bv.get("byteOffset", 0) + ac.get("byteOffset", 0)
            ts = _st.unpack_from("<%df" % ac["count"], binc, o)
            # The glTF importer maps time t to frame round(t*30)
            # (t=0.033 -> frame 1), NOT 1+t*30. Evaluate at the frames
            # the importer actually created, or interpolation between
            # keys (esp. steep 2 Hz speaking bob) reads as a false error.
            return [max(1, int(round(t * 30))) for t in ts]

        # idle: Root float peaks ~+0.07, 0 at ends (loop closes)
        set_clip("idle")
        kf = key_frames("idle")
        y_first = bone_loc("Root", kf[0]).z
        y_peak = max(bone_loc("Root", f).z for f in kf)
        y_last = bone_loc("Root", kf[-1]).z
        print(f"idle Root z: first={y_first:.3f} peak={y_peak:.3f} "
              f"last={y_last:.3f} (expect 0 / +0.07 / 0)")
        check(abs(y_first) < 0.01 and abs(y_peak - 0.07) < 0.015
              and abs(y_last) < 0.01,
              "idle float matches 0.07 amp / 4 s period")
        check(abs(y_last - y_first) < 0.005,
              f"idle loop closes (last={y_last:.4f} vs first={y_first:.4f})")
        # listening: head tilt ~0.17 rad about design Z (= Blender -Y)
        set_clip("listening")
        kf = key_frames("listening")
        br = morph_val("brow_raise", kf[0])
        print(f"listening brow_raise={br:.2f} (expect 0.4)")
        check(abs(br - 0.4) < 0.02, "listening holds brow_raise 0.4")
        # speaking: bob closes (2.0 Hz, 4 cycles in 2 s)
        set_clip("speaking")
        kf = key_frames("speaking")
        s0 = bone_loc("Root", kf[0]).z
        s_end = bone_loc("Root", kf[-1]).z
        print(f"speaking Root z: first={s0:.3f} last={s_end:.3f}")
        check(abs(s_end - s0) < 0.005, "speaking loop closes")
        # success: smile peaks 1.0 mid-clip, 0 at both ends
        set_clip("success")
        kf = key_frames("success")
        sm0 = morph_val("smile", kf[0])
        sm_peak = max(morph_val("smile", f) for f in kf)
        sm_end = morph_val("smile", kf[-1])
        print(f"success smile: first={sm0:.2f} peak={sm_peak:.2f} "
              f"last={sm_end:.2f} (expect 0 / 1.0 / 0)")
        check(abs(sm0) < 0.02 and abs(sm_peak - 1.0) < 0.05
              and abs(sm_end) < 0.02,
              "success smile one-shot peaks at 1.0 and returns to 0")
        # warning: brow_lower + frown peak at the hold key (exact keyframe)
        set_clip("warning")
        kf = key_frames("warning")
        bl_peak = max(morph_val("brow_lower", f) for f in kf)
        fr_peak = max(morph_val("frown", f) for f in kf)
        print(f"warning peak over keys: brow_lower={bl_peak:.2f} "
              f"frown={fr_peak:.2f} (expect 0.5 / 0.4)")
        # Tolerance 0.1: CUBICSPLINE overshoot between the two hold keys
        # (exporter drops the redundant middle hold key) bulges the live
        # value to ~0.55 mid-hold; the JSON keys are exactly 0.5/0.4.
        check(abs(bl_peak - 0.5) < 0.1 and abs(fr_peak - 0.4) < 0.1,
              "warning peaks brow_lower 0.5 / frown 0.4 (live, CUBICSPLINE)")
        # sleeping: eyes closed the whole clip
        set_clip("sleeping")
        kf = key_frames("sleeping")
        bl1 = morph_val("blink_L", kf[0])
        bl91 = morph_val("blink_R", kf[len(kf) // 2])
        print(f"sleeping blink_L first={bl1:.2f} blink_R mid={bl91:.2f} (expect 1.0 / 1.0)")
        check(abs(bl1 - 1.0) < 0.02 and abs(bl91 - 1.0) < 0.02,
              "sleeping holds both blinks at 1.0 (eyes closed)")
        # thinking: brow_lower 0.35
        set_clip("thinking")
        kf = key_frames("thinking")
        th = morph_val("brow_lower", kf[0])
        print(f"thinking brow_lower={th:.2f} (expect 0.35)")
        check(abs(th - 0.35) < 0.02, "thinking holds brow_lower 0.35")

    print()
    if failures:
        print(f"VALIDATION FAILED: {len(failures)} check(s)")
        for f in failures:
            print("  - " + f)
    else:
        print("VALIDATION PASSED: all checks green")


main()
