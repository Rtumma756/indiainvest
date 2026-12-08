# build_auri_body.py — AURI Phase 0, Blender fallback (BODY ONLY).
#
# Run inside Blender 4.5.3 LTS (free, open source):
#   ~/.local/blender/blender-4.5.3-linux-x64/blender --background \
#       --python docs/auri-lookdev/blender/build_auri_body.py
#
# Builds the body as ONE integrated flowing mass: a single spine-tube mesh
# (Catmull-Rom spine + smooth radius profile + parallel-transport frames),
# broad rounded top with a soft folded top edge, narrowing into a tail that
# sweeps down-right and curls up into a small bulb tip. There is no second
# tail object, no junction, no seam — the tail is the same tube.
#
# Circuits are tube geometry in Blender, hugging the sculpted surface:
# each circuit is a (t, theta) path over the spine, offset along the
# surface normal by radius+0.012, so the gold lines follow the body's
# curves (QA defect D8a: straight-chord scratches are gone by construction).
#
# Coordinate convention: design space is three.js space (y up, +z front).
# Blender is z-up, so design (x, y, z) maps to Blender (x, -z, y); the
# glTF exporter (Y-up) then maps back to (x, y, z) in the GLB. Verified
# after export by parsing the GLB bounding box.
#
# Output: public/auri/auri-body.glb (+ auri-body.blend next to this script).
# Resolution is parametric (SPINE_N x RADIAL_M); the GLB is post-processed
# by quantize_glb.py (strip normals/UVs, quantize positions to uint16) to
# fit the <=200 KB gzip total budget (three chunk alone is ~180 KB gzip).

import math
import os
import sys

import bpy
from mathutils import Vector

OUT_DIR = os.path.expanduser("~/workspace/indiainvest")
BLEND_PATH = os.path.join(OUT_DIR, "docs/auri-lookdev/blender/auri-body.blend")
GLB_PATH = os.path.join(OUT_DIR, "public/auri/auri-body.glb")

# --- resolution (tuned against the gzip budget; see quantize_glb.py) -------
SPINE_N = 52        # samples along the spine
RADIAL_M = 20       # vertices around each cross-section
CIRCUIT_RADIAL = 4  # radial segments of a circuit tube
CIRCUIT_LEN = 20    # length samples per circuit
# Folded top edge: ATTEMPTED and REMOVED — a normal-displacement bump
# (amplitude 0.03, sin^2 window on the front-top) rendered as a crumpled
# dumpling top in the Cycles preview, worse than a clean dome. The smooth
# rounded top stays; the reference's folded edge is a known limitation.
Z_SCALE = 0.88      # body depth scale (matches old lathe BODY_Z)
CIRCUIT_R = 0.009   # gold circuit tube radius (as before)
CIRCUIT_OFF = 0.012 # circuit offset above the ceramic surface

# --- spine control points, design space (x, y-up, z-depth) ------------------
# Top pole -> broad body -> sweep down-right -> curl up into a bulb tip.
SPINE_CTRL = [
    (0.00, 1.18, 0.00),
    (0.01, 1.10, 0.00),
    (0.03, 0.95, 0.00),
    (0.08, 0.70, 0.00),
    (0.15, 0.35, 0.00),
    (0.28, -0.05, 0.02),
    (0.42, -0.45, 0.05),
    (0.58, -0.80, 0.10),
    (0.80, -1.12, 0.18),
    (1.05, -1.38, 0.26),
    (1.35, -1.48, 0.32),
    (1.62, -1.52, 0.34),
    (1.82, -1.46, 0.30),
    (1.93, -1.32, 0.22),
    (1.97, -1.16, 0.15),
]

# --- radius profile (s along spine 0..1 -> radius) --------------------------
# s is NORMALISED ARC LENGTH (not control-point index: the tail control
# points are denser, so index-t put the fat mid-body radius on the tail
# dip and the body bottomed out at -2.26 instead of ~-1.95). Broad
# rounded top, long taper, slight bulb at the curled tip (the reference
# tail ends in a rounded knob, not a sharp point).
RADIUS_CTRL = [
    (0.000, 0.001),
    (0.020, 0.55),
    (0.050, 0.80),
    (0.090, 0.94),
    (0.150, 1.03),
    (0.250, 1.10),
    (0.350, 1.07),
    (0.450, 0.98),
    (0.550, 0.88),
    (0.630, 0.74),
    (0.700, 0.58),
    (0.760, 0.44),
    (0.820, 0.33),
    (0.870, 0.24),
    (0.920, 0.17),
    (0.960, 0.185),
    (1.000, 0.001),
]

# --- circuits: (t, theta-deg) paths over the spine surface ------------------
# theta: 0 = +x (tail side), 90 = +z (front), 180 = -x (left), 270 = back.
# Long sweeping curves that follow the body's flow; none terminates at
# any junction (there is no junction any more) and none crosses the tail.
CIRCUITS = [
    # (1) Upper front arc across the broad top.
    [(0.10, 35), (0.16, 70), (0.22, 105), (0.26, 135), (0.30, 150)],
    # (2) Left flow, front-left down the body.
    [(0.28, 165), (0.36, 180), (0.44, 195), (0.52, 205), (0.60, 212)],
    # (3) Right flow, front-right down — stops well above the tail curl.
    [(0.30, 15), (0.38, 5), (0.46, -8), (0.53, -18), (0.58, -25)],
    # (4) Lower wrap, front around the left side.
    [(0.52, 140), (0.60, 170), (0.68, 200), (0.74, 225)],
    # (5) Short arc high on the right shoulder.
    [(0.16, -35), (0.21, -10), (0.26, 12), (0.30, 28)],
    # (6) Tail upper line, following the curl.
    [(0.76, 55), (0.82, 62), (0.88, 68), (0.93, 72), (0.96, 70)],
    # (7) Tail underside line.
    [(0.80, -115), (0.85, -108), (0.90, -100), (0.95, -95)],
]

# --- dot-nodes on the circuits: (t, theta-deg) ------------------------------
NODES = [(0.20, 90), (0.45, 190), (0.62, 40), (0.85, 60)]


# ---------------------------------------------------------------------------
# Spline helpers (pure python, design space)
# ---------------------------------------------------------------------------
def catmull_rom_sample(ctrl, n):
    """Uniform Catmull-Rom through Vector control points; returns n+1 pts."""
    pts = [Vector(c) for c in ctrl]
    # duplicate endpoints for the CR stencil
    ext = [pts[0]] + pts + [pts[-1]]
    out = []
    segs = len(pts) - 1
    for i in range(n + 1):
        u = i / n * segs
        k = min(int(math.floor(u)), segs - 1)
        t = u - k
        p0, p1, p2, p3 = ext[k], ext[k + 1], ext[k + 2], ext[k + 3]
        out.append(
            0.5
            * (
                (2 * p1)
                + (-p0 + p2) * t
                + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t
            )
        )
    return out


def _pchip_slopes(xs, ys):
    """Fritsch–Carlson monotone cubic slopes (PCHIP)."""
    n = len(xs)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0] = d[0]
    m[-1] = d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1 = 2 * h[i] + h[i - 1]
            w2 = h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    return m


_PCHIP = None


def radius_at(s):
    """Monotone cubic (PCHIP) interpolation of the radius profile.
    s is normalised ARC LENGTH along the spine (0..1). PCHIP is C1 with
    no overshoot: the earlier smootherstep version had zero slope at
    every knot, which rendered as visible corrugation rings."""
    global _PCHIP
    if _PCHIP is None:
        xs = [c[0] for c in RADIUS_CTRL]
        ys = [c[1] for c in RADIUS_CTRL]
        _PCHIP = (xs, ys, _pchip_slopes(xs, ys))
    xs, ys, m = _PCHIP
    if s <= xs[0]:
        return ys[0]
    if s >= xs[-1]:
        return ys[-1]
    for i in range(len(xs) - 1):
        if xs[i] <= s <= xs[i + 1]:
            h = xs[i + 1] - xs[i]
            u = (s - xs[i]) / h
            u2, u3 = u * u, u * u * u
            return (
                (2 * u3 - 3 * u2 + 1) * ys[i]
                + h * (u3 - 2 * u2 + u) * m[i]
                + (-2 * u3 + 3 * u2) * ys[i + 1]
                + h * (u3 - u2) * m[i + 1]
            )
    return ys[-1]


def parallel_frames(centers):
    """Parallel-transport frames along a centerline. Returns (N, B) lists.
    theta=0 -> +N = +x at the top, theta=90 -> +B = +z (front)."""
    tangents = []
    for i, c in enumerate(centers):
        a = centers[max(0, i - 1)]
        b = centers[min(len(centers) - 1, i + 1)]
        tangents.append((b - a).normalized())
    ref = Vector((1.0, 0.0, 0.0))
    n0 = ref - tangents[0] * ref.dot(tangents[0])
    n0.normalize()
    normals, binormals = [n0], [tangents[0].cross(n0).normalized()]
    for i in range(1, len(centers)):
        t = tangents[i]
        n = normals[-1] - t * normals[-1].dot(t)
        n.normalize()
        normals.append(n)
        binormals.append(t.cross(n).normalized())
    return tangents, normals, binormals


def surface_point(centers, normals, binormals, arc_s, t, theta_deg, offset):
    """Point on/above the body surface at spine parameter t, angle theta.
    t is the index fraction along the sampled spine; it is converted to
    normalised arc length before the radius lookup."""
    n = len(centers) - 1
    u = max(0.0, min(1.0, t)) * n
    i = min(int(math.floor(u)), n - 1)
    f = u - i
    c = centers[i].lerp(centers[i + 1], f)
    nn = normals[i].lerp(normals[i + 1], f).normalized()
    bb = binormals[i].lerp(binormals[i + 1], f).normalized()
    s = arc_s[i] + (arc_s[i + 1] - arc_s[i]) * f
    r = radius_at(s) + offset
    th = math.radians(theta_deg)
    p = c + (nn * math.cos(th) + bb * math.sin(th)) * r
    return Vector((p.x, p.y, p.z * Z_SCALE))


def to_blender(p):
    """Design (x, y-up, z-front) -> Blender (x, -z, y)."""
    return (p.x, -p.z, p.y)


# ---------------------------------------------------------------------------
# Mesh builders
# ---------------------------------------------------------------------------
def build_body_mesh():
    centers = catmull_rom_sample(SPINE_CTRL, SPINE_N)
    _, normals, binormals = parallel_frames(centers)
    # normalised arc length per sample (radius is keyed to this, not to
    # the control-point index — see RADIUS_CTRL)
    arc_s = [0.0]
    for i in range(1, len(centers)):
        arc_s.append(arc_s[-1] + (centers[i] - centers[i - 1]).length)
    total = arc_s[-1]
    arc_s = [s / total for s in arc_s]
    verts = []
    # rings
    for i, c in enumerate(centers):
        r = radius_at(arc_s[i])
        for j in range(RADIAL_M):
            th = 2 * math.pi * j / RADIAL_M
            off = normals[i] * math.cos(th) + binormals[i] * math.sin(th)
            p = c + off * r
            verts.append(Vector((p.x, p.y, p.z * Z_SCALE)))
    top_pole = len(verts)
    verts.append(centers[0].copy())
    verts[-1].z *= Z_SCALE
    bot_pole = len(verts)
    verts.append(centers[-1].copy())
    verts[-1].z *= Z_SCALE

    faces = []
    for i in range(SPINE_N):
        for j in range(RADIAL_M):
            a = i * RADIAL_M + j
            b = i * RADIAL_M + (j + 1) % RADIAL_M
            d = (i + 1) * RADIAL_M + j
            e = (i + 1) * RADIAL_M + (j + 1) % RADIAL_M
            faces.append((a, d, e))
            faces.append((a, e, b))
    for j in range(RADIAL_M):
        faces.append((top_pole, (j + 1) % RADIAL_M, j))
        base = SPINE_N * RADIAL_M
        faces.append((bot_pole, base + j, base + (j + 1) % RADIAL_M))

    mesh = bpy.data.meshes.new("AuriBody")
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh, centers, normals, binormals, arc_s


def build_tube_mesh(name, centerline, radius, radial, length_n):
    """Tube along a centerline (list of design-space Vectors)."""
    pts = catmull_rom_sample([tuple(p) for p in centerline], length_n)
    _, normals, binormals = parallel_frames(pts)
    verts, faces = [], []
    for i, c in enumerate(pts):
        for j in range(radial):
            th = 2 * math.pi * j / radial
            off = normals[i] * math.cos(th) + binormals[i] * math.sin(th)
            p = c + off * radius
            verts.append(Vector((p.x, p.y, p.z * Z_SCALE)))
    for i in range(length_n):
        for j in range(radial):
            a = i * radial + j
            b = i * radial + (j + 1) % radial
            d = (i + 1) * radial + j
            e = (i + 1) * radial + (j + 1) % radial
            faces.append((a, d, e))
            faces.append((a, e, b))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


# ---------------------------------------------------------------------------
# Scene build + export
# ---------------------------------------------------------------------------
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    ceramic = bpy.data.materials.new("AuriCeramic")
    ceramic.use_nodes = True
    bsdf = ceramic.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.961, 0.957, 0.941, 1.0)  # #F5F4F0
    bsdf.inputs["Roughness"].default_value = 0.15
    bsdf.inputs["Metallic"].default_value = 0.0

    gold = bpy.data.materials.new("AuriGold")
    gold.use_nodes = True
    gbsdf = gold.node_tree.nodes["Principled BSDF"]
    gbsdf.inputs["Base Color"].default_value = (0.847, 0.678, 0.384, 1.0)  # #D8AD62
    gbsdf.inputs["Metallic"].default_value = 0.85
    gbsdf.inputs["Roughness"].default_value = 0.3

    body_mesh, centers, normals, binormals, arc_s = build_body_mesh()
    body_obj = bpy.data.objects.new("AuriBody", body_mesh)
    body_obj.data.materials.append(ceramic)
    bpy.context.collection.objects.link(body_obj)

    for idx, path in enumerate(CIRCUITS, start=1):
        # resample the (t, theta) path densely so the tube follows the
        # surface instead of chord-ing across it (D8a)
        dense = []
        for k in range(len(path) - 1):
            (t0, a0), (t1, a1) = path[k], path[k + 1]
            for s in range(6):
                f = s / 6
                dense.append(
                    surface_point(
                        centers, normals, binormals, arc_s,
                        t0 + (t1 - t0) * f, a0 + (a1 - a0) * f, CIRCUIT_OFF,
                    )
                )
        dense.append(surface_point(centers, normals, binormals, arc_s, path[-1][0], path[-1][1], CIRCUIT_OFF))
        mesh = build_tube_mesh(f"AuriCircuit_{idx:02d}", dense, CIRCUIT_R, CIRCUIT_RADIAL, CIRCUIT_LEN)
        obj = bpy.data.objects.new(f"AuriCircuit_{idx:02d}", mesh)
        obj.data.materials.append(gold)
        bpy.context.collection.objects.link(obj)

    # Dot-nodes are NOT exported as GLB meshes (four UV spheres cost
    # ~6 KB of GLB for 0.032-radius dots). Their surface positions are
    # printed here and hardcoded in AuriModel.ts, where they are built
    # as procedural spheres exactly as before.
    print("NODE_POSITIONS (body-local design space):")
    for idx, (t, a) in enumerate(NODES, start=1):
        p = surface_point(centers, normals, binormals, arc_s, t, a, 0.0)
        print(f"  node {idx}: [{p.x:.4f}, {p.y:.4f}, {p.z:.4f}]")

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"saved blend: {BLEND_PATH}")

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
    )
    print(f"exported GLB: {GLB_PATH} ({os.path.getsize(GLB_PATH)} bytes)")
    # design-space bounding box sanity (from the mesh, pre-export)
    xs = [v.co.x for v in body_mesh.vertices]
    print("body bbox blender x: %.3f..%.3f" % (min(xs), max(xs)))


main()
