# build_auri_v3.py — AURI Phase 3 redesign, PHASE 1: new Blender character + rig.
#
# Visual benchmark: docs/auri-lookdev/auri-redesign-reference.jpg —
# pearl-white ceramic genie-robot, oversized rounded head, big dark visor
# face with glowing amber arched happy eyes, gold side disc with an
# emerald glowing ring, flexible gold antenna with glowing tip ball, small
# torso with an emerald chart icon on the chest, articulated arms with
# white gloved open hands, translucent golden flowing genie tail with gold
# energy particles, standing on a glowing emerald ring. Palette is
# pearl-white + champagne gold + emerald (NOT sky blue — the earlier
# sky-blue ask is superseded by the user's brief §1–§3 and the reference).
#
# Architecture (differs from Phase 2 where the face demands it):
#   - The face is DIGITAL: the visor is a dark glossy shell on the head,
#     and the eyes + mouth are separate smooth meshes ON the visor with
#     their OWN morph targets (blink/happy/concerned/brow on the eyes;
#     smile/frown/visemes on the mouth). A single-mesh face cannot make
#     smooth amber arches — the ellipsoid's faces would pixelate them.
#     The multi-slot action export (one action shared by the armature,
#     eye/mouth shape keys and the holo-panel scale) was prototype-verified
#     (/tmp/proto_multislot.py): one glTF animation, bone + weights +
#     panel-scale channels merged.
#   - Skeleton: 20 bones — Root, SpineBase, SpineMid, Head, Antenna,
#     TailA/B/C, and per arm Shoulder/Elbow/Wrist + 3 finger bones
#     (Thumb/Index/Rest). Arm segments are rigid skinned meshes (robot
#     look, no deformation artifacts); joints are covered by balls/cuffs.
#   - Tail: the Phase 2 comma tube re-profiled (starts inside the torso,
#     flows out below it) with a translucent golden material + 8 gold
#     energy-particle spheres skinned to the tail bones.
#   - Holo panel (researching): translucent teal panel + emerald bar
#     chart, scale-animated in the clips (0.001 everywhere except
#     researching, where it is 1.0). If a future controller wants it
#     elsewhere it can scale the node directly.
#   - Blob shadow: a plane with a procedural radial-gradient PNG texture
#     (generated here with stdlib zlib — no PIL needed).
#   - Lighting lesson (fix7/fix8): the ceramic is a DEEPER pearl
#     (#EFE6CF, roughness 0.28) with a darker torso value step, so it
#     shades under the fix8 stage (ambient 0.40, key 1.7, rim 1.0) instead
#     of washing to uniform cream. No near-white uniform albedo.
#
# Outputs:
#   docs/auri-lookdev/blender-v3/auri-v3.blend      (rig source)
#   docs/auri-lookdev/blender-v3/auri-v3-raw.glb    (uncompressed export)
#   public/auri/auri-v3.glb                         (Draco, the deliverable)
# The frozen files public/auri/auri.glb and public/auri/auri-body.glb are
# NEVER touched.
#
# Run inside Blender 4.5.3 LTS (free, open source):
#   ~/.local/blender/blender-4.5.3-linux-x64/blender --background \
#       --python docs/auri-lookdev/blender-v3/build_auri_v3.py

import math
import os
import struct
import zlib

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

OUT_DIR = os.path.expanduser("~/workspace/indiainvest")
V3_DIR = os.path.join(OUT_DIR, "docs/auri-lookdev/blender-v3")
BLEND_PATH = os.path.join(V3_DIR, "auri-v3.blend")
GLB_PATH = os.path.join(OUT_DIR, "public/auri/auri-v3.glb")
RAW_GLB_PATH = os.path.join(V3_DIR, "auri-v3-raw.glb")
SHADOW_PNG = os.path.join(V3_DIR, "shadow-gradient.png")


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex_linear(hexstr):
    h = hexstr.lstrip("#")
    srgb = tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = tuple(_srgb_to_linear(c) for c in srgb)
    return (lin[0], lin[1], lin[2], 1.0)


# --- design-lock colours (sRGB hex -> linear, see Phase 2 RIG-NOTES) -------
PEARL = _hex_linear("#EFE6CF")        # deeper pearl: shades, never washes out
PEARL_DARK = _hex_linear("#E3D6B4")   # torso value step
GOLD = _hex_linear("#C49A3F")
EYE_AMBER = _hex_linear("#F2A93B")    # visor eyes + mouth (unlit)
EMERALD = _hex_linear("#2BD98A")      # glowing emerald elements
EMERALD_DARK = _hex_linear("#0B3D2E")  # chest disc
VISOR = _hex_linear("#0B0E0C")        # dark glossy visor
TAIL_GOLD = _hex_linear("#F2D98A")    # translucent tail
HOLO_TEAL = _hex_linear("#79D6CC")
MOUTH_DARK = (0.16, 0.07, 0.06, 1.0)

FPS = 30

# --- head -------------------------------------------------------------------
HEAD_RX, HEAD_RY, HEAD_RZ = 1.02, 0.82, 0.82
HEAD_Y = 1.62
HEAD_SEGMENTS, HEAD_RINGS = 32, 20
EYE_SPREAD = 0.38
EYE_Y = 0.10          # head-local
EYE_Z = 0.78          # head-local (just proud of the visor surface)
MOUTH_Y = -0.30       # head-local
MOUTH_Z = 0.79        # head-local

# --- torso ------------------------------------------------------------------
TORSO_RX, TORSO_RY, TORSO_RZ = 0.58, 0.55, 0.42
TORSO_Y = 0.15

# --- tail (re-profiled Phase 2 comma tube: starts inside the torso) --------
SPINE_N = 40
RADIAL_M = 12
BODY_Y = 0.0           # tail mesh is authored in design coords directly
SPINE_CTRL = [
    (0.00, 0.40, 0.00), (0.02, 0.10, 0.00), (0.10, -0.25, 0.02),
    (0.28, -0.55, 0.05), (0.55, -0.85, 0.08), (0.80, -1.12, 0.18),
    (1.05, -1.38, 0.26), (1.35, -1.48, 0.32), (1.62, -1.52, 0.34),
    (1.82, -1.46, 0.30), (1.93, -1.32, 0.22), (1.97, -1.16, 0.15),
]
RADIUS_CTRL = [
    # Fix round (Phase 1 QA F4): thinned ~0.8x toward the reference's
    # wispy translucent flame — the 0.50 max read as a thick solid comma.
    # Centreline (SPINE_CTRL) unchanged, so the span, skin weights and
    # particle placement (radius_at + 0.03) all track automatically.
    (0.000, 0.32), (0.100, 0.38), (0.200, 0.40), (0.300, 0.38),
    (0.400, 0.34), (0.550, 0.27), (0.700, 0.19), (0.820, 0.13),
    (0.920, 0.09), (0.970, 0.10), (1.000, 0.001),
]

# --- arms (design space, L = -x) -------------------------------------------
SHOULDER = {"L": (-0.52, 0.42, 0.00), "R": (0.52, 0.42, 0.00)}
ELBOW = {"L": (-0.70, 0.00, 0.02), "R": (0.70, 0.00, 0.02)}
WRIST = {"L": (-0.78, -0.40, 0.06), "R": (0.78, -0.40, 0.06)}
PALM = {"L": (-0.79, -0.55, 0.07), "R": (0.79, -0.55, 0.07)}
FINGER_THUMB = {"L": (-0.70, -0.58, 0.10), "R": (0.70, -0.58, 0.10)}
FINGER_INDEX = {"L": (-0.80, -0.66, 0.08), "R": (0.80, -0.66, 0.08)}
FINGER_REST = {"L": (-0.755, -0.66, 0.03), "R": (0.755, -0.66, 0.03)}

# --- skeleton rest positions (design space, y-up, +z front) -----------------
REST = {
    "Root": (0.0, 0.0, 0.0),
    "SpineBase": (0.0, -0.35, 0.0),
    "SpineMid": (0.0, 0.45, 0.0),
    "Head": (0.0, 1.62, 0.0),
    "Antenna": (0.02, 2.38, 0.0),
    "TailA": (0.55, -0.85, 0.08),
    "TailB": (1.20, -1.35, 0.25),
    "TailC": (1.72, -1.48, 0.30),
    "ShoulderL": SHOULDER["L"], "ElbowL": ELBOW["L"], "WristL": WRIST["L"],
    "FingerThumbL": FINGER_THUMB["L"], "FingerIndexL": FINGER_INDEX["L"],
    "FingerRestL": FINGER_REST["L"],
    "ShoulderR": SHOULDER["R"], "ElbowR": ELBOW["R"], "WristR": WRIST["R"],
    "FingerThumbR": FINGER_THUMB["R"], "FingerIndexR": FINGER_INDEX["R"],
    "FingerRestR": FINGER_REST["R"],
}
TAIL_DESIGN = {
    "Root": (0.0, 0.30, 0.0),
    "SpineBase": (0.0, 0.40, 0.0),
    "SpineMid": (0.0, 1.10, 0.0),
    "Head": (0.0, 2.20, 0.0),
    "Antenna": (0.62, 2.62, 0.03),
    "TailA": (1.20, -1.35, 0.25),
    "TailB": (1.72, -1.48, 0.30),
    "TailC": (1.95, -1.45, 0.32),
    "ShoulderL": ELBOW["L"], "ElbowL": WRIST["L"],
    "WristL": (-0.79, -0.55, 0.07),
    "FingerThumbL": (-0.70, -0.71, 0.10),
    "FingerIndexL": (-0.80, -0.79, 0.08),
    "FingerRestL": (-0.755, -0.79, 0.03),
    "ShoulderR": ELBOW["R"], "ElbowR": WRIST["R"],
    "WristR": (0.79, -0.55, 0.07),
    "FingerThumbR": (0.70, -0.71, 0.10),
    "FingerIndexR": (0.80, -0.79, 0.08),
    "FingerRestR": (0.755, -0.79, 0.03),
}
PARENT = {"SpineBase": "Root", "SpineMid": "SpineBase", "Head": "SpineMid",
          "Antenna": "Head",
          "TailA": "SpineBase", "TailB": "TailA", "TailC": "TailB",
          "ShoulderL": "SpineMid", "ShoulderR": "SpineMid",
          "ElbowL": "ShoulderL", "ElbowR": "ShoulderR",
          "WristL": "ElbowL", "WristR": "ElbowR",
          "FingerThumbL": "WristL", "FingerIndexL": "WristL",
          "FingerRestL": "WristL",
          "FingerThumbR": "WristR", "FingerIndexR": "WristR",
          "FingerRestR": "WristR"}
BONE_ORDER = ["Root", "SpineBase", "SpineMid", "Head", "Antenna",
              "TailA", "TailB", "TailC",
              "ShoulderL", "ElbowL", "WristL",
              "FingerThumbL", "FingerIndexL", "FingerRestL",
              "ShoulderR", "ElbowR", "WristR",
              "FingerThumbR", "FingerIndexR", "FingerRestR"]

# antenna curve (head-local design coords)
ANTENNA_PTS = [
    (0.00, 0.78, 0.00), (0.15, 1.05, 0.03), (0.38, 1.20, 0.06),
    (0.55, 1.16, 0.05), (0.62, 1.00, 0.03),
]


# ---------------------------------------------------------------------------
# Coordinate helpers. Design space is three.js space (y up, +z front).
# Blender is z-up, so design (x, y, z) maps to Blender (x, -z, y).
# ---------------------------------------------------------------------------
def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def design_disp_to_blender(d):
    return Vector((d[0], -d[2], d[1]))


Q_MAP = Quaternion((1.0, 0.0, 0.0), math.radians(90.0))


def design_euler_to_blender_quat(rx, ry, rz):
    q_design = Euler((rx, ry, rz), "XYZ").to_quaternion()
    return Q_MAP @ q_design @ Q_MAP.conjugated()


# ---------------------------------------------------------------------------
# Spline helpers (from Phase 2 build_auri_character.py)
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


# ---------------------------------------------------------------------------
# Mesh builders
# ---------------------------------------------------------------------------
def build_tail_mesh():
    """Genine tail tube (re-profiled Phase 2 body). Design coords."""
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
            verts.append(Vector((p.x, p.y, p.z * 0.88)))
    top_pole = len(verts)
    verts.append(centers[0].copy())
    verts[-1].z *= 0.88
    bot_pole = len(verts)
    verts.append(centers[-1].copy())
    verts[-1].z *= 0.88
    faces = []
    for i in range(SPINE_N):
        for j in range(RADIAL_M):
            a = i * RADIAL_M + j
            b = i * RADIAL_M + (j + 1) % RADIAL_M
            d = (i + 1) * RADIAL_M + j
            e = (i + 1) * RADIAL_M + (j + 1) % RADIAL_M
            faces.append((a, e, d))  # outward winding
            faces.append((a, b, e))
    for j in range(RADIAL_M):
        faces.append((top_pole, j, (j + 1) % RADIAL_M))
        base = SPINE_N * RADIAL_M
        faces.append((bot_pole, base + (j + 1) % RADIAL_M, base + j))
    mesh = bpy.data.meshes.new("AuriTail")
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh, centers, normals, binormals, arc_s


def build_tube_explicit(name, pts, radius, radial, s_list=None):
    """Tube along explicit centreline points (Blender-space Vectors)."""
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
            faces.append((a, e, d))
            faces.append((a, b, e))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh, vert_s


def build_capsule(name, radius, cyl_len, radial=16, cap_rings=4):
    """Capsule along Blender Z, centred at the origin (Phase 2 builder)."""
    half_cyl = cyl_len / 2.0
    half = half_cyl + radius
    rings = []
    rings.append((-half, 0.0))
    for k in range(1, cap_rings + 1):
        a = -math.pi / 2 + (k / cap_rings) * (math.pi / 2)
        rings.append((-half_cyl + radius * math.sin(a), radius * math.cos(a)))
    rings.append((half_cyl, radius))
    for k in range(1, cap_rings + 1):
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
    starts, idx = [], 0
    for z, rr in rings:
        starts.append(idx)
        idx += 1 if rr == 0.0 else radial
    for r in range(len(rings) - 1):
        r0, r1 = rings[r][1], rings[r + 1][1]
        if r0 == 0.0 and r1 == 0.0:
            continue
        if r0 == 0.0:
            for j in range(radial):
                faces.append((starts[r], starts[r + 1] + j,
                              starts[r + 1] + (j + 1) % radial))
        elif r1 == 0.0:
            for j in range(radial):
                faces.append((starts[r] + (j + 1) % radial,
                              starts[r] + j, starts[r + 1]))
        else:
            for j in range(radial):
                a = starts[r] + j
                b = starts[r] + (j + 1) % radial
                d = starts[r + 1] + j
                e = starts[r + 1] + (j + 1) % radial
                faces.append((a, e, d))
                faces.append((a, b, e))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


def capsule_between(name, p1_design, p2_design, radius, radial=12):
    """Capsule from design point p1 to p2, baked into mesh coords."""
    a = to_blender(p1_design)
    b = to_blender(p2_design)
    direction = b - a
    length = direction.length
    cyl_len = max(0.01, length - 2 * radius)
    mesh = build_capsule(name, radius, cyl_len, radial=radial, cap_rings=3)
    q = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    mat = Matrix.LocRotScale((a + b) / 2, q, None)
    mesh.transform(mat)
    return mesh


def ellipsoid(name, rx, ry, rz, segments=32, rings=20):
    """Ellipsoid in design coords (rx, ry, rz), centred at origin."""
    mesh = bpy.data.meshes.new(name)
    verts, faces = [], []
    for i in range(rings + 1):
        phi = math.pi * i / rings
        for j in range(segments):
            th = 2 * math.pi * j / segments
            s = math.sin(phi)
            verts.append(Vector((rx * s * math.sin(th), ry * math.cos(phi),
                                 rz * s * math.cos(th))))
    for i in range(rings):
        for j in range(segments):
            a = i * segments + j
            b = i * segments + (j + 1) % segments
            d = (i + 1) * segments + j
            e = (i + 1) * segments + (j + 1) % segments
            faces.append((a, d, e))
            faces.append((a, e, b))
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


def torus(name, major, minor, major_seg=32, minor_seg=12, plane="XZ"):
    """Torus in design coords. plane XZ = ring lies flat (axis Y);
    plane YZ = ring vertical facing X; plane XY = ring facing Z."""
    mesh = bpy.data.meshes.new(name)
    verts, faces = [], []
    for i in range(major_seg):
        u = 2 * math.pi * i / major_seg
        for j in range(minor_seg):
            v = 2 * math.pi * j / minor_seg
            cx, cy = major * math.cos(u), major * math.sin(u)
            if plane == "XZ":      # ring in XZ, tube circle in the radial/Y plane
                p = (cx + minor * math.cos(v) * math.cos(u),
                     minor * math.sin(v),
                     cy + minor * math.cos(v) * math.sin(u))
            elif plane == "YZ":    # ring in YZ, axis X
                p = (minor * math.sin(v),
                     cx + minor * math.cos(v) * math.cos(u),
                     cy + minor * math.cos(v) * math.sin(u))
            else:                  # ring in XY, axis Z
                p = (cx + minor * math.cos(v) * math.cos(u),
                     cy + minor * math.cos(v) * math.sin(u),
                     minor * math.sin(v))
            verts.append(Vector(p))
    for i in range(major_seg):
        for j in range(minor_seg):
            a = i * minor_seg + j
            b = i * minor_seg + (j + 1) % minor_seg
            d = ((i + 1) % major_seg) * minor_seg + j
            e = ((i + 1) % major_seg) * minor_seg + (j + 1) % minor_seg
            faces.append((a, b, e))
            faces.append((a, e, d))
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


def build_visor():
    """Dark glossy face shell: partial ellipsoid over the head front.
    Head-local design coords; azimuth +-62 deg, elevation -38..+28 deg."""
    nu, nv = 24, 14
    verts, faces = [], []
    for j in range(nv + 1):
        elev = math.radians(-38 + (66 * j / nv))
        for i in range(nu + 1):
            az = math.radians(-62 + (124 * i / nu))
            x = HEAD_RX * 1.02 * math.sin(az) * math.cos(elev)
            y = HEAD_RY * 1.02 * math.sin(elev)
            z = HEAD_RZ * 1.02 * math.cos(az) * math.cos(elev)
            verts.append(Vector((x, y, z)))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            b = a + 1
            d = (j + 1) * (nu + 1) + i
            e = d + 1
            # Winding is OUTWARD: (a,e,d),(a,b,e). The (a,d,e) order used
            # first is inward here (the grid's j-direction runs upward,
            # opposite to the ellipsoid builder's top-to-bottom rings) —
            # verified 0/672 outward before the flip.
            faces.append((a, e, d))
            faces.append((a, b, e))
    mesh = bpy.data.meshes.new("AuriVisor")
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


def build_eye_arc(name, radius=0.15, tube=0.042, arc_deg=150.0,
                  tubular=16, radial=8):
    """Happy-eye arch: a torus arc (upper half), closed ends, in local
    XY plane (x right, y up), flattened in z. Arc spans
    (90 - arc/2) .. (90 + arc/2) degrees so the apex is at +Y."""
    a0 = math.radians(90 - arc_deg / 2)
    a1 = math.radians(90 + arc_deg / 2)
    verts, faces = [], []
    # tube rings
    for i in range(tubular + 1):
        a = a0 + (a1 - a0) * i / tubular
        c = Vector((radius * math.cos(a), radius * math.sin(a), 0.0))
        # ring frame: radial dir in-plane, z out of plane
        radial_dir = Vector((math.cos(a), math.sin(a), 0.0))
        for j in range(radial):
            th = 2 * math.pi * j / radial
            off = radial_dir * math.cos(th) * tube + Vector((0, 0, 1)) * math.sin(th) * tube
            verts.append(c + off)
    for i in range(tubular):
        for j in range(radial):
            a = i * radial + j
            b = i * radial + (j + 1) % radial
            d = (i + 1) * radial + j
            e = (i + 1) * radial + (j + 1) % radial
            faces.append((a, b, e))
            faces.append((a, e, d))
    # end caps: fan to the arc-end centres
    for end_i, end_c in ((0, Vector((radius * math.cos(a0), radius * math.sin(a0), 0.0))),
                         (tubular, Vector((radius * math.cos(a1), radius * math.sin(a1), 0.0)))):
        pole = len(verts)
        verts.append(end_c)
        base = end_i * radial
        for j in range(radial):
            if end_i == 0:
                faces.append((pole, base + (j + 1) % radial, base + j))
            else:
                faces.append((pole, base + j, base + (j + 1) % radial))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    # Built in design-plane coords (x right, y up, z front) -> Blender.
    mesh.transform(Q_MAP.to_matrix().to_4x4())
    return mesh


def build_mouth():
    """Amber mouth line: horizontal capsule along design X, flattened
    front-back. Built along Blender Z, rotated to Blender X, then the
    Blender-Y (front-back) axis is squashed."""
    mesh = build_capsule("AuriMouthGeo", 0.035, 0.22, radial=10, cap_rings=3)
    q = Quaternion((0, 1, 0), math.radians(90.0))
    mesh.transform(Matrix.LocRotScale(Vector((0, 0, 0)), q, None))
    mesh.transform(Matrix.LocRotScale(Vector((0, 0, 0)), Quaternion(),
                                      Vector((1.0, 0.55, 1.0))))
    return mesh


# ---------------------------------------------------------------------------
# Morph targets. Eye morphs are in eye-local coords (x right, y up, z
# front, origin at the arc centre); mouth morphs in mouth-local coords.
# ---------------------------------------------------------------------------
def _clamp01(v):
    return max(0.0, min(1.0, v))


def eye_morph_disp(name, x, y, z, sgn):
    """sgn: -1 for L eye, +1 for R eye. Inner side is -sgn * x > 0."""
    R = 0.15
    inner = _clamp01((-sgn * x) / R)  # 0 outer .. 1 inner end
    if name == "blink":
        return (0.0, -0.85 * y, -0.01)
    if name == "happy":
        return (0.0, 0.09 * (1.0 - (x / R) ** 2), 0.01)
    if name == "concerned":
        return (0.0, -0.11 * inner - 0.02, 0.0)
    if name == "brow_raise":
        return (0.0, 0.06 + 0.10 * y, 0.0)
    if name == "brow_lower":
        return (0.0, -0.05 - 0.05 * inner, 0.0)
    raise ValueError(name)


EYE_MORPHS = ["blink", "happy", "concerned", "brow_raise", "brow_lower"]


def mouth_morph_disp(name, x, y, z):
    W = 0.15  # half-width of the mouth capsule
    end = _clamp01((abs(x) / W) ** 2)
    if name == "mouth_open":
        dy = y * 2.2 + (-0.06 if y < 0 else 0.0)
        return (0.0, dy, 0.02)
    if name == "smile":
        return (0.0, 0.09 * end - 0.01, 0.0)
    if name == "frown":
        return (0.0, -0.09 * end, 0.0)
    if name == "AA":
        return (0.15 * x, 2.6 * y, 0.01)
    if name == "EE":
        return (0.35 * x, -0.3 * y, 0.0)
    if name == "IH":
        return (0.20 * x, 0.0, 0.0)
    if name == "OO":
        return (-0.45 * x, 0.8 * y, 0.03)
    if name == "UU":
        return (-0.55 * x, 0.6 * y, 0.04)
    if name == "MBP":
        return (0.0, -0.75 * y, -0.01)
    if name == "FV":
        return (0.0, 0.05 if y < 0 else -0.01, 0.0)
    if name == "concerned":
        return (0.0, -0.04 * end + 0.3 * y, 0.0)
    if name == "apologetic":
        return (0.0, 0.05 * end + 0.4 * y, 0.0)
    raise ValueError(name)


MOUTH_MORPHS = ["mouth_open", "smile", "frown", "AA", "EE", "IH", "OO",
                "UU", "MBP", "FV", "concerned", "apologetic"]


# ---------------------------------------------------------------------------
# Skin weights (tail, by normalised arc length s)
# ---------------------------------------------------------------------------
def _ss(a, b, x):
    t = _clamp01((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def tail_skin_weights(s):
    mid = 1.0 - _ss(0.20, 0.30, s)
    base = _ss(0.20, 0.30, s) * (1.0 - _ss(0.42, 0.55, s))
    ta = _ss(0.42, 0.55, s) * (1.0 - _ss(0.60, 0.72, s))
    tb = _ss(0.60, 0.72, s) * (1.0 - _ss(0.80, 0.90, s))
    tc = _ss(0.80, 0.90, s)
    tot = mid + base + ta + tb + tc
    return {"SpineMid": mid / tot, "SpineBase": base / tot,
            "TailA": ta / tot, "TailB": tb / tot, "TailC": tc / tot}


def add_skin(obj, arm_obj, per_vert_weights, bones=None):
    groups = {}
    for bone in (bones or BONE_ORDER):
        groups[bone] = obj.vertex_groups.new(name=bone)
    for i, wdict in enumerate(per_vert_weights):
        for bone, w in wdict.items():
            if w > 0.0001:
                groups[bone].add([i], w, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    obj.parent = arm_obj
    obj.matrix_parent_inverse = Matrix.Identity(4)


def add_shape_keys(obj, morph_names, disp_fn):
    """disp_fn(name, x, y, z) -> (dx, dy, dz) in the mesh's LOCAL coords.
    Local coords here are DESIGN coords (x right, y up, z front) because
    every face mesh is authored with mesh.transform baked and the object
    left at identity — except the eye/mouth meshes, whose local coords
    are their own design-plane coords (same axes, different origin).
    Displacements are given in the same local frame as the vertices."""
    obj.shape_key_add(name="Basis", from_mix=False)
    # Name the shape-key block after the mesh (default 'Key'/'Key.001'
    # makes the action slots anonymous and tooling has to guess).
    obj.data.shape_keys.name = obj.name + "_Key"
    base_cos = [v.co.copy() for v in obj.data.vertices]
    for mname in morph_names:
        kb = obj.shape_key_add(name=mname, from_mix=False)
        for i, co in enumerate(base_cos):
            # Object-local Blender coords -> design-plane coords:
            # Blender (x, y, z) = design (x, -z, y) => design = (x, z, -y).
            dx, dy, dz = co.x, co.z, -co.y
            disp = disp_fn(mname, dx, dy, dz)
            kb.data[i].co = co + design_disp_to_blender(disp)


# ---------------------------------------------------------------------------
# Shadow texture (radial gradient PNG, stdlib only — no PIL needed)
# ---------------------------------------------------------------------------
def write_shadow_png(path, size=128):
    def chunk(typ, payload):
        c = struct.pack(">I", len(payload)) + typ + payload
        return c + struct.pack(">I", zlib.crc32(typ + payload) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    raw = bytearray()
    for j in range(size):
        raw.append(0)  # filter: none
        for i in range(size):
            dx = (i + 0.5) / size * 2 - 1
            dy = (j + 0.5) / size * 2 - 1
            r2 = dx * dx + dy * dy
            a = 0.0 if r2 >= 1.0 else 0.55 * (1.0 - r2) ** 2
            raw.extend((0, 0, 0, int(round(a * 255))))
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
           + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)
    print(f"shadow PNG: {path} ({len(png)} bytes)")


# ---------------------------------------------------------------------------
# Clips. Bone poses are functions of t returning
# {bone: (absolute design location, design Euler (rx, ry, rz))}.
# Morphs are {"MeshName.morphName": value}; loop clips may also give a
# morph_fn(t) for time-varying morphs (speaking visemes).
# ---------------------------------------------------------------------------
def _bp(bone, dloc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    r = REST[bone]
    return ((r[0] + dloc[0], r[1] + dloc[1], r[2] + dloc[2]), rot)


def _sin(w, t, ph=0.0):
    return math.sin(w * t + ph)


def _bump(t, c, w, period):
    d = abs((t - c + period / 2) % period - period / 2)
    return 0.5 * (1 + math.cos(math.pi * d / w)) if d < w else 0.0


def idle_bones(t):
    w1 = 2 * math.pi / 6.0    # 1 cycle in 6 s
    w3 = 2 * math.pi * 0.5     # 3 cycles
    w5 = 2 * math.pi * (5 / 6)  # 5 cycles — incommensurate feel, still closes
    return {
        # All bob components are zero-phase: the loop seam sits at rest
        # (a phase-shifted component left a 0.017 offset at t=0/6).
        "Root": _bp("Root", dloc=(0, 0.05 * _sin(w1, t)
                                 + 0.018 * _sin(w3, t)
                                 + 0.010 * _sin(w5, t), 0)),
        "SpineMid": _bp("SpineMid", rot=(0, 0, 0.015 * _sin(w1, t, 0.8))),
        "Head": _bp("Head", rot=(0.015 * _sin(w1, t, 0.5),
                                 0.07 * _sin(w1, t, 2.0) + 0.04 * _sin(w5, t, 0.7),
                                 0.03 * _sin(w3, t, 0.4))),
        "TailA": _bp("TailA", rot=(0, 0, 0.05 * _sin(w1, t, 1.0))),
        "TailB": _bp("TailB", rot=(0, 0, 0.08 * _sin(w1, t, 2.0))),
        "TailC": _bp("TailC", rot=(0, 0, 0.06 * _sin(w1, t, 2.6))),
        "Antenna": _bp("Antenna", rot=(0.03 * _sin(w1, t), 0,
                                       0.06 * _sin(w3, t, 1.0))),
        "ShoulderL": _bp("ShoulderL", rot=(0, 0, -0.03 * _sin(w1, t))),
        "ShoulderR": _bp("ShoulderR", rot=(0, 0, 0.03 * _sin(w1, t, 0.6))),
        "ElbowL": _bp("ElbowL", rot=(-0.02 * _sin(w3, t), 0, 0)),
        "ElbowR": _bp("ElbowR", rot=(-0.02 * _sin(w3, t, 0.9), 0, 0)),
    }


def listening_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.02 * _sin(w, t), 0)),
        "Head": _bp("Head", rot=(0.02, 0, 0.15 + 0.01 * _sin(w, t))),
        "SpineMid": _bp("SpineMid", rot=(0, 0, 0.01 * _sin(w, t))),
        "TailA": _bp("TailA", rot=(0, 0, 0.02 * _sin(w, t))),
    }


def thinking_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.02 * _sin(w, t, 0.5), 0)),
        "Head": _bp("Head", rot=(0.06, 0, 0.12 + 0.01 * _sin(w, t, 1.0))),
        "ShoulderR": _bp("ShoulderR", rot=(-0.55, 0, 0.25)),
        "ElbowR": _bp("ElbowR", rot=(-1.85 + 0.03 * _sin(w, t), 0, 0)),
        "WristR": _bp("WristR", rot=(-0.35, 0, 0)),
        "Antenna": _bp("Antenna", rot=(0, 0, 0.05 * _sin(w, t, 0.5))),
    }


def researching_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.02 * _sin(w, t, 1.0), 0)),
        "Head": _bp("Head", rot=(-0.02, 0.35, 0)),
        "ShoulderR": _bp("ShoulderR", rot=(-1.05, 0, 0.45)),
        "ElbowR": _bp("ElbowR", rot=(-0.35, 0, 0)),
        "WristR": _bp("WristR", rot=(-0.20, 0, 0)),
        "FingerRestR": _bp("FingerRestR", rot=(-0.8, 0, 0)),
        "FingerThumbR": _bp("FingerThumbR", rot=(0, 0, 0.4)),
    }


def speaking_bones(t):
    w2 = 2 * math.pi * 2.0
    w1 = 2 * math.pi * 1.0
    return {
        "Root": _bp("Root", dloc=(0, 0.05 * _sin(w2, t), 0)),
        "Head": _bp("Head", rot=(0.04 * _sin(w2, t, 0.5),
                                 0.02 * _sin(w1, t), 0)),
        "ShoulderR": _bp("ShoulderR", rot=(-0.45 + 0.12 * _sin(w1, t), 0, 0.15)),
        "ElbowR": _bp("ElbowR", rot=(-0.30, 0, 0)),
        "WristR": _bp("WristR", rot=(0, 0, 0.15 * _sin(w1, t, 1.0))),
        "TailA": _bp("TailA", rot=(0, 0, 0.03 * _sin(w1, t))),
    }


def idle_morphs(t):
    # Fix round (Phase 1 QA F1): two IRREGULAR blinks in the 6 s loop.
    # Centres 1.75 s and 4.375 s (gaps 2.625 s / 3.375 s across the seam),
    # half-width 0.15 s — a snappy blink, not a slow close. Both eyes
    # together, peak 1.0. Sampled at dt 0.125 so the peak lands on a key
    # (1.75 and 4.375 are both on the 0.125 grid).
    blink = _bump(t, 1.75, 0.15, 6.0) + _bump(t, 4.375, 0.15, 6.0)
    return {
        "AuriEye_L.blink": 1.0 * blink,
        "AuriEye_R.blink": 1.0 * blink,
    }


def speaking_morphs(t):
    # Viseme cycle, periodic in the 2.0 s loop (bumps close exactly).
    # Plus one blink mid-cycle — a speaking loop with no blink reads dead.
    return {
        "AuriMouth.AA": 0.85 * _bump(t, 0.2, 0.30, 2.0),
        "AuriMouth.EE": 0.85 * _bump(t, 0.6, 0.30, 2.0),
        "AuriMouth.OO": 0.85 * _bump(t, 1.0, 0.30, 2.0),
        "AuriMouth.UU": 0.85 * _bump(t, 1.4, 0.30, 2.0),
        "AuriMouth.MBP": 0.85 * _bump(t, 1.8, 0.28, 2.0),
        "AuriEye_L.blink": 1.0 * _bump(t, 1.0, 0.12, 2.0),
        "AuriEye_R.blink": 1.0 * _bump(t, 1.0, 0.12, 2.0),
    }


def explaining_bones(t):
    w = 2 * math.pi / 3.0
    return {
        "Root": _bp("Root", dloc=(0, 0.02 * _sin(w, t, 1.0), 0)),
        "SpineMid": _bp("SpineMid", rot=(0, 0.08, 0)),
        "Head": _bp("Head", rot=(-0.03, 0.28, 0.02 * _sin(w, t))),
        "ShoulderR": _bp("ShoulderR", rot=(-0.90, 0, 0.90)),
        "ElbowR": _bp("ElbowR", rot=(-0.15, 0, 0)),
        "WristR": _bp("WristR", rot=(-0.10, 0, 0)),
        "FingerRestR": _bp("FingerRestR", rot=(-1.0, 0, 0)),
        "FingerThumbR": _bp("FingerThumbR", rot=(0, 0, 0.4)),
    }


REST_POSE = {b: _bp(b) for b in REST}

# Morph keys are "MeshName.morphName".
EYE_HAPPY = {"AuriEye_L.happy": 1.0, "AuriEye_R.happy": 1.0}
EYE_HAPPY_08 = {"AuriEye_L.happy": 0.8, "AuriEye_R.happy": 0.8}
EYE_HAPPY_09 = {"AuriEye_L.happy": 0.9, "AuriEye_R.happy": 0.9}
EYE_HAPPY_06 = {"AuriEye_L.happy": 0.6, "AuriEye_R.happy": 0.6}

CLIPS = [
    {"name": "idle", "dur": 6.0, "loop": True, "dt": 0.125,
     "bone_fn": idle_bones, "morph_fn": idle_morphs},
    {"name": "greeting", "dur": 2.5, "loop": False,
     "keys": [
         (0.0, dict(REST_POSE), {}),
         (0.5, {"Root": _bp("Root", dloc=(0, 0.10, 0)),
                "Head": _bp("Head", rot=(-0.06, 0, 0)),
                "ShoulderR": _bp("ShoulderR", rot=(-0.25, 0, 1.85)),
                "ElbowR": _bp("ElbowR", rot=(-0.55, 0, 0)),
                "WristR": _bp("WristR", rot=(0, 0, 0.35))},
          {**{"AuriMouth.smile": 1.0}, **EYE_HAPPY}),
         (1.0, {"WristR": _bp("WristR", rot=(0, 0, -0.35))},
          {**{"AuriMouth.smile": 1.0}, **EYE_HAPPY}),
         (1.5, {"WristR": _bp("WristR", rot=(0, 0, 0.35))},
          {**{"AuriMouth.smile": 1.0}, **EYE_HAPPY}),
         (2.0, {"ShoulderR": _bp("ShoulderR", rot=(-0.25, 0, 1.70)),
                "WristR": _bp("WristR", rot=(0, 0, -0.15))},
          {**{"AuriMouth.smile": 0.8}, **EYE_HAPPY_08}),
         (2.5, dict(REST_POSE), {}),
     ]},
    {"name": "listening", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": listening_bones,
     "morphs": {"AuriEye_L.brow_raise": 0.5, "AuriEye_R.brow_raise": 0.5}},
    {"name": "thinking", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": thinking_bones,
     "morphs": {"AuriEye_L.brow_lower": 0.4, "AuriEye_R.brow_lower": 0.4,
                "AuriEye_L.concerned": 0.3, "AuriEye_R.concerned": 0.3,
                "AuriMouth.concerned": 0.25}},
    {"name": "researching", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": researching_bones, "panel_scale": 1.0,
     "morphs": {"AuriEye_L.brow_raise": 0.3, "AuriEye_R.brow_raise": 0.3,
                "AuriMouth.smile": 0.2}},
    {"name": "speaking", "dur": 2.0, "loop": True, "dt": 0.1,
     "bone_fn": speaking_bones, "morph_fn": speaking_morphs},
    {"name": "positive", "dur": 1.5, "loop": False,
     "keys": [
         (0.0, dict(REST_POSE), {}),
         (0.5, {"Root": _bp("Root", dloc=(0, 0.18, 0)),
                "Head": _bp("Head", rot=(-0.08, 0, 0)),
                # Fix round (Phase 1 QA F4/F6): arms RAISED in a V
                # (~36 deg above horizontal, z +/-2.20) as in the
                # reference Happy pose — not horizontal (was +/-1.50).
                "ShoulderL": _bp("ShoulderL", rot=(0, 0, -2.20)),
                "ShoulderR": _bp("ShoulderR", rot=(0, 0, 2.20)),
                "ElbowL": _bp("ElbowL", rot=(-0.30, 0, 0)),
                "ElbowR": _bp("ElbowR", rot=(-0.30, 0, 0)),
                "FingerIndexL": _bp("FingerIndexL", rot=(-1.3, 0, 0)),
                "FingerIndexR": _bp("FingerIndexR", rot=(-1.3, 0, 0)),
                "FingerRestL": _bp("FingerRestL", rot=(-1.3, 0, 0)),
                "FingerRestR": _bp("FingerRestR", rot=(-1.3, 0, 0)),
                "FingerThumbL": _bp("FingerThumbL", rot=(-0.8, 0, 0)),
                "FingerThumbR": _bp("FingerThumbR", rot=(-0.8, 0, 0))},
          {**{"AuriMouth.smile": 0.9}, **EYE_HAPPY_09}),
         (1.0, {"Root": _bp("Root", dloc=(0, 0.06, 0)),
                "ShoulderL": _bp("ShoulderL", rot=(0, 0, -2.05)),
                "ShoulderR": _bp("ShoulderR", rot=(0, 0, 2.05)),
                "FingerIndexL": _bp("FingerIndexL", rot=(-1.3, 0, 0)),
                "FingerIndexR": _bp("FingerIndexR", rot=(-1.3, 0, 0)),
                "FingerRestL": _bp("FingerRestL", rot=(-1.3, 0, 0)),
                "FingerRestR": _bp("FingerRestR", rot=(-1.3, 0, 0)),
                "FingerThumbL": _bp("FingerThumbL", rot=(-0.8, 0, 0)),
                "FingerThumbR": _bp("FingerThumbR", rot=(-0.8, 0, 0))},
          {**{"AuriMouth.smile": 0.6}, **EYE_HAPPY_06}),
         (1.5, dict(REST_POSE), {}),
     ]},
    {"name": "negative", "dur": 2.0, "loop": False,
     "keys": [
         (0.0, dict(REST_POSE), {}),
         (0.6, {"Root": _bp("Root", dloc=(0, -0.04, 0)),
                "Head": _bp("Head", rot=(0.10, 0, 0.05)),
                "ShoulderL": _bp("ShoulderL", rot=(0, 0, -0.12)),
                "ShoulderR": _bp("ShoulderR", rot=(0, 0, 0.12))},
          {"AuriEye_L.concerned": 0.8, "AuriEye_R.concerned": 0.8,
           "AuriEye_L.brow_lower": 0.5, "AuriEye_R.brow_lower": 0.5,
           "AuriMouth.frown": 0.7}),
         (1.4, {"Root": _bp("Root", dloc=(0, -0.04, 0)),
                "Head": _bp("Head", rot=(0.10, 0, 0.05)),
                "ShoulderL": _bp("ShoulderL", rot=(0, 0, -0.12)),
                "ShoulderR": _bp("ShoulderR", rot=(0, 0, 0.12))},
          {"AuriEye_L.concerned": 0.8, "AuriEye_R.concerned": 0.8,
           "AuriEye_L.brow_lower": 0.5, "AuriEye_R.brow_lower": 0.5,
           "AuriMouth.frown": 0.7}),
         (2.0, dict(REST_POSE), {}),
     ]},
    {"name": "explaining", "dur": 3.0, "loop": True, "dt": 0.25,
     "bone_fn": explaining_bones,
     "morphs": {"AuriMouth.smile": 0.3,
                "AuriEye_L.brow_raise": 0.3, "AuriEye_R.brow_raise": 0.3}},
    {"name": "error", "dur": 2.5, "loop": False,
     "keys": [
         (0.0, dict(REST_POSE), {}),
         (0.6, {"Head": _bp("Head", rot=(0.08, 0, 0)),
                "ShoulderL": _bp("ShoulderL", rot=(-0.70, 0, -0.35)),
                "ShoulderR": _bp("ShoulderR", rot=(-0.70, 0, 0.35)),
                "ElbowL": _bp("ElbowL", rot=(-0.50, 0, 0)),
                "ElbowR": _bp("ElbowR", rot=(-0.50, 0, 0))},
          {"AuriEye_L.concerned": 0.7, "AuriEye_R.concerned": 0.7,
           "AuriMouth.apologetic": 0.9}),
         (1.6, {"Head": _bp("Head", rot=(0.08, 0, 0)),
                "ShoulderL": _bp("ShoulderL", rot=(-0.70, 0, -0.35)),
                "ShoulderR": _bp("ShoulderR", rot=(-0.70, 0, 0.35)),
                "ElbowL": _bp("ElbowL", rot=(-0.50, 0, 0)),
                "ElbowR": _bp("ElbowR", rot=(-0.50, 0, 0))},
          {"AuriEye_L.concerned": 0.7, "AuriEye_R.concerned": 0.7,
           "AuriMouth.apologetic": 0.9}),
         (2.5, dict(REST_POSE), {}),
     ]},
    {"name": "goodbye", "dur": 2.5, "loop": False,
     "keys": [
         (0.0, dict(REST_POSE), {}),
         (0.5, {"Root": _bp("Root", dloc=(0, 0.08, 0)),
                "Head": _bp("Head", rot=(-0.04, 0, 0)),
                "ShoulderR": _bp("ShoulderR", rot=(-0.20, 0, 1.60)),
                "ElbowR": _bp("ElbowR", rot=(-0.50, 0, 0)),
                "WristR": _bp("WristR", rot=(0, 0, 0.30))},
          {**{"AuriMouth.smile": 0.8}, **EYE_HAPPY_08}),
         (1.0, {"WristR": _bp("WristR", rot=(0, 0, -0.30))},
          {**{"AuriMouth.smile": 0.8}, **EYE_HAPPY_08}),
         (1.5, {"WristR": _bp("WristR", rot=(0, 0, 0.30))},
          {**{"AuriMouth.smile": 0.8}, **EYE_HAPPY_08}),
         (2.0, {"ShoulderR": _bp("ShoulderR", rot=(-0.20, 0, 1.45)),
                "WristR": _bp("WristR", rot=(0, 0, -0.10))},
          {**{"AuriMouth.smile": 0.6}, **EYE_HAPPY_06}),
         (2.5, dict(REST_POSE), {}),
     ]},
]


# ---------------------------------------------------------------------------
# Scene build
# ---------------------------------------------------------------------------
def box_mesh(name, centre_design, size_design):
    """Axis-aligned box in design coords -> Blender mesh."""
    cx, cy, cz = centre_design
    sx, sy, sz = size_design
    verts = []
    for dx in (-sx / 2, sx / 2):
        for dy in (-sy / 2, sy / 2):
            for dz in (-sz / 2, sz / 2):
                verts.append(to_blender((cx + dx, cy + dy, cz + dz)))
    # vertex order: (x-,y-,z-),(x-,y-,z+),(x-,y+,z-),(x-,y+,z+),
    #               (x+,y-,z-),(x+,y-,z+),(x+,y+,z-),(x+,y+,z+)
    faces = [(0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5),
             (0, 4, 5), (0, 5, 1), (2, 3, 7), (2, 7, 6),
             (0, 2, 6), (0, 6, 4), (1, 5, 7), (1, 7, 3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = False
    return mesh


def repair_weights_channels(glb_path):
    """Repair Blender 4.5.3 glTF exporter mis-wiring (verified on this rig):
    in some clips a `weights` channel points at the WRONG sampler — a
    duplicate of sampler 0 (a bone translation/rotation track) — while the
    real SCALAR weights sampler sits orphaned in the same animation.
    Affected in the first export: thinking (both eyes), negative (both
    eyes), speaking (mouth). Root cause is in the exporter's multi-slot
    action merge (anim_utils.merge_tracks_perform / link_samplers): the
    per-object animations for one shared action are merged, and some
    weights channels land one sampler past their real sampler. The real
    sampler is always present but unreferenced, so the repair is exact:
    re-point each weights channel at the sampler whose output accessor is
    SCALAR with count == keys * morph_count (*3 for CUBICSPLINE), then
    drop samplers no channel references. The BIN chunk is untouched
    (only JSON sampler objects / channel indices change). Fails loudly
    if any weights channel cannot be repaired.
    """
    import json as _json
    data = open(glb_path, "rb").read()
    assert data[:4] == b"glTF", "not a GLB file"
    clen, = struct.unpack("<I", data[12:16])
    js = _json.loads(data[20:20 + clen])
    bin_chunk = data[20 + clen:]
    bin_off = 20 + clen + 8  # start of BIN data (after chunk header)
    bin_data = data[bin_off:]
    nodes = js["nodes"]
    morph_counts = {}
    for n in nodes:
        if "mesh" in n:
            m = js["meshes"][n["mesh"]]
            morph_counts[n.get("name")] = len(
                m["primitives"][0].get("targets", []))

    def acc_bytes(ai):
        a = js["accessors"][ai]
        bv = js["bufferViews"][a["bufferView"]]
        o = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        return bin_data[o:o + a["count"] * ncomp * 4]

    fixed = 0
    dropped = 0
    for anim in js.get("animations", []):
        # map sampler index -> whether any channel references it
        referenced = set()
        for ch in anim["channels"]:
            referenced.add(ch["sampler"])
        for ch in anim["channels"]:
            if ch["target"]["path"] != "weights":
                continue
            node_name = nodes[ch["target"]["node"]].get("name")
            sm = anim["samplers"][ch["sampler"]]
            inp = js["accessors"][sm["input"]]
            out = js["accessors"][sm["output"]]
            keys = inp["count"]
            want = keys * morph_counts[node_name] * (
                3 if sm.get("interpolation") == "CUBICSPLINE" else 1)
            if out["type"] == "SCALAR" and out["count"] == want:
                continue
            # find the orphan samplers with the right output shape
            candidates = []
            for idx, s in enumerate(anim["samplers"]):
                if idx in referenced:
                    continue
                o = js["accessors"][s["output"]]
                i = js["accessors"][s["input"]]
                if (o["type"] == "SCALAR" and o["count"] == want
                        and i["count"] == keys
                        and s.get("interpolation") == sm.get("interpolation")):
                    candidates.append(idx)
            if not candidates:
                raise RuntimeError(
                    f"repair: {anim['name']}/{node_name} weights channel "
                    f"has no repair candidate")
            # Symmetric morphs (both eyes) produce byte-identical
            # samplers; then any candidate carries the same data and the
            # choice is arbitrary. If candidates DIFFER, the repair cannot
            # tell them apart — fail loudly instead of guessing.
            blobs = {acc_bytes(anim["samplers"][c]["output"])
                     for c in candidates}
            if len(blobs) != 1:
                raise RuntimeError(
                    f"repair: {anim['name']}/{node_name} weights channel "
                    f"has {len(candidates)} differing candidates "
                    f"{candidates} — manual inspection needed")
            print(f"repair: {anim['name']}/{node_name} weights sampler "
                  f"{ch['sampler']} -> {candidates[0]} "
                  f"({len(candidates)} identical candidates)")
            ch["sampler"] = candidates[0]
            referenced.add(candidates[0])
            fixed += 1
        # drop samplers no channel references, remap indices
        keep = sorted({ch["sampler"] for ch in anim["channels"]})
        remap = {old: new for new, old in enumerate(keep)}
        dropped += len(anim["samplers"]) - len(keep)
        anim["samplers"] = [anim["samplers"][old] for old in keep]
        for ch in anim["channels"]:
            ch["sampler"] = remap[ch["sampler"]]
    new_json = _json.dumps(js, separators=(",", ":")).encode("utf-8")
    # pad JSON chunk to 4-byte alignment with spaces (spec-legal)
    new_json += b" " * ((4 - len(new_json) % 4) % 4)
    out = (b"glTF" + struct.pack("<II", 2, 12 + 8 + len(new_json)
                                 + len(bin_chunk))
           + struct.pack("<I", len(new_json)) + b"JSON" + new_json
           + bin_chunk)
    open(glb_path, "wb").write(out)
    print(f"repair: fixed {fixed} weights channels, dropped {dropped} "
          f"orphan samplers; GLB now {len(out)} bytes")
    return fixed


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = 1 + 6 * FPS  # longest clip (idle)

    write_shadow_png(SHADOW_PNG)

    # --- materials ----------------------------------------------------------
    def principled(name, color, metallic=0.0, roughness=0.28,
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

    def unlit(name, color):
        """KHR_materials_unlit via the Phase 2 Light Path trick."""
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.remove(nt.nodes["Principled BSDF"])
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = color
        em.inputs["Strength"].default_value = 1.0
        lp = nt.nodes.new("ShaderNodeLightPath")
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        mix = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
        nt.links.new(tr.outputs["BSDF"], mix.inputs[1])
        nt.links.new(em.outputs["Emission"], mix.inputs[2])
        nt.links.new(mix.outputs["Shader"],
                     nt.nodes["Material Output"].inputs["Surface"])
        return mat

    ceramic = principled("AuriCeramic", PEARL, metallic=0.0, roughness=0.28,
                         clearcoat=0.6, clearcoat_rough=0.3)
    ceramic_dark = principled("AuriCeramicDark", PEARL_DARK, metallic=0.0,
                              roughness=0.30, clearcoat=0.5, clearcoat_rough=0.3)
    gold = principled("AuriGold", GOLD, metallic=0.9, roughness=0.28,
                      emission=GOLD, emission_strength=0.4)
    gold_bright = principled("AuriGoldBright", GOLD, metallic=0.9,
                             roughness=0.25, emission=GOLD,
                             emission_strength=1.2)
    emerald = principled("AuriEmerald", EMERALD, metallic=0.0, roughness=0.3,
                         emission=EMERALD, emission_strength=1.4)
    emerald_dark = principled("AuriEmeraldDark", EMERALD_DARK, metallic=0.0,
                              roughness=0.4, emission=EMERALD,
                              emission_strength=0.25)
    visor_mat = principled("AuriVisor", VISOR, metallic=0.15, roughness=0.12,
                           clearcoat=1.0, clearcoat_rough=0.1)
    eye_mat = unlit("AuriEye", EYE_AMBER)
    mouth_mat = unlit("AuriMouth", EYE_AMBER)
    tail_mat = principled("AuriTail", TAIL_GOLD, metallic=0.0, roughness=0.35,
                          emission=GOLD, emission_strength=0.3, alpha=0.6)
    holo_mat = principled("AuriHolo", HOLO_TEAL, metallic=0.0, roughness=0.2,
                          emission=HOLO_TEAL, emission_strength=0.8, alpha=0.4)
    # blob shadow: radial-gradient texture, alpha from the texture
    shadow_mat = bpy.data.materials.new("AuriShadow")
    shadow_mat.use_nodes = True
    img = bpy.data.images.load(SHADOW_PNG)
    img.alpha_mode = "STRAIGHT"
    nt = shadow_mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 1.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    shadow_mat.blend_method = "BLEND"

    # --- armature -----------------------------------------------------------
    bpy.ops.object.armature_add(enter_editmode=False, location=(0, 0, 0))
    arm = bpy.context.active_object
    arm.name = "AuriArmature"
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for b in list(eb):
        eb.remove(b)
    for name in BONE_ORDER:
        bone = eb.new(name)
        bone.head = to_blender(REST[name])
        bone.tail = to_blender(TAIL_DESIGN[name])
        if name in PARENT:
            bone.parent = eb[PARENT[name]]
    bpy.ops.object.mode_set(mode="OBJECT")

    def link(obj):
        # Operator-created objects are already in the collection;
        # objects created with bpy.data.objects.new are not.
        try:
            bpy.context.collection.objects.link(obj)
        except RuntimeError:
            pass
        return obj

    def skinned(obj, mat, weights):
        obj.data.materials.append(mat)
        link(obj)
        add_skin(obj, arm, weights)
        return obj

    # --- tail (translucent gold) + gold energy particles --------------------
    tail_mesh, centers, normals, binormals, arc_s = build_tail_mesh()
    tail_obj = bpy.data.objects.new("AuriTail", tail_mesh)
    tail_weights = []
    for i in range(len(centers)):
        w = tail_skin_weights(arc_s[i])
        tail_weights.extend([w] * RADIAL_M)
    tail_weights.append(tail_skin_weights(0.0))   # top pole
    tail_weights.append(tail_skin_weights(1.0))   # bottom pole
    skinned(tail_obj, tail_mat, tail_weights)

    # gold energy particles along the tail centreline
    part_mesh = bpy.data.meshes.new("AuriParticleGeo")
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.045,
                                         location=(0, 0, 0))
    _tmp = bpy.context.active_object
    part_mesh = _tmp.data
    part_mesh.name = "AuriParticleGeo"  # never leave a default 'Sphere' name
    bpy.data.objects.remove(_tmp, do_unlink=True)
    for k, s in enumerate((0.55, 0.62, 0.70, 0.78, 0.85, 0.90, 0.94, 0.97)):
        n = len(centers) - 1
        u = s * n
        i = min(int(math.floor(u)), n - 1)
        f = u - i
        c = centers[i].lerp(centers[i + 1], f)
        nn = normals[i].lerp(normals[i + 1], f).normalized()
        bb = binormals[i].lerp(binormals[i + 1], f).normalized()
        r = radius_at(arc_s[i] + (arc_s[i + 1] - arc_s[i]) * f) + 0.03
        th = math.radians(40 + k * 137.5)  # golden-angle spread
        p = c + (nn * math.cos(th) + bb * math.sin(th)) * r
        p.z *= 0.88
        obj = bpy.data.objects.new(f"AuriParticle_{k + 1:02d}", part_mesh)
        obj.location = to_blender(p)
        w = tail_skin_weights(s)
        skinned(obj, gold_bright, [w] * len(part_mesh.vertices))

    # --- torso --------------------------------------------------------------
    torso_mesh = ellipsoid("AuriTorso", TORSO_RX, TORSO_RY, TORSO_RZ,
                           segments=28, rings=18)
    torso_obj = bpy.data.objects.new("AuriTorso", torso_mesh)
    torso_obj.location = to_blender((0.0, TORSO_Y, 0.0))
    torso_weights = []
    for v in torso_mesh.vertices:
        y = v.co.z  # Blender z = design y (mesh built in design coords)
        wm = _ss(0.0, 0.25, y + TORSO_Y)
        torso_weights.append({"SpineMid": wm, "SpineBase": 1.0 - wm})
    skinned(torso_obj, ceramic_dark, torso_weights)

    # neck ring + waist ring (gold)
    for name, radius, tube, y in (("AuriNeckRing", 0.34, 0.045, 0.60),
                                  ("AuriWaistRing", 0.47, 0.04, -0.38)):
        mesh = torus(name, radius, tube, major_seg=24, minor_seg=8, plane="XZ")
        obj = bpy.data.objects.new(name, mesh)
        obj.location = to_blender((0.0, y, 0.0))
        skinned(obj, gold, [{"SpineMid": 1.0}] * len(mesh.vertices))

    # chest icon: dark emerald disc + 3 glowing bars (mini bar chart)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.15, depth=0.03,
                                        location=(0, 0, 0))
    disc_obj = bpy.context.active_object
    disc_obj.name = "AuriChestDisc"
    disc_obj.data.name = "AuriChestDisc"
    disc_obj.rotation_euler = (math.radians(90), 0, 0)  # axis -> design +Z
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    disc_obj.location = to_blender((0.0, 0.30, 0.41))
    skinned(disc_obj, emerald_dark,
            [{"SpineMid": 1.0}] * len(disc_obj.data.vertices))
    for k, h in enumerate((0.05, 0.09, 0.13)):
        mesh = box_mesh(f"AuriChestBar_{k + 1}",
                        (-0.065 + 0.065 * k, 0.22 + h / 2, 0.435),
                        (0.035, h, 0.02))
        obj = bpy.data.objects.new(f"AuriChestBar_{k + 1}", mesh)
        skinned(obj, emerald, [{"SpineMid": 1.0}] * len(mesh.vertices))

    # --- head ---------------------------------------------------------------
    bpy.ops.mesh.primitive_uv_sphere_add(segments=HEAD_SEGMENTS,
                                         ring_count=HEAD_RINGS, radius=1.0,
                                         location=(0, 0, 0))
    head_obj = bpy.context.active_object
    head_obj.name = "AuriHead"
    head_obj.scale = (HEAD_RX, HEAD_RZ, HEAD_RY)  # Blender (x, -z, y)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    head_obj.data.name = "AuriHead"
    for poly in head_obj.data.polygons:
        poly.use_smooth = True
    head_obj.location = (0, 0, HEAD_Y)
    skinned(head_obj, ceramic, [{"Head": 1.0}] * len(head_obj.data.vertices))

    # visor (dark glossy face shell)
    visor_obj = bpy.data.objects.new("AuriVisor", build_visor())
    visor_obj.location = (0, 0, HEAD_Y)
    skinned(visor_obj, visor_mat, [{"Head": 1.0}] * len(visor_obj.data.vertices))

    # eyes: amber arches on the visor, with their own morphs
    eye_objs = {}
    for sgn, side in ((-1, "L"), (1, "R")):
        mesh = build_eye_arc(f"AuriEye_{side}")
        obj = bpy.data.objects.new(f"AuriEye_{side}", mesh)
        obj.location = to_blender((sgn * EYE_SPREAD, HEAD_Y + EYE_Y, EYE_Z))
        obj.data.materials.append(eye_mat)
        link(obj)
        add_skin(obj, arm, [{"Head": 1.0}] * len(mesh.vertices))
        add_shape_keys(obj, EYE_MORPHS,
                       lambda n, x, y, z, s=sgn: eye_morph_disp(n, x, y, z, s))
        eye_objs[side] = obj

    # mouth: amber line on the visor, with viseme morphs
    mouth_obj = bpy.data.objects.new("AuriMouth", build_mouth())
    mouth_obj.location = to_blender((0.0, HEAD_Y + MOUTH_Y, MOUTH_Z))
    mouth_obj.data.materials.append(mouth_mat)
    link(mouth_obj)
    add_skin(mouth_obj, arm, [{"Head": 1.0}] * len(mouth_obj.data.vertices))
    add_shape_keys(mouth_obj, MOUTH_MORPHS, mouth_morph_disp)

    # side discs: gold + emerald glowing ring (headphone-style)
    for sgn, side in ((-1, "L"), (1, "R")):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.30,
                                            depth=0.10, location=(0, 0, 0))
        disc = bpy.context.active_object
        disc.name = f"AuriSideDisc_{side}"
        disc.data.name = f"AuriSideDisc_{side}"
        disc.rotation_euler = (0, math.radians(90), 0)  # axis -> design X
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        disc.location = to_blender((sgn * 0.98, HEAD_Y, 0.0))
        skinned(disc, gold, [{"Head": 1.0}] * len(disc.data.vertices))
        mesh = torus(f"AuriSideRing_{side}", 0.30, 0.035,
                     major_seg=24, minor_seg=8, plane="YZ")
        ring = bpy.data.objects.new(f"AuriSideRing_{side}", mesh)
        ring.location = to_blender((sgn * 1.04, HEAD_Y, 0.0))
        skinned(ring, emerald, [{"Head": 1.0}] * len(mesh.vertices))

    # --- antenna: gold tendril + glowing tip --------------------------------
    ant_pts = [to_blender(p) for p in catmull_rom_sample(ANTENNA_PTS, 24)]
    ant_s = [i / (len(ant_pts) - 1) for i in range(len(ant_pts))]
    ant_mesh, ant_vert_s = build_tube_explicit("AuriAntenna", ant_pts,
                                               lambda t: 0.032 - 0.010 * t, 6,
                                               ant_s)
    ant_obj = bpy.data.objects.new("AuriAntenna", ant_mesh)
    ant_obj.location = (0, 0, HEAD_Y)
    ant_obj.data.materials.append(gold)
    link(ant_obj)
    ant_weights = []
    for s in ant_vert_s:
        wa = _ss(0.15, 0.6, s)
        ant_weights.append({"Antenna": wa, "Head": 1.0 - wa})
    add_skin(ant_obj, arm, ant_weights)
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
    skinned(tip_obj, gold_bright, [{"Antenna": 1.0}] * len(tip_obj.data.vertices))

    # --- arms ----------------------------------------------------------------
    def arm_segment(side, p1, p2, radius, bone, mat):
        mesh = capsule_between(f"AuriArm_{side}_{bone}", p1, p2, radius)
        obj = bpy.data.objects.new(f"AuriArm_{side}_{bone}", mesh)
        skinned(obj, mat, [{bone: 1.0}] * len(mesh.vertices))
        return obj

    def joint_ball(name, centre, radius, bone, mat):
        mesh = ellipsoid(name, radius, radius, radius, segments=12, rings=10)
        obj = bpy.data.objects.new(name, mesh)
        obj.location = to_blender(centre)
        skinned(obj, mat, [{bone: 1.0}] * len(mesh.vertices))
        return obj

    for side in ("L", "R"):
        sh, el, wr = SHOULDER[side], ELBOW[side], WRIST[side]
        sb = f"Shoulder{side}"
        eb = f"Elbow{side}"
        wb = f"Wrist{side}"
        arm_segment(side, sh, el, 0.105, sb, ceramic)
        joint_ball(f"AuriShoulderBall_{side}", sh, 0.135, sb, ceramic)
        arm_segment(side, el, wr, 0.09, eb, ceramic)
        joint_ball(f"AuriElbowBall_{side}", el, 0.105, eb, ceramic)
        # gold shoulder + wrist rings
        for rname, radius, tube, centre, bone in (
                (f"AuriShoulderRing_{side}", 0.125, 0.028, sh, sb),
                (f"AuriWristCuff_{side}", 0.10, 0.028, wr, wb)):
            mesh = torus(rname, radius, tube, major_seg=16, minor_seg=6, plane="XZ")
            obj = bpy.data.objects.new(rname, mesh)
            obj.location = to_blender(centre)
            skinned(obj, gold, [{bone: 1.0}] * len(mesh.vertices))
        # hand: flattened palm + 3 finger capsules
        palm_mesh = ellipsoid(f"AuriPalm_{side}", 0.12, 0.15, 0.055,
                              segments=12, rings=10)
        palm = bpy.data.objects.new(f"AuriPalm_{side}", palm_mesh)
        palm.location = to_blender(PALM[side])
        skinned(palm, ceramic, [{wb: 1.0}] * len(palm_mesh.vertices))
        for fname, fpos, frad, fb in (
                ("FingerThumb", FINGER_THUMB[side], 0.028, f"FingerThumb{side}"),
                ("FingerIndex", FINGER_INDEX[side], 0.030, f"FingerIndex{side}"),
                ("FingerRest", FINGER_REST[side], 0.042, f"FingerRest{side}")):
            tip = (fpos[0], fpos[1] - 0.13, fpos[2])
            mesh = capsule_between(f"Auri{fname}_{side}", fpos, tip, frad, radial=8)
            obj = bpy.data.objects.new(f"Auri{fname}_{side}", mesh)
            skinned(obj, ceramic, [{fb: 1.0}] * len(mesh.vertices))

    # --- emerald ground ring + blob shadow (static, unskinned) --------------
    ring_mesh = torus("AuriGroundRing", 1.05, 0.028, major_seg=32,
                      minor_seg=6, plane="XZ")
    ring_obj = bpy.data.objects.new("AuriGroundRing", ring_mesh)
    ring_obj.location = to_blender((0.0, -1.64, 0.0))
    ring_obj.data.materials.append(emerald)
    link(ring_obj)
    shadow_mesh = bpy.data.meshes.new("AuriShadow")
    sv = [to_blender((-1.4, -1.67, -1.4)), to_blender((1.4, -1.67, -1.4)),
          to_blender((1.4, -1.67, 1.4)), to_blender((-1.4, -1.67, 1.4))]
    # Faces face UP (+y design): (0,2,1),(0,3,2). The (0,1,2) order faces
    # down and three.js FrontSide would cull the shadow from above.
    shadow_mesh.from_pydata(sv, [], [(0, 2, 1), (0, 3, 2)])
    shadow_mesh.uv_layers.new(name="UVMap")
    for loop in shadow_mesh.loops:
        vi = loop.vertex_index
        shadow_mesh.uv_layers["UVMap"].data[loop.index].uv = (
            (0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))[vi]
    shadow_mesh.update()
    shadow_obj = bpy.data.objects.new("AuriShadow", shadow_mesh)
    shadow_obj.data.materials.append(shadow_mat)
    link(shadow_obj)

    # --- holo panel (researching): teal panel + emerald bars, one object ----
    panel_mesh = bpy.data.meshes.new("AuriHoloPanel")
    # plane in panel-local Blender coords (XY, facing +Z), bars on +Z face
    pv = [Vector((-0.275, -0.19, 0)), Vector((0.275, -0.19, 0)),
          Vector((0.275, 0.19, 0)), Vector((-0.275, 0.19, 0))]
    faces = [(0, 1, 2), (0, 2, 3)]
    mats = [0, 0]
    # bars: boxes 0.07 wide, 0.02 deep, heights 0.10/0.16/0.22 on baseline -0.15
    for k, h in enumerate((0.10, 0.16, 0.22)):
        cx = -0.15 + 0.15 * k
        cy = -0.15 + h / 2
        base = len(pv)
        for dx in (-0.035, 0.035):
            for dy in (-h / 2, h / 2):
                for dz in (0.01, 0.03):
                    pv.append(Vector((cx + dx, cy + dy, dz)))
        faces += [(base, base + 1, base + 3), (base, base + 3, base + 2),
                  (base + 4, base + 6, base + 7), (base + 4, base + 7, base + 5),
                  (base, base + 4, base + 5), (base, base + 5, base + 1),
                  (base + 2, base + 3, base + 7), (base + 2, base + 7, base + 6),
                  (base, base + 2, base + 6), (base, base + 6, base + 4),
                  (base + 1, base + 5, base + 7), (base + 1, base + 7, base + 3)]
        mats += [1] * 12
    panel_mesh.from_pydata(pv, [], faces)
    panel_mesh.update()
    for i, poly in enumerate(panel_mesh.polygons):
        poly.material_index = mats[i]
        poly.use_smooth = False
    panel_obj = bpy.data.objects.new("AuriHoloPanel", panel_mesh)
    panel_obj.data.materials.append(holo_mat)
    panel_obj.data.materials.append(emerald)
    panel_obj.location = to_blender((0.95, 0.35, 0.70))
    panel_obj.rotation_mode = "QUATERNION"
    panel_obj.rotation_quaternion = design_euler_to_blender_quat(-0.10, -0.50, 0.0)
    panel_obj.scale = (0.001, 0.001, 0.001)  # hidden until researching
    link(panel_obj)

    # --- clips ---------------------------------------------------------------
    morph_objs = {"AuriEye_L": eye_objs["L"], "AuriEye_R": eye_objs["R"],
                  "AuriMouth": mouth_obj}

    def frame(t):
        return 1 + int(round(t * FPS))

    def set_bone_pose(bone_name, loc_design, rot_design, fr):
        pb = arm.pose.bones[bone_name]
        pb.rotation_mode = "QUATERNION"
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
        panel_scale = clip.get("panel_scale", 0.001)
        if "keys" in clip:
            raw = [(t, poses, morphs) for t, poses, morphs in clip["keys"]]
            moving = set()
            for _t, poses, _m in raw[1:-1]:
                moving.update(poses.keys())
            samples = []
            for idx, (t, poses, morphs) in enumerate(raw):
                if idx == 0 or idx == len(raw) - 1:
                    poses = {b: REST_POSE[b] for b in moving}
                samples.append((t, poses, morphs))
        else:
            n = int(round(dur / clip["dt"]))
            samples = []
            for k in range(n + 1):
                t = k * clip["dt"]
                morphs = dict(clip.get("morphs", {}))
                if "morph_fn" in clip:
                    morphs.update(clip["morph_fn"](t))
                samples.append((t, clip["bone_fn"](t), morphs))
        morph_keys = []
        for _t, _p, mv in samples:
            for mk in mv:
                if mk not in morph_keys:
                    morph_keys.append(mk)
        # ONE slotted action per clip, shared by the armature (OBJECT slot),
        # the eye/mouth shape keys (KEY slots) and the holo panel (OBJECT
        # slot, scale). Prototype-verified: the exporter merges all of
        # these into ONE glTF animation.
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
        for mk in morph_keys:
            mesh_name, mname = mk.split(".", 1)
            sk = morph_objs[mesh_name].data.shape_keys
            if sk.animation_data is None:
                sk.animation_data_create()
            sk.animation_data.action = action
            for t, _poses, mvals in samples:
                kb = sk.key_blocks[mname]
                kb.value = mvals.get(mk, 0.0)
                kb.keyframe_insert("value", frame=frame(t))
            mtrack = sk.animation_data.nla_tracks.new()
            mtrack.name = name
            mstrip = mtrack.strips.new(name, 1, action)
            mstrip.frame_start = 1
            mstrip.frame_end = frame(dur)
            sk.animation_data.action = None
        if panel_obj.animation_data is None:
            panel_obj.animation_data_create()
        panel_obj.animation_data.action = action
        for t, _poses, _morphs in samples:
            panel_obj.scale = (panel_scale, panel_scale, panel_scale)
            panel_obj.keyframe_insert("scale", frame=frame(t))
        ptrack = panel_obj.animation_data.nla_tracks.new()
        ptrack.name = name
        pstrip = ptrack.strips.new(name, 1, action)
        pstrip.frame_start = 1
        pstrip.frame_end = frame(dur)
        panel_obj.animation_data.action = None
        # Loop clips: LINEAR interpolation on every F-curve. The motion is
        # slow sines / wide viseme bumps sampled at 0.1–0.25 s, so the chord
        # error vs CUBICSPLINE is sub-pixel — but CUBICSPLINE triples the
        # animation payload (3 tangents per key), which is the single
        # largest cost in the GLB. One-shots keep CUBICSPLINE (few keys,
        # and the easing matters for the wave/greeting feel).
        if clip["loop"]:
            n_linear = 0
            # Action.fcurves covers the armature slot only; the morph
            # (KEY) and panel (OBJECT) slots live in per-slot
            # channelbags, reachable as strip.channelbag(slot).
            fcurves = list(action.fcurves)
            for layer in action.layers:
                for strip in layer.strips:
                    for slot in action.slots:
                        try:
                            cb = strip.channelbag(slot)
                        except Exception:
                            continue
                        fcurves.extend(list(cb.fcurves))
            seen = set()
            for fc in fcurves:
                if id(fc) in seen:
                    continue
                seen.add(id(fc))
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
                    n_linear += 1
            print(f"  clip {name}: LINEAR on {len(seen)} fcurves, "
                  f"{n_linear} keys")
        print(f"clip {name}: {dur}s, frames 1..{frame(dur)}, "
              f"{'loop' if clip['loop'] else 'one-shot'}, "
              f"panel_scale={panel_scale}")

    for clip in CLIPS:
        build_clip(clip)

    # reset to rest pose, frame 1, NLA off (see Phase 2 RIG-NOTES)
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    arm.animation_data.use_nla = False
    for obj in (eye_objs["L"], eye_objs["R"], mouth_obj, panel_obj):
        if obj.animation_data is not None:
            obj.animation_data.use_nla = False
    panel_obj.scale = (0.001, 0.001, 0.001)
    bpy.context.view_layer.update()
    scene.frame_set(1)

    # --- global framing transform (fill target) ---------------------------
    # Measured 81% fill at the fix8 camera (fov 34, z 9.7) before this:
    # the figure spans design y -1.67..2.71 (centre 0.52), sitting high in
    # a frame centred on y 0.05. Scale 1.06 about the figure centre
    # (design y 0.5) and shift down so the centre lands on y 0.05:
    #   y' = 1.06 * (y - 0.5) + 0.05 = 1.06*y - 0.48
    # In Blender coords that is a uniform 1.06 scale + (0, 0, -0.48).
    # The armature carries it as an object transform (inherited by every
    # skinned mesh and bone-parented particle); the ring/shadow carry it
    # as object scale+location; the panel's mesh is pre-scaled about its
    # own centre (its object scale is animated, so it cannot carry the
    # 1.06) and its location is moved to the transformed centre.
    # Result: ~86% fill, ~50 px headroom top and bottom, float headroom
    # for the app's +/-0.2 u float.
    arm.scale = (1.06, 1.06, 1.06)
    arm.location = (0.0, 0.0, -0.48)
    ring_obj.scale = (1.06, 1.06, 1.06)
    ring_obj.location = (0.0, 0.0, 1.06 * -1.64 - 0.48)
    shadow_obj.scale = (1.06, 1.06, 1.06)
    shadow_obj.location = (0.0, 0.0, -0.48)
    panel_mesh.transform(Matrix.Scale(1.06, 4))
    panel_obj.location = to_blender((1.06 * 0.95, 1.06 * 0.35 - 0.48,
                                     1.06 * 0.70))
    bpy.context.view_layer.update()

    # --- save + export -------------------------------------------------------
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"saved blend: {BLEND_PATH}")
    export_kw = dict(
        export_format="GLB", export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True,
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
        export_draco_position_quantization=12,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    print(f"exported Draco GLB: {GLB_PATH} ({os.path.getsize(GLB_PATH)} bytes)")
    import gzip
    raw = open(GLB_PATH, "rb").read()
    print(f"gzip -9: {len(gzip.compress(raw, compresslevel=9))} bytes")
    repair_weights_channels(GLB_PATH)
    print(f"final Draco GLB: {os.path.getsize(GLB_PATH)} bytes")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            print(f"mesh {obj.name}: {len(obj.data.vertices)} verts, "
                  f"{len(obj.data.polygons)} tris")


main()
