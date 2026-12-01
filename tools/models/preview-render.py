# blender -b -P render.py -- model.glb outdir view1,view2
import bpy, sys, math, os
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
glb, out, views = a[0], a[1], a[2].split(',')
FLIP = -1 if (len(a) > 3 and a[3] == 'nosez') else 1
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes['Background']
sky = nt.nodes.new('ShaderNodeTexSky')
try:
    sky.sky_type = 'HOSEK_WILKIE'
except Exception:
    pass
nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1.0
bpy.ops.mesh.primitive_plane_add(size=60)
g = bpy.context.object
m = bpy.data.materials.new('ground'); m.use_nodes = True
m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.25, 0.25, 0.26, 1)
m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.7
g.data.materials.append(m)
bpy.ops.object.light_add(type='SUN', rotation=(math.radians(50), 0, math.radians(35)))
bpy.context.object.data.energy = 3.0
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 55
# glTF -Z (the nose) becomes Blender +Y
POS = {'front34': (3.6, 5.2, 1.7), 'side': (7.0, 0.0, 1.0), 'rear34': (-3.6, -5.2, 1.8), 'front': (0.0, 7.0, 1.0), 'top': (0.01, 0.0, 9.0), 'wheel': (2.6, 2.2, 0.6), 'rear': (0.0, -7.0, 1.1)}
TGT = {'wheel': (0.9, 1.2, 0.33)}
sc.render.engine = 'CYCLES'
sc.cycles.samples = 40
try:
    sc.cycles.use_denoising = True
except Exception:
    pass
sc.render.resolution_x = 1000; sc.render.resolution_y = 560
for v in views:
    cam.location = (POS[v][0] * FLIP, POS[v][1] * FLIP, POS[v][2])
    t = Vector(TGT.get(v, (0, 0, 0.5))); t.x *= FLIP; t.y *= FLIP
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out, v + '.png')
    bpy.ops.render.render(write_still=True)
