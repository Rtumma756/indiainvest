# build_auri_character.py — AURI Phase 2, Blender rig (production character).
#
# Builds the rigged character from the Phase 0 body + a NEW head/face sculpt,
# per ~/workspace/indiainvest/AURI-PHASE2-DESIGN.md §5:
#   - Body: Phase 0 tube reused (same spine control points, radius profile,
#     circuits, materials), re-skinned to bones; not re-sculpted.
#   - Head: NEW separate mesh (UV sphere ellipsoid, same radii/centre as the
#     Phase 1 procedural head: rx 0.98, ry 0.78, rz 0.78, centre y 1.55),
#     floating above the body with a visible gap — NO conventional neck.
#     Carries all 14 morph targets (shape keys).
#   - Eyes: separate capsule meshes parented (skinned) to the Head bone,
#     amber cores + aura capsules, same construction as Phase 1 AuriModel.ts.
#     Eyelids are morphs on the head mesh, not separate geometry.
#   - Skeleton: Root -> SpineBase -> SpineMid -> Head + TailA -> TailB.
#   - Clips (8): idle, listening, thinking, speaking, explaining,
#     success (one-shot), warning (one-shot), sleeping.
#
# Outputs:
#   docs/auri-lookdev/blender/auri-character.blend   (rig source)
#   docs/auri-lookdev/blender/auri-character-raw.glb (uncompressed export)
#   public/auri/auri.glb                             (Draco, the deliverable)
# The frozen Phase 1 file public/auri/auri-body.glb is never touched.
#
# Run inside Blender 4.5.3 LTS (free, open source):
#   ~/.local/blender/blender-4.5.3-linux-x64/blender --background \
#       --python docs/auri-lookdev/blender/build_auri_character.py
#
# Body/circuit builders are adapted from docs/auri-lookdev/blender/
# build_auri_body.py (Phase 0, same file's spine/radius/circuit data).

import math
import os

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

OUT_DIR = os.path.expanduser("~/workspace/indiainvest")
BLEND_PATH = os.path.join(OUT_DIR, "docs/auri-lookdev/blender/auri-character.blend")
GLB_PATH = os.path.join(OUT_DIR, "public/auri/auri.glb")
RAW_GLB_PATH = os.path.join(OUT_DIR, "docs/auri-lookdev/blender/auri-character-raw.glb")

# --- design-lock colours (sRGB hex literals, same convention as Phase 0:
#     the node values are written as-is; Phase 0's convention produced the
#     QA-verified renders) ---------------------------------------------------
# Design-lock colours are specified as sRGB hex, but Blender material
# sockets store LINEAR values and the glTF exporter writes baseColorFactor
# as linear. Passing the sRGB numbers straight through makes every colour
# render too light (the eye read back as #F6DA9B in three.js instead of
# #EAB254). Convert hex -> linear here so the GLB carries the intended
# colours. (MOUTH_DARK is an arbitrary dark, not a lock hex; left as-is.)
def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex_linear(hexstr):
    h = hexstr.lstrip("#")
    srgb = tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = tuple(_srgb_to_linear(c) for c in srgb)
    return (lin[0], lin[1], lin[2], 1.0)


PEARL = _hex_linear("#F3EDDF")
GOLD = _hex_linear("#C49A3F")
EYE_AMBER = _hex_linear("#EAB254")
AURA_AMBER = _hex_linear("#FFB03C")
MOUTH_DARK = (0.16, 0.07, 0.06, 1.0)

FPS = 30

# --- Phase 0 body data (unchanged) ------------------------------------------
SPINE_N = 52
RADIAL_M = 20
CIRCUIT_RADIAL = 4
CIRCUIT_LEN = 20
Z_SCALE = 0.88
CIRCUIT_R = 0.009
CIRCUIT_OFF = 0.012
SPINE_CTRL = [
    (0.00, 1.18, 0.00), (0.01, 1.10, 0.00), (0.03, 0.95, 0.00),
    (0.08, 0.70, 0.00), (0.15, 0.35, 0.00), (0.28, -0.05, 0.02),
    (0.42, -0.45, 0.05), (0.58, -0.80, 0.10), (0.80, -1.12, 0.18),
    (1.05, -1.38, 0.26), (1.35, -1.48, 0.32), (1.62, -1.52, 0.34),
    (1.82, -1.46, 0.30), (1.93, -1.32, 0.22), (1.97, -1.16, 0.15),
]
RADIUS_CTRL = [
    (0.000, 0.001), (0.020, 0.55), (0.050, 0.80), (0.090, 0.94),
    (0.150, 1.03), (0.250, 1.10), (0.350, 1.07), (0.450, 0.98),
    (0.550, 0.88), (0.630, 0.74), (0.700, 0.58), (0.760, 0.44),
    (0.820, 0.33), (0.870, 0.24), (0.920, 0.17), (0.960, 0.185),
    (1.000, 0.001),
]
CIRCUITS = [
    [(0.10, 35), (0.16, 70), (0.22, 105), (0.26, 135), (0.30, 150)],
    [(0.28, 165), (0.36, 180), (0.44, 195), (0.52, 205), (0.60, 212)],
    [(0.30, 15), (0.38, 5), (0.46, -8), (0.53, -18), (0.58, -25)],
    [(0.52, 140), (0.60, 170), (0.68, 200), (0.74, 225)],
    [(0.16, -35), (0.21, -10), (0.26, 12), (0.30, 28)],
    [(0.76, 55), (0.82, 62), (0.88, 68), (0.93, 72), (0.96, 70)],
    [(0.80, -115), (0.85, -108), (0.90, -100), (0.95, -95)],
]

# --- head (Phase 1 proportions, verified) -----------------------------------
HEAD_RX, HEAD_RY, HEAD_RZ = 0.98, 0.78, 0.78
HEAD_Y = 1.55
BODY_Y = -0.75
EYE_SPREAD = 0.42
# 40x28 (was 48x32): the head Draco blob is the largest single cost
# (14 morph targets x head verts). 40 segments is still far smoother
# than the silhouette needs at render size, and it brings the GLB under
# the 150 KB target. The morph falloffs are defined in head-local design
# coords, so they adapt to the vertex count automatically.
HEAD_SEGMENTS, HEAD_RINGS = 40, 28

# --- skeleton rest positions (design space, y-up, +z front) -----------------
REST = {
    "Root": (0.0, 0.0, 0.0),
    "SpineBase": (0.0, -0.35, 0.0),
    "SpineMid": (0.0, 0.45, 0.0),
    "Head": (0.0, 1.55, 0.0),
    "TailA": (0.55, -0.85, 0.08),
    "TailB": (1.20, -1.35, 0.25),
}
# bone tails (Blender coords, set at build time from design coords)
TAIL_DESIGN = {
    "Root": (0.0, 0.30, 0.0),
    "SpineBase": (0.0, 0.40, 0.0),
    "SpineMid": (0.0, 1.10, 0.0),
    "Head": (0.0, 2.10, 0.0),
    "TailA": (1.20, -1.35, 0.25),
    "TailB": (1.85, -1.45, 0.28),
}
PARENT = {"SpineBase": "Root", "SpineMid": "SpineBase", "Head": "SpineMid",
          "TailA": "SpineBase", "TailB": "TailA"}


# ---------------------------------------------------------------------------
# Coordinate helpers. Design space is three.js space (y up, +z front).
# Blender is z-up, so design (x, y, z) maps to Blender (x, -z, y).
# ---------------------------------------------------------------------------
def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def design_disp_to_blender(d):
    """A design-space displacement (dx, dy, dz) -> Blender (dx, -dz, dy)."""
    return Vector((d[0], -d[2], d[1]))


# Design -> Blender frame rotation: +90 deg about X maps design Y -> Blender
# Z and design Z -> Blender -Y.
Q_MAP = Quaternion((1.0, 0.0, 0.0), math.radians(90.0))


def design_euler_to_blender_quat(rx, ry, rz):
    q_design = Euler((rx, ry, rz), "XYZ").to_quaternion()
    return Q_MAP @ q_design @ Q_MAP.conjugated()


# ---------------------------------------------------------------------------
# Spline helpers (from build_auri_body.py, Phase 0)
# ---------------------------------------------------------------------------
def catmull_rom_sample(ctrl, n):
    pts = [Vector(c) for c in ctrl]
    ext = [pts[0]] + pts + [pts[-1]]
    out = []
    segs = len(pts) - 1
    for i in range(n + 1):
        u = i / n * segs
        k = min(int(math.floor(u)), segs - 1)
        t = u - k
        p0, p1, p2, p3 = ext[k], ext[k + 1], ext[k + 2], ext[k + 3]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t
                          + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                          + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    return out


def _pchip_slopes(xs, ys):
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
            return ((2 * u3 - 3 * u2 + 1) * ys[i]
                    + h * (u3 - 2 * u2 + u) * m[i]
                    + (-2 * u3 + 3 * u2) * ys[i + 1]
                    + h * (u3 - u2) * m[i + 1])
    return ys[-1]


def parallel_frames(centers):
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


def surface_point_s(centers, normals, binormals, arc_s, t, theta_deg, offset):
    """Point on/above the body surface + its normalised arc-length s."""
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
    return Vector((p.x, p.y, p.z * Z_SCALE)), s


# ---------------------------------------------------------------------------
# Mesh builders
# ---------------------------------------------------------------------------
def build_body_mesh():
    centers = catmull_rom_sample(SPINE_CTRL, SPINE_N)
    _, normals, binormals = parallel_frames(centers)
    arc_s = [0.0]
    for i in range(1, len(centers)):
        arc_s.append(arc_s[-1] + (centers[i] - centers[i - 1]).length)
    total = arc_s[-1]
    arc_s = [s / total for s in arc_s]
    verts = []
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
            # Winding is OUTWARD: (a,e,d),(a,b,e). The (a,d,e) order used
            # in Phase 0 is inward — it renders only by far-interior
            # substitution in three.js, and it hides embedded meshes
            # (eyes) whose visible half is the culled front half.
            faces.append((a, e, d))
            faces.append((a, b, e))
    for j in range(RADIAL_M):
        faces.append((top_pole, j, (j + 1) % RADIAL_M))
        base = SPINE_N * RADIAL_M
        faces.append((bot_pole, base + (j + 1) % RADIAL_M, base + j))
    mesh = bpy.data.meshes.new("AuriBody")
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh, centers, normals, binormals, arc_s


def build_tube_explicit(name, pts, radius, radial, s_list=None):
    """Tube along explicit centreline points (Blender-space Vectors).
    radius: float or callable(t) with t = i/(n-1). s_list: per-point arc
    parameter (returned per-vertex for skinning), or None."""
    _, normals, binormals = parallel_frames(pts)
    n = len(pts)
    verts, faces, vert_s = [], [], []
    for i, c in enumerate(pts):
        t = i / (n - 1)
        r = radius(t) if callable(radius) else radius
        for j in range(radial):
            th = 2 * math.pi * j / radial
            off = normals[i] * math.cos(th) + binormals[i] * math.sin(th)
            verts.append(c + off * r)
            if s_list is not None:
                vert_s.append(s_list[i])
    for i in range(n - 1):
        for j in range(radial):
            a = i * radial + j
            b = i * radial + (j + 1) % radial
            d = (i + 1) * radial + j
            e = (i + 1) * radial + (j + 1) % radial
            faces.append((a, e, d))  # outward winding (see build_body_mesh)
            faces.append((a, b, e))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh, vert_s


def build_capsule(name, radius, cyl_len, radial=16, cap_rings=4):
    """Capsule along Blender Z, centred at the origin."""
    half_cyl = cyl_len / 2.0
    half = half_cyl + radius
    rings = []  # (z, ring_radius)
    rings.append((-half, 0.0))
    for k in range(1, cap_rings + 1):
        # bottom cap: angle from -90deg (pole) to 0deg (equator)
        a = -math.pi / 2 + (k / cap_rings) * (math.pi / 2)
        rings.append((-half_cyl + radius * math.sin(a), radius * math.cos(a)))
    rings.append((half_cyl, radius))
    for k in range(1, cap_rings + 1):
        # k == cap_rings gives (half, 0.0): the top pole. Do NOT append a
        # second pole vertex after this loop (a duplicate coincident pole
        # splits on export and breaks the pole fan normals).
        a = (k / cap_rings) * (math.pi / 2)
        rings.append((half_cyl + radius * math.sin(a), radius * math.cos(a)))
    verts, faces = [], []
    for z, rr in rings:
        if rr == 0.0:
            verts.append(Vector((0.0, 0.0, z)))
        else:
            for j in range(radial):
                th = 2 * math.pi * j / radial
                verts.append(Vector((rr * math.cos(th), rr * math.sin(th), z)))
    # index helper: ring r starts at ...
    starts, idx = [], 0
    for z, rr in rings:
        starts.append(idx)
        idx += 1 if rr == 0.0 else radial
    for r in range(len(rings) - 1):
        r0, r1 = rings[r][1], rings[r + 1][1]
        if r0 == 0.0 and r1 == 0.0:
            continue
        if r0 == 0.0:  # bottom pole fan (outward)
            for j in range(radial):
                faces.append((starts[r], starts[r + 1] + j,
                              starts[r + 1] + (j + 1) % radial))
        elif r1 == 0.0:  # top pole fan (outward)
            for j in range(radial):
                faces.append((starts[r] + (j + 1) % radial,
                              starts[r] + j, starts[r + 1]))
        else:
            for j in range(radial):
                a = starts[r] + j
                b = starts[r] + (j + 1) % radial
                d = starts[r + 1] + j
                e = starts[r + 1] + (j + 1) % radial
                faces.append((a, e, d))  # outward winding
                faces.append((a, b, e))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


# ---------------------------------------------------------------------------
# Head morph targets (shape keys). All math in head-local DESIGN coords
# (x right, y up, z front); displacements converted to Blender on write.
# ---------------------------------------------------------------------------
def _falloff(x, y, cx, cy, rx, ry):
    dx = (x - cx) / rx
    dy = (y - cy) / ry
    r2 = dx * dx + dy * dy
    if r2 >= 1.0:
        return 0.0
    return 0.5 * (1.0 + math.cos(math.pi * math.sqrt(r2)))


def _clamp01(v):
    return max(0.0, min(1.0, v))


def morph_disp(name, x, y, z):
    """Displacement (design space) for morph `name` at head-local point."""
    if name == "blink_L":
        w = _falloff(x, y, -EYE_SPREAD, 0.02, 0.30, 0.42)
        vy = 1.0 + 0.6 * _clamp01((y - 0.02) / 0.42)
        return (0.0, -0.22 * vy * w, 0.12 * w)
    if name == "blink_R":
        w = _falloff(x, y, EYE_SPREAD, 0.02, 0.30, 0.42)
        vy = 1.0 + 0.6 * _clamp01((y - 0.02) / 0.42)
        return (0.0, -0.22 * vy * w, 0.12 * w)
    if name == "smile":
        d = [0.0, 0.0, 0.0]
        for sgn in (-1, 1):
            w = _falloff(x, y, sgn * 0.26, -0.34, 0.18, 0.14)
            d[0] += sgn * 0.05 * w
            d[1] += 0.10 * w
            d[2] += 0.01 * w
            w = _falloff(x, y, sgn * 0.48, -0.02, 0.22, 0.28)
            d[1] += 0.05 * w
            d[2] += 0.03 * w
        return tuple(d)
    if name == "frown":
        d = [0.0, 0.0, 0.0]
        for sgn in (-1, 1):
            w = _falloff(x, y, sgn * 0.26, -0.34, 0.18, 0.14)
            d[0] += -sgn * 0.02 * w
            d[1] += -0.09 * w
        w = _falloff(x, y, 0.0, -0.38, 0.20, 0.10)
        d[1] += 0.02 * w
        return tuple(d)
    if name == "brow_raise":
        d = [0.0, 0.0, 0.0]
        for sgn in (-1, 1):
            w = _falloff(x, y, sgn * 0.42, 0.38, 0.30, 0.16)
            d[1] += 0.12 * w
            d[2] += 0.02 * w
        return tuple(d)
    if name == "brow_lower":
        d = [0.0, 0.0, 0.0]
        for sgn in (-1, 1):
            w = _falloff(x, y, sgn * 0.42, 0.36, 0.30, 0.16)
            d[0] += -sgn * 0.05 * w
            d[1] += -0.10 * w
            d[2] += -0.01 * w
        return tuple(d)
    if name == "mouth_open":
        w = _falloff(x, y, 0.0, -0.38, 0.30, 0.17)
        dy = (0.10 if y > -0.38 else -0.13) * w
        dz = -0.20 * w
        wj = _falloff(x, y, 0.0, -0.55, 0.35, 0.25)
        return (0.0, dy - 0.05 * wj, dz)
    if name == "AA":
        w = _falloff(x, y, 0.0, -0.38, 0.32, 0.20)
        dx = math.copysign(0.03 * w * abs(x) / 0.32, x) if x != 0 else 0.0
        dy = (0.14 if y > -0.38 else -0.17) * w
        return (dx, dy, -0.22 * w)
    if name == "EE":
        w = _falloff(x, y, 0.0, -0.36, 0.34, 0.13)
        dx = math.copysign(0.10 * w * abs(x) / 0.34, x) if x != 0 else 0.0
        dy = (0.05 if y > -0.36 else -0.06) * w
        return (dx, dy, -0.06 * w)
    if name == "IH":
        w = _falloff(x, y, 0.0, -0.37, 0.30, 0.14)
        dx = math.copysign(0.07 * w * abs(x) / 0.30, x) if x != 0 else 0.0
        dy = (0.07 if y > -0.37 else -0.08) * w
        return (dx, dy, -0.08 * w)
    if name == "OO":
        w = _falloff(x, y, 0.0, -0.38, 0.26, 0.16)
        r = math.sqrt(((x) / 0.26) ** 2 + ((y + 0.38) / 0.16) ** 2)
        return (-0.45 * x * w, -0.45 * (y + 0.38) * w, (0.06 - 0.16 * r) * w)
    if name == "UU":
        w = _falloff(x, y, 0.0, -0.38, 0.20, 0.12)
        r = math.sqrt(((x) / 0.20) ** 2 + ((y + 0.38) / 0.12) ** 2)
        return (-0.50 * x * w, -0.50 * (y + 0.38) * w, (0.08 - 0.16 * r) * w)
    if name == "MBP":
        w = _falloff(x, y, 0.0, -0.38, 0.30, 0.12)
        dy = (-0.03 if y > -0.38 else 0.03) * w
        return (0.0, dy, -0.05 * w)
    if name == "FV":
        d = [0.0, 0.0, 0.0]
        w = _falloff(x, y, 0.0, -0.46, 0.28, 0.10)
        d[1] += 0.07 * w
        d[2] += -0.04 * w
        w = _falloff(x, y, 0.0, -0.30, 0.28, 0.08)
        d[1] += -0.02 * w
        return tuple(d)
    raise ValueError(name)


MORPH_NAMES = ["blink_L", "blink_R", "smile", "frown", "brow_raise",
               "brow_lower", "mouth_open", "AA", "EE", "IH", "OO", "UU",
               "MBP", "FV"]


def head_point_design(theta, phi):
    """Point on the head ellipsoid (design head-local), same as AuriModel.ts."""
    s = math.sin(phi)
    return (HEAD_RX * s * math.sin(theta),
            HEAD_RY * math.cos(phi),
            HEAD_RZ * s * math.cos(theta))


HEAD_CIRCUITS = [
    [(-0.95, 0.55), (-0.45, 0.38), (0, 0.32), (0.5, 0.42), (0.95, 0.62)],
    [(-0.8, 0.28), (-0.3, 0.2), (0.3, 0.24), (0.8, 0.36)],
    [(0.55, 1.05), (0.95, 1.2), (1.35, 1.45), (1.6, 1.75)],
    [(-0.55, 1.1), (-0.95, 1.3), (-1.25, 1.55)],
    [(-1.9, 0.9), (-1.55, 1.15), (-1.35, 1.5)],
    [(0.55, 0.75), (0.8, 0.85), (1.0, 1.0)],
    [(-1.7, 1.85), (-1.45, 1.95), (-1.15, 1.9)],
    [(1.15, 1.9), (1.45, 1.95), (1.7, 1.85)],
]

ANTENNA_PTS = [
    (0.42, 0.4, 0.12), (0.82, 0.78, 0.28), (1.18, 0.94, 0.38),
    (1.46, 0.88, 0.34), (1.58, 0.68, 0.22), (1.52, 0.5, 0.14),
]


# ---------------------------------------------------------------------------
# Skin weights (body, by normalised arc length s)
# ---------------------------------------------------------------------------
def _ss(a, b, x):
    t = _clamp01((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def skin_weights(s):
    mid = 1.0 - _ss(0.30, 0.55, s)
    base = _ss(0.30, 0.55, s) * (1.0 - _ss(0.65, 0.85, s))
    ta = _ss(0.65, 0.80, s) * (1.0 - _ss(0.80, 1.00, s))
    tb = _ss(0.80, 1.00, s)
    tot = mid + base + ta + tb
    return {"SpineMid": mid / tot, "SpineBase": base / tot,
            "TailA": ta / tot, "TailB": tb / tot}


def add_skin(obj, arm_obj, per_vert_weights):
    """per_vert_weights: list of dicts {bone: weight} aligned to vertices."""
    groups = {}
    for bone in ("Root", "SpineBase", "SpineMid", "Head", "TailA", "TailB"):
        groups[bone] = obj.vertex_groups.new(name=bone)
    for i, wdict in enumerate(per_vert_weights):
        for bone, w in wdict.items():
            if w > 0.0001:
                groups[bone].add([i], w, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    obj.parent = arm_obj
    obj.matrix_parent_inverse = Matrix.Identity(4)


# ---------------------------------------------------------------------------
# Clips. Bone poses are functions of t (seconds) returning
# {bone: (absolute design location, design Euler (rx, ry, rz))}.
# One-shots use explicit key lists instead.
# ---------------------------------------------------------------------------
def _bp(bone, dloc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    r = REST[bone]
    return ((r[0] + dloc[0], r[1] + dloc[1], r[2] + dloc[2]), rot)


def _sin(w, t, ph=0.0):
    return math.sin(w * t + ph)


def idle_bones(t):
    w = 2 * math.pi / 4.0
    return {
        "Root": _bp("Root", dloc=(0, 0.07 * _sin(w, t), 0)),
        "SpineMid": _bp("SpineMid", rot=(0, 0, 0.02 * _sin(w, t, 0.5))),
        "Head": _bp("Head", rot=(0.01 * _sin(w, t), 0, 0.015 * _sin(w, t, 1.0))),
        "TailA": _bp("TailA", rot=(0.03 * _sin(w, t, 1.5), 0, 0.05 * _sin(w, t, 2.0))),
        "TailB": _bp("TailB", rot=(0, 0, 0.08 * _sin(w, t, 2.5))),
    }


def listening_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.02 * _sin(w, t), 0)),
        "SpineMid": _bp("SpineMid", rot=(0.03, 0, 0)),
        "Head": _bp("Head", dloc=(0, 0.04, 0.05),
                    rot=(0, 0, 0.17 + 0.01 * _sin(w, t))),
        "TailA": _bp("TailA", rot=(0, 0, 0.02 * _sin(w, t))),
    }


def thinking_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.03 * _sin(w, t, 0.5), 0)),
        "SpineMid": _bp("SpineMid", rot=(0, 0, 0.02 * _sin(w, t))),
        "Head": _bp("Head", dloc=(0, 0.02, 0),
                    rot=(-0.04, 0, 0.14 + 0.01 * _sin(w, t, 1.0))),
    }


def speaking_bones(t):
    # Bob 2.0 Hz (4 cycles in 2.0 s) and sway 1.0 Hz (2 cycles): the clip
    # must close exactly or three.js pops on loop. The design doc's 2.2 Hz
    # gives 4.4 cycles in 2.0 s and does not close; 2.0 Hz is visually
    # indistinguishable at 0.06 amplitude.
    w = 2 * math.pi * 2.0
    return {
        "Root": _bp("Root", dloc=(0, 0.06 * _sin(w, t), 0)),
        "SpineMid": _bp("SpineMid", rot=(0.02 * _sin(w, t), 0, 0)),
        "Head": _bp("Head", rot=(0.03 * _sin(w, t, 0.5), 0,
                                0.01 * _sin(2 * math.pi * 1.0, t))),
    }


def explaining_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.02 * _sin(w, t, 1.0), 0)),
        "SpineMid": _bp("SpineMid", rot=(0.08 + 0.01 * _sin(w, t), 0, 0)),
        "Head": _bp("Head", dloc=(0, 0.06, 0),
                    rot=(-0.06, 0, 0.03 * _sin(w, t))),
    }


def sleeping_bones(t):
    w = 2 * math.pi / 6.0
    return {
        "Root": _bp("Root", dloc=(0, 0.04 * _sin(w, t), 0)),
        "SpineMid": _bp("SpineMid", rot=(0.02 * _sin(w, t, 0.5), 0, 0)),
        "Head": _bp("Head", rot=(0.08 + 0.01 * _sin(w, t), 0, 0.05)),
    }


REST_POSE = {b: _bp(b) for b in REST}


def _oneshot_keys(key_list):
    """key_list: [(t, {bone: pose}, {morph: value})] -> sampler form."""
    return key_list


CLIPS = [
    {"name": "idle", "dur": 4.0, "loop": True, "dt": 0.25,
     "bone_fn": idle_bones, "morphs": {}},
    {"name": "listening", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": listening_bones, "morphs": {"brow_raise": 0.4}},
    {"name": "thinking", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": thinking_bones, "morphs": {"brow_lower": 0.35}},
    {"name": "speaking", "dur": 2.0, "loop": True, "dt": 0.1,
     "bone_fn": speaking_bones, "morphs": {}},
    {"name": "explaining", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": explaining_bones, "morphs": {"smile": 0.25, "brow_raise": 0.3}},
    {"name": "success", "dur": 1.2, "loop": False,
     "keys": _oneshot_keys([
         (0.0, dict(REST_POSE), {}),
         (0.3, {"Root": _bp("Root", dloc=(0, 0.25, 0)),
                "Head": _bp("Head", dloc=(0, 0.10, 0), rot=(-0.08, 0, 0)),
                "SpineMid": _bp("SpineMid", rot=(-0.05, 0, 0))},
          {"smile": 1.0, "brow_raise": 0.6}),
         (0.8, {"Root": _bp("Root", dloc=(0, 0.05, 0)),
                "Head": _bp("Head", dloc=(0, 0.02, 0), rot=(-0.02, 0, 0)),
                "SpineMid": _bp("SpineMid", rot=(-0.01, 0, 0))},
          {"smile": 0.6, "brow_raise": 0.2}),
         (1.2, dict(REST_POSE), {}),
     ])},
    {"name": "warning", "dur": 1.5, "loop": False,
     "keys": _oneshot_keys([
         (0.0, dict(REST_POSE), {}),
         (0.5, {"Root": _bp("Root", dloc=(0, -0.03, 0)),
                "Head": _bp("Head", dloc=(0, -0.05, 0), rot=(0.12, 0, 0))},
          {"brow_lower": 0.5, "frown": 0.4}),
         (1.5, dict(REST_POSE), {}),
     ])},
    {"name": "sleeping", "dur": 6.0, "loop": True, "dt": 0.5,
     "bone_fn": sleeping_bones, "morphs": {"blink_L": 1.0, "blink_R": 1.0}},
]


# ---------------------------------------------------------------------------
# Scene build
# ---------------------------------------------------------------------------
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = 1 + 6 * FPS  # longest clip (sleeping)

    # --- materials ----------------------------------------------------------
    def principled(name, color, metallic=0.0, roughness=0.15,
                   clearcoat=0.0, clearcoat_rough=0.25,
                   emission=None, emission_strength=0.0, alpha=1.0):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Clearcoat Weight" in bsdf.inputs:
            bsdf.inputs["Clearcoat Weight"].default_value = clearcoat
            bsdf.inputs["Clearcoat Roughness"].default_value = clearcoat_rough
        if emission is not None:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        if alpha < 1.0:
            bsdf.inputs["Alpha"].default_value = alpha
            mat.blend_method = "BLEND"
        return mat

    ceramic = principled("AuriCeramic", PEARL, metallic=0.0, roughness=0.15,
                         clearcoat=1.0, clearcoat_rough=0.25)
    gold = principled("AuriGold", GOLD, metallic=0.85, roughness=0.3,
                      emission=GOLD, emission_strength=0.55)
    # Eyes: exported as KHR_materials_unlit, so the amber #EAB254 can never
    # be washed out by tone mapping (Phase 1 D1). A plain Emission node does
    # NOT trigger unlit detection in this exporter — the supported pattern
    # is the Light Path trick: Mix Shader [Is Camera Ray] between
    # Transparent and Emission. The detector then takes the Emission color
    # as the unlit base color. (Verified: plain Emission exports as a
    # standard material with black base + emissive instead.)
    eye_mat = bpy.data.materials.new("AuriEye")
    eye_mat.use_nodes = True
    nt = eye_mat.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = EYE_AMBER
    em.inputs["Strength"].default_value = 1.0
    lp = nt.nodes.new("ShaderNodeLightPath")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(tr.outputs["BSDF"], mix.inputs[1])
    nt.links.new(em.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"],
                 nt.nodes["Material Output"].inputs["Surface"])
    aura_mat = principled("AuriAura", AURA_AMBER, metallic=0.0, roughness=1.0,
                          emission=AURA_AMBER, emission_strength=0.6, alpha=0.31)
    mouth_mat = principled("AuriMouth", MOUTH_DARK, metallic=0.0, roughness=0.9)

    # --- armature -----------------------------------------------------------
    bpy.ops.object.armature_add(enter_editmode=False, location=(0, 0, 0))
    arm = bpy.context.active_object
    arm.name = "AuriArmature"
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for b in list(eb):
        eb.remove(b)
    for name in ("Root", "SpineBase", "SpineMid", "Head", "TailA", "TailB"):
        bone = eb.new(name)
        bone.head = to_blender(REST[name])
        bone.tail = to_blender(TAIL_DESIGN[name])
        if name in PARENT:
            bone.parent = eb[PARENT[name]]
    bpy.ops.object.mode_set(mode="OBJECT")

    # --- body (Phase 0 mesh, re-skinned) ------------------------------------
    body_mesh, centers, normals, binormals, arc_s = build_body_mesh()
    body_obj = bpy.data.objects.new("AuriBody", body_mesh)
    body_obj.location = (0, 0, BODY_Y)
    body_obj.data.materials.append(ceramic)
    bpy.context.collection.objects.link(body_obj)
    # One weight dict PER VERTEX (53 rings x 20 verts + 2 poles = 1062).
    # A per-ring list (55 entries) leaves 1007 verts unassigned, which the
    # exporter silently reassigns to a 'neutral_bone' (body would not sway).
    body_weights = []
    for i in range(len(centers)):
        w = skin_weights(arc_s[i])
        body_weights.extend([w] * RADIAL_M)
    body_weights.append(skin_weights(0.0))  # top pole
    body_weights.append(skin_weights(1.0))  # bottom pole
    add_skin(body_obj, arm, body_weights)

    for idx, path in enumerate(CIRCUITS, start=1):
        dense, dense_s = [], []
        for k in range(len(path) - 1):
            (t0, a0), (t1, a1) = path[k], path[k + 1]
            for s in range(6):
                f = s / 6
                p, ps = surface_point_s(centers, normals, binormals, arc_s,
                                        t0 + (t1 - t0) * f, a0 + (a1 - a0) * f,
                                        CIRCUIT_OFF)
                dense.append(to_blender(p))
                dense_s.append(ps)
        p, ps = surface_point_s(centers, normals, binormals, arc_s,
                                path[-1][0], path[-1][1], CIRCUIT_OFF)
        dense.append(to_blender(p))
        dense_s.append(ps)
        mesh, vert_s = build_tube_explicit(f"AuriCircuit_{idx:02d}", dense,
                                           CIRCUIT_R, CIRCUIT_RADIAL, dense_s)
        obj = bpy.data.objects.new(f"AuriCircuit_{idx:02d}", mesh)
        obj.location = (0, 0, BODY_Y)
        obj.data.materials.append(gold)
        bpy.context.collection.objects.link(obj)
        add_skin(obj, arm, [skin_weights(s) for s in vert_s])

    # --- head (NEW sculpt with real face topology) --------------------------
    bpy.ops.mesh.primitive_uv_sphere_add(segments=HEAD_SEGMENTS,
                                         ring_count=HEAD_RINGS, radius=1.0,
                                         location=(0, 0, 0))
    head_obj = bpy.context.active_object
    head_obj.name = "AuriHead"
    head_obj.scale = (HEAD_RX, HEAD_RZ, HEAD_RY)  # Blender (x, -z, y)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    head_obj.data.name = "AuriHead"
    for poly in head_obj.data.polygons:
        # A UV sphere primitive is flat-shaded by default: its loop normals
        # are facet normals, so the exporter splits every vertex (~4x the
        # verts and morph data). Smooth shading keeps shared vertices.
        poly.use_smooth = True
    head_obj.location = (0, 0, HEAD_Y)
    head_obj.data.materials.append(ceramic)
    # shape keys (object space is head-local Blender; convert to design)
    head_obj.shape_key_add(name="Basis", from_mix=False)
    base_cos = [v.co.copy() for v in head_obj.data.vertices]
    for mname in MORPH_NAMES:
        kb = head_obj.shape_key_add(name=mname, from_mix=False)
        for i, co in enumerate(base_cos):
            dx, dy, dz = co.x, co.z, -co.y  # Blender head-local -> design
            disp = morph_disp(mname, dx, dy, dz)
            kb.data[i].co = co + design_disp_to_blender(disp)
    add_skin(head_obj, arm,
             [{"Head": 1.0}] * len(head_obj.data.vertices))

    # --- eyes: amber cores + aura capsules (Phase 1 construction) -----------
    eye_geo = build_capsule("AuriEyeGeo", 0.115, 0.28, radial=16, cap_rings=4)
    aura_geo = build_capsule("AuriAuraGeo", 0.14, 0.34, radial=16, cap_rings=4)
    for sgn, side in ((-1, "L"), (1, "R")):
        eye = bpy.data.objects.new(f"AuriEye_{side}", eye_geo)
        eye.location = to_blender((sgn * EYE_SPREAD, HEAD_Y + 0.02, 0.69))
        eye.scale = (1.0, 0.5, 1.0)  # flatten front-back (Blender y)
        eye.data.materials.append(eye_mat)
        bpy.context.collection.objects.link(eye)
        add_skin(eye, arm, [{"Head": 1.0}] * len(eye.data.vertices))
        aura = bpy.data.objects.new(f"AuriAura_{side}", aura_geo)
        aura.location = to_blender((sgn * EYE_SPREAD, HEAD_Y + 0.02, 0.66))
        aura.scale = (1.0, 0.5, 1.0)
        aura.data.materials.append(aura_mat)
        bpy.context.collection.objects.link(aura)
        add_skin(aura, arm, [{"Head": 1.0}] * len(aura.data.vertices))

    # --- mouth interior: dark ellipsoid, hidden until a mouth morph opens ---
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=1.0,
                                         location=(0, 0, 0))
    mouth_in = bpy.context.active_object
    mouth_in.name = "AuriMouthInterior"
    mouth_in.scale = (0.28, 0.10, 0.16)  # Blender (x, -z, y) = design (0.28, 0.10, 0.16)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mouth_in.data.name = "AuriMouthInterior"
    for poly in mouth_in.data.polygons:
        poly.use_smooth = True
    mouth_in.location = to_blender((0.0, HEAD_Y - 0.38, 0.45))
    mouth_in.data.materials.append(mouth_mat)
    add_skin(mouth_in, arm, [{"Head": 1.0}] * len(mouth_in.data.vertices))

    # --- antenna: thin tendril + gold tip node (Phase 1 shape) --------------
    ant_pts = [to_blender(p) for p in
               catmull_rom_sample(ANTENNA_PTS, 24)]
    ant_mesh, _ = build_tube_explicit("AuriAntenna", ant_pts,
                                      lambda t: 0.05 - 0.03 * t, 8)
    ant_obj = bpy.data.objects.new("AuriAntenna", ant_mesh)
    ant_obj.location = (0, 0, HEAD_Y)
    ant_obj.data.materials.append(ceramic)
    bpy.context.collection.objects.link(ant_obj)
    add_skin(ant_obj, arm, [{"Head": 1.0}] * len(ant_obj.data.vertices))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.095,
                                         location=(0, 0, 0))
    tip_obj = bpy.context.active_object
    tip_obj.name = "AuriAntennaTip"
    tip_obj.data.name = "AuriAntennaTip"
    for poly in tip_obj.data.polygons:
        poly.use_smooth = True
    tip_obj.location = to_blender((ANTENNA_PTS[-1][0],
                                   HEAD_Y + ANTENNA_PTS[-1][1],
                                   ANTENNA_PTS[-1][2]))
    tip_obj.data.materials.append(gold)
    add_skin(tip_obj, arm, [{"Head": 1.0}] * len(tip_obj.data.vertices))

    # --- head circuits: 8 gold arcs on the ellipsoid (Phase 1 paths) ---------
    for idx, angles in enumerate(HEAD_CIRCUITS, start=1):
        pts3 = [head_point_design(th, ph) for th, ph in angles]
        dense = [to_blender(p) for p in catmull_rom_sample(pts3, CIRCUIT_LEN)]
        mesh, _ = build_tube_explicit(f"AuriHeadCircuit_{idx:02d}", dense,
                                      CIRCUIT_R, CIRCUIT_RADIAL)
        obj = bpy.data.objects.new(f"AuriHeadCircuit_{idx:02d}", mesh)
        obj.location = (0, 0, HEAD_Y)
        obj.data.materials.append(gold)
        bpy.context.collection.objects.link(obj)
        add_skin(obj, arm, [{"Head": 1.0}] * len(obj.data.vertices))

    # --- clips: bone actions + morph actions -> NLA strips ------------------
    def frame(t):
        return 1 + int(round(t * FPS))

    def set_bone_pose(bone_name, loc_design, rot_design, fr):
        pb = arm.pose.bones[bone_name]
        pb.rotation_mode = "QUATERNION"
        # _bp returns (ABSOLUTE design location, DELTA Euler rotation) — the
        # two components need different handling:
        # - location is absolute: matrix_basis translation t must satisfy
        #   posed_head = rest_pos + R_rest @ t, so
        #   t = R_rest^-1 @ (loc_world - rest_pos).
        # - rotation is a delta in design/world axes: express it in the
        #   bone's local frame via similarity,
        #   R_local = R_rest^-1 @ R_delta_world @ R_rest.
        # (The pre-fix code did `rest^-1 @ LocRotScale(loc, rot)`, which got
        # the absolute location right but baked the inverse rest rotation
        # into every keyframe's rotation. The first fix attempt converted
        # both as deltas, which got the rotation right but double-counted
        # the rest position — Head bone landed at z=3.55 instead of 1.55.)
        rest = pb.bone.matrix_local
        rest_rot = rest.to_quaternion()
        rest_pos = rest.translation
        loc_world = to_blender(loc_design)
        loc_local = rest_rot.conjugated() @ (loc_world - rest_pos)
        rot_world = design_euler_to_blender_quat(*rot_design)
        rot_local = rest_rot.conjugated() @ rot_world @ rest_rot
        pb.matrix_basis = Matrix.LocRotScale(loc_local, rot_local, None)
        pb.keyframe_insert("location", frame=fr)
        pb.keyframe_insert("rotation_quaternion", frame=fr)

    def build_clip(clip):
        name, dur = clip["name"], clip["dur"]
        if "keys" in clip:
            samples = [(t, poses, morphs) for t, poses, morphs in clip["keys"]]
        else:
            n = int(round(dur / clip["dt"]))
            samples = []
            for k in range(n + 1):
                t = k * clip["dt"]
                samples.append((t, clip["bone_fn"](t), clip["morphs"]))
        morph_names = []
        for _t, _p, mv in samples:
            for mname in mv:
                if mname not in morph_names:
                    morph_names.append(mname)
        # ONE slotted action per clip, shared by the armature (OBJECT slot)
        # and the head shape keys (KEY slot). A separate morph action would
        # be auto-renamed '<name>.001' (Blender forbids duplicate action
        # names) and the exporter merges animations by action name — so the
        # morphs would export as a separate '<name>.001' animation instead
        # of one merged clip. The shared action also keeps the .blend tidy.
        action = bpy.data.actions.new(name=name)
        action.use_fake_user = True
        if arm.animation_data is None:
            arm.animation_data_create()
        arm.animation_data.action = action
        for t, poses, _morphs in samples:
            for bone_name, (loc, rot) in poses.items():
                set_bone_pose(bone_name, loc, rot, frame(t))
        bpy.context.view_layer.update()
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, action)
        strip.frame_start = 1
        strip.frame_end = frame(dur)
        arm.animation_data.action = None
        if morph_names:
            sk = head_obj.data.shape_keys
            if sk.animation_data is None:
                sk.animation_data_create()
            sk.animation_data.action = action
            for t, _poses, mvals in samples:
                for mname in morph_names:
                    kb = sk.key_blocks[mname]
                    kb.value = mvals.get(mname, 0.0)
                    kb.keyframe_insert("value", frame=frame(t))
            mtrack = sk.animation_data.nla_tracks.new()
            mtrack.name = name
            mstrip = mtrack.strips.new(name, 1, action)
            mstrip.frame_start = 1
            mstrip.frame_end = frame(dur)
            sk.animation_data.action = None
        print(f"clip {name}: {dur}s, frames 1..{frame(dur)}, "
              f"{'loop' if clip['loop'] else 'one-shot'}")

    for clip in CLIPS:
        build_clip(clip)

    # reset to rest pose, frame 1, and leave NLA OFF so the file opens at
    # rest. With all 8 strips unmuted, Blender evaluates their combined
    # frame-1 pose (Head bone lands at z=3.2 instead of 1.55) — the strips
    # and actions are preserved, and the exporter gathers them from the NLA
    # tracks regardless of use_nla.
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    arm.animation_data.use_nla = False
    if head_obj.data.shape_keys.animation_data is not None:
        head_obj.data.shape_keys.animation_data.use_nla = False
    bpy.context.view_layer.update()
    scene.frame_set(1)

    # --- save + export -------------------------------------------------------
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"saved blend: {BLEND_PATH}")
    # ACTIONS mode + no force sampling: each slotted action exports once
    # (bone + morph channels merged by action name) with sparse Bezier keys
    # as CUBICSPLINE — three.js interpolates them smoothly. Force sampling
    # would bake every frame for every bone (18 channels/clip, ~70 KB) and
    # NLA_TRACKS mode forces sampling on top of that.
    export_kw = dict(
        export_format="GLB", export_apply=True, export_yup=True,
        export_texcoords=False, export_normals=True,
        export_materials="EXPORT", export_cameras=False, export_lights=False,
        export_animations=True, export_animation_mode="ACTIONS",
        export_nla_strips=False,
        export_force_sampling=False, export_skins=True, export_morph=True,
        export_morph_normal=False, export_morph_animation=True,
    )
    bpy.ops.export_scene.gltf(filepath=RAW_GLB_PATH, **export_kw)
    print(f"exported raw GLB: {RAW_GLB_PATH} "
          f"({os.path.getsize(RAW_GLB_PATH)} bytes)")
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH, **export_kw,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    print(f"exported Draco GLB: {GLB_PATH} ({os.path.getsize(GLB_PATH)} bytes)")
    import gzip
    raw = open(GLB_PATH, "rb").read()
    print(f"gzip -9: {len(gzip.compress(raw, compresslevel=9))} bytes")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            print(f"mesh {obj.name}: {len(obj.data.vertices)} verts, "
                  f"{len(obj.data.polygons)} tris")


main()
