# preview_auri_v3.py — render stills from the v3 .blend for the lookdev
# record: front + side idle, one still per clip at mid-clip, a mouth-open
# head close-up and a happy-eyes close-up.
# Run: blender --background --python docs/auri-lookdev/blender-v3/preview_auri_v3.py
import math
import os

import bpy
from mathutils import Matrix, Vector

ROOT = os.path.expanduser("~/workspace/indiainvest")
BLEND = os.path.join(ROOT, "docs/auri-lookdev/blender-v3/auri-v3.blend")
OUT = os.path.join(ROOT, "docs/auri-lookdev/blender-v3/previews")
os.makedirs(OUT, exist_ok=True)

# Navy stage #111B2C, matching the app's dark theme.
# Blender node colours are LINEAR; #111B2C sRGB -> linear
# (0.0052, 0.0095, 0.0240). (Passing the sRGB numbers straight through
# rendered a lighter blue-grey.)
NAVY = (0.0052, 0.0095, 0.0240)

# Render from the .blend, NOT the re-imported GLB: Blender 4.5.3's glTF
# importer reconstructs this armature wrong (pose bones land ~2 units too
# high), even though the GLB's node TRS + inverseBindMatrices are verified
# correct. The .blend is the authoritative rig; the GLB's correctness is
# established by validate_auri_v3.py (JSON-level) plus a three.js
# GLTFLoader render (the real consumer).
bpy.ops.wm.open_mainfile(filepath=BLEND)

arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
morph_meshes = [o for o in bpy.context.scene.objects
                if o.type == "MESH" and o.data.shape_keys]
panel = next(o for o in bpy.context.scene.objects
             if o.name == "AuriHoloPanel")
print("morph meshes:", [o.name for o in morph_meshes])

scene = bpy.context.scene
scene.render.fps = 30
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


def _set_action(anim_data, act):
    """Assign action + the slot that belongs to this ID. Blender cannot
    guess the KEY slot when three meshes share one action — the slot id is
    'KE' + the shape-key block name (named after the mesh in the build)."""
    if anim_data is None:
        return
    anim_data.use_nla = False
    anim_data.action = act


def reset_pose():
    """Reset every pose bone to rest and every morph to 0 BEFORE a new
    action is assigned. Fix round (Phase 1 QA F3): set_clip() used to
    switch actions without this, so bones the new action does not key
    kept the previous clip's pose — the listening still showed the
    greeting's raised arm. Keyed bones are re-driven by frame_set
    afterwards; unkeyed bones now correctly stay at rest."""
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    for obj in morph_meshes:
        for kb in obj.data.shape_keys.key_blocks:
            kb.value = 0.0
    panel.scale = (0.001, 0.001, 0.001)


def set_clip(name, frame):
    """Assign the clip's action to armature + all morph meshes + panel,
    go to frame. NLA must be off: with the strips unmuted, Blender layers
    the NLA stack under the active action and the Head bone lands too high."""
    act = bpy.data.actions.get(name)
    assert act is not None, f"action {name} missing"
    reset_pose()
    _set_action(arm.animation_data, act)
    for obj in morph_meshes:
        sk = obj.data.shape_keys
        if sk.animation_data is None:
            sk.animation_data_create()
        _set_action(sk.animation_data, act)
        slot = next((s for s in act.slots
                     if s.identifier == "KE" + sk.name), None)
        if slot is not None:
            sk.animation_data.action_slot = slot
    if panel.animation_data is None:
        panel.animation_data_create()
    _set_action(panel.animation_data, act)
    scene.frame_set(frame)
    bpy.context.view_layer.update()


def clear_clip():
    reset_pose()
    if arm.animation_data is not None:
        arm.animation_data.use_nla = False
        arm.animation_data.action = None
    for obj in morph_meshes:
        sk = obj.data.shape_keys
        if sk.animation_data is not None:
            sk.animation_data.use_nla = False
            sk.animation_data.action = None
    if panel.animation_data is not None:
        panel.animation_data.use_nla = False
        panel.animation_data.action = None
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

# Mid-clip frames (30 fps; frame = 1 + dur/2 * 30).
CLIPS = [("idle", 91), ("greeting", 39), ("listening", 46), ("thinking", 46),
         ("researching", 46), ("speaking", 31), ("positive", 24),
         ("negative", 31), ("explaining", 46), ("error", 39),
         ("goodbye", 39)]

# Front + side in idle, then one still per clip (front).
set_clip("idle", 91)
render("preview-front.png", FRONT, CENTRE)
render("preview-side.png", SIDE, CENTRE)
for name, fr in CLIPS:
    if name == "idle":
        continue
    set_clip(name, fr)
    render(f"preview-clip-{name}.png", FRONT, CENTRE)

# Mouth-open check: no clip, mouth_open morph driven directly, head close-up.
clear_clip()
mouth = next(o for o in morph_meshes if o.name == "AuriMouth")
mouth.data.shape_keys.key_blocks["mouth_open"].value = 1.0
bpy.context.view_layer.update()
render("preview-mouth-open.png", (0, -4, 1.62), (0, 0, 1.62), ortho=2.4)

# Happy-eyes check: happy eyes + smile, head close-up.
clear_clip()
for obj in morph_meshes:
    kb = obj.data.shape_keys.key_blocks
    if "happy" in kb:
        kb["happy"].value = 1.0
    if "smile" in kb:
        kb["smile"].value = 1.0
bpy.context.view_layer.update()
render("preview-happy-eyes.png", (0, -4, 1.62), (0, 0, 1.62), ortho=2.4)

print("previews done:", sorted(os.listdir(OUT)))
