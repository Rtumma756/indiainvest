# preview_auri_body.py — render the Blender body (plus a stand-in head
# sphere, same size/position as the procedural head) from front/side, to
# judge the silhouette before integrating the GLB into the app.
# Run: blender --background docs/auri-lookdev/blender/auri-body.blend \
#        --python docs/auri-lookdev/blender/preview_auri_body.py
import math
import os

import bpy
from mathutils import Vector

OUT = os.path.expanduser("~/workspace/indiainvest/docs/auri-lookdev/blender")
BLEND = os.path.join(OUT, "auri-body.blend")

# In three.js the body group sits at y=-0.75 and the head centre at y=1.55.
for obj in bpy.context.scene.objects:
    if obj.type == "MESH":
        obj.location.z -= 0.75  # Blender z = design y

# stand-in head: same ellipsoid as AuriModel (rx .98, ry .78, rz .78)
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=1.0,
                                     location=(0, 0, 1.55))
head = bpy.context.active_object
head.name = "PreviewHead"
head.scale = (0.98, 0.78, 0.78)  # Blender (x, -z, y) -> scale x, y->depth, z->up
mat = bpy.data.materials.new("PreviewHeadMat")
mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.961, 0.957, 0.941, 1.0)
mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.15
head.data.materials.append(mat)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.render.resolution_x = 480
scene.render.resolution_y = 480
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new("W")
scene.world.color = (0.07, 0.10, 0.17)

# simple sun for a bit of modelling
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

cam_data = bpy.data.cameras.new("Cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 6.4
cam = bpy.data.objects.new("Cam", cam_data)
bpy.context.collection.objects.link(cam)
scene.camera = cam


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


# design-space camera positions -> Blender (x, -z, y)
for name, design_pos in [("front", (0, 0.2, 10)), ("side", (10, 0.2, 0))]:
    cam.location = (design_pos[0], -design_pos[2], design_pos[1])
    look_at(cam, (0, 0, 0.05))
    scene.render.filepath = os.path.join(OUT, f"preview-{name}.png")
    bpy.ops.render.render(write_still=True)
    print("rendered", scene.render.filepath)
