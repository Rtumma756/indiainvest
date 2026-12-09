# preview_auri_character.py — render stills from the re-imported rigged GLB
# (public/auri/auri.glb) for the lookdev record: front + side idle, one
# still per clip at mid-clip, and a mouth_open head close-up.
# Run: blender --background --python docs/auri-lookdev/blender/preview_auri_character.py
import math
import os

import bpy
from mathutils import Vector

ROOT = os.path.expanduser("~/workspace/indiainvest")
GLB = os.path.join(ROOT, "public/auri/auri.glb")
OUT = os.path.join(ROOT, "docs/auri-lookdev/blender/previews")
os.makedirs(OUT, exist_ok=True)

# Navy stage #111B2C, matching the app's dark theme.
# Blender node colours are LINEAR; #111B2C sRGB -> linear
# (0.0052, 0.0095, 0.0240). (Passing the sRGB numbers straight through
# rendered a lighter blue-grey.)
NAVY = (0.0052, 0.0095, 0.0240)

# Render from the .blend, NOT the re-imported GLB: Blender 4.5.3's glTF
# importer reconstructs this armature wrong (Head/SpineMid pose bones land
# ~2 units too high — the importer's bone head/tail derivation from the
# joint matrices), even though the GLB's node TRS + inverseBindMatrices
# are verified correct. The .blend is the authoritative rig; the GLB's
# correctness is established by validate_auri_character.py (JSON-level)
# plus a three.js GLTFLoader render (the real consumer).
bpy.ops.wm.open_mainfile(filepath=os.path.join(
    ROOT, "docs/auri-lookdev/blender/auri-character.blend"))

arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
head = next(o for o in bpy.context.scene.objects
            if o.type == "MESH" and o.data.shape_keys)
sk = head.data.shape_keys

scene = bpy.context.scene
# EEVEE needs EGL, which this headless VM lacks (libEGL.so.1 missing), so
# render with Cycles CPU like the Phase 0 lookdev previews.
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.render.resolution_x = 480
scene.render.resolution_y = 480
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new("Stage")
scene.world.color = NAVY
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (*NAVY, 1.0)
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 1.0

# Key sun + fill (as Phase 0) + leaf-green rim light #A9D6B5 (design lock).
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = 2.0
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
bpy.context.collection.objects.link(sun)
fill = bpy.data.objects.new("Fill", bpy.data.lights.new("Fill", "AREA"))
fill.data.energy = 300.0
fill.data.shape = "DISK"
fill.data.size = 5.0
fill.location = (-4, -5, 2)
fill.rotation_euler = (math.radians(60), 0, math.radians(-30))
bpy.context.collection.objects.link(fill)
rim = bpy.data.objects.new("Rim", bpy.data.lights.new("Rim", "AREA"))
rim.data.energy = 250.0
rim.data.shape = "DISK"
rim.data.size = 4.0
rim.data.color = (0.663, 0.839, 0.710)  # #A9D6B5 leaf-green rim
rim.location = (0, 5, 2)
rim.rotation_euler = (math.radians(70), 0, math.radians(180))
bpy.context.collection.objects.link(rim)

cam_data = bpy.data.cameras.new("Cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 6.4
cam = bpy.data.objects.new("Cam", cam_data)
bpy.context.collection.objects.link(cam)
scene.camera = cam


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def set_clip(name, frame):
    """Assign the clip's action to armature + head shape keys, go to frame.
    NLA must be off: with all 8 strips unmuted, Blender layers the NLA
    stack under the active action and the Head bone lands ~1.65 too high."""
    act = bpy.data.actions.get(name)
    assert act is not None, f"action {name} missing after import"
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.use_nla = False
    arm.animation_data.action = act
    if sk.animation_data is None:
        sk.animation_data_create()
    sk.animation_data.use_nla = False
    sk.animation_data.action = act
    scene.frame_set(frame)
    bpy.context.view_layer.update()


def clear_clip():
    if arm.animation_data is not None:
        arm.animation_data.use_nla = False
        arm.animation_data.action = None
    if sk.animation_data is not None:
        sk.animation_data.use_nla = False
        sk.animation_data.action = None
    for kb in sk.key_blocks:
        kb.value = 0.0
    scene.frame_set(1)
    bpy.context.view_layer.update()


def render(name, cam_pos, target, ortho=6.4):
    cam.location = cam_pos
    cam_data.ortho_scale = ortho
    look_at(cam, target)
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print("rendered", scene.render.filepath)


# Design-space front is +Z -> Blender -Y; side is +X -> Blender +X.
FRONT = (0, -10, 0.05)
SIDE = (10, 0, 0.05)
CENTRE = (0, 0, 0.05)

# Mid-clip frames (30 fps; GLB key times are +1 frame shifted, irrelevant
# for a still at the clip midpoint).
CLIPS = [("idle", 60), ("listening", 45), ("thinking", 45), ("speaking", 30),
         ("explaining", 45), ("success", 18), ("warning", 22), ("sleeping", 90)]

# Front + side in idle, then one still per clip (front).
set_clip("idle", 60)
render("preview-front.png", FRONT, CENTRE)
render("preview-side.png", SIDE, CENTRE)
for name, fr in CLIPS:
    if name == "idle":
        continue
    set_clip(name, fr)
    render(f"preview-clip-{name}.png", FRONT, CENTRE)

# Mouth-open check: no clip, mouth_open morph driven directly, head close-up.
clear_clip()
sk.key_blocks["mouth_open"].value = 1.0
bpy.context.view_layer.update()
render("preview-mouth-open.png", (0, -4, 1.55), (0, 0, 1.55), ortho=2.4)

print("previews done:", sorted(os.listdir(OUT)))
