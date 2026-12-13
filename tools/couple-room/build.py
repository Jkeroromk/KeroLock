"""
The couple room (情侣小屋), built and lit in Blender, headless (pip install bpy;
Blender 5.x, Python 3.13).

  python build.py -- out.png              preview render (day)
  NIGHT=1 python build.py -- out.png      preview render (night: lamp, string lights, sconce, candle)
  MODE=bake python build.py               bake the lighting into assets/couple/3d/baked/ (see bake.py)

Env: SAMPLES (preview), FOV, BAKE_SAMPLES, LM / AL (lightmap / albedo atlas size).
The room uses the plush furniture in assets/couple/3d (Tripo) at the spots
world.ts gives them; positions here are in three.js space, P() turns them into
Blender's. Scratch files (.blend, previews) go to .tmp/couple-room/ (ignored).
"""
import bpy, math, sys, os
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
A = os.path.join(REPO, 'assets')
OUT = sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else os.path.join(REPO, '.tmp', 'couple-room', 'preview.png')
SAMPLES = int(os.environ.get('SAMPLES', '48'))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def P(x, y, z): return (x, -z, y)  # three -> blender

def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return tuple(x/12.92 if x <= 0.04045 else ((x+0.055)/1.055)**2.4 for x in c)

def img(path):
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = 'Non-Color'  # textures are stored linear
    return im

TINT = {'sofa': '#A9CBEF', 'rug': '#FFE07A', 'bed': '#FFB3C1'}
def tex_mat(name, path, rough=0.9, sheen=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(path)
    if name in TINT:
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
        mx.inputs[7].default_value = (*srgb(TINT[name]), 1); m['tint_node'] = mx.name
        nt.links.new(t.outputs['Color'], mx.inputs[6]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
    else:
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    if sheen: b.inputs['Sheen Weight'].default_value = sheen
    return m

def col_mat(name, rgb, rough=0.8):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough
    return m

# ---------- import plush pack ----------
bpy.ops.import_scene.gltf(filepath=f'{A}/couple/3d/couple.glb')
pieces = {o.name: o for o in bpy.context.selected_objects if o.type == 'MESH'}
for o in pieces.values(): o.hide_render = True; o.hide_viewport = True

def texOf(n):
    import re
    n = re.sub(r'^room_.*', 'room', n); return re.sub(r'_(base|shade|pot|leaves)$', '', n)

mats = {}
def plush(name, x, z, s, ry=0.0, y=0.0):
    src = pieces[name]
    o = src.copy(); o.data = src.data; bpy.context.collection.objects.link(o)
    o.hide_render = o.hide_viewport = False
    k = texOf(name)
    if k not in mats: mats[k] = tex_mat(k, f'{A}/couple/3d/couple_{k}.jpg', 0.92, sheen=0.5)
    o.data.materials.clear(); o.data.materials.append(mats[k])
    o.location = P(x, y, z); o.rotation_mode = 'XYZ'; o.rotation_euler = (0, 0, ry)
    o.scale = s if isinstance(s, tuple) else (s, s, s)
    if isinstance(s, tuple): o.scale = (s[0], s[2], s[1])
    return o

# ---------- room shell (new: open diorama, two walls) ----------
def box(name, x0, x1, y0, y1, z0, z1, mat, bevel=0.02):
    bpy.ops.mesh.primitive_cube_add()
    o = bpy.context.object; o.name = name
    cx, cy, cz = (x0+x1)/2, (y0+y1)/2, (z0+z1)/2
    o.location = P(cx, cy, cz); o.scale = ((x1-x0)/2, (z1-z0)/2, (y1-y0)/2)
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        bv = o.modifiers.new('bv', 'BEVEL'); bv.width = bevel; bv.segments = 3
    o.data.materials.append(mat); return o

# floor: oak planks (procedural)
floor = bpy.data.materials.new('floor'); floor.use_nodes = True
nt = floor.node_tree; bsdf = nt.nodes['Principled BSDF']
tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
mp.inputs['Scale'].default_value = (1.0, 0.22, 1)
br = nt.nodes.new('ShaderNodeTexBrick'); br.offset = 0.5
br.inputs['Scale'].default_value = 1.2; br.inputs['Mortar Size'].default_value = 0.004
br.inputs['Color1'].default_value = (*srgb('#D9A86C'), 1); br.inputs['Color2'].default_value = (*srgb('#C99556'), 1)
br.inputs['Mortar'].default_value = (*srgb('#8A5E33'), 1)
noise = nt.nodes.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 40; noise.inputs['Detail'].default_value = 6
mpn = nt.nodes.new('ShaderNodeMapping'); mpn.inputs['Scale'].default_value = (0.15, 3, 1)
mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = 0.25
nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], br.inputs['Vector'])
nt.links.new(tc.outputs['Object'], mpn.inputs['Vector']); nt.links.new(mpn.outputs['Vector'], noise.inputs['Vector'])
nt.links.new(br.outputs['Color'], mix.inputs[6]); nt.links.new(noise.outputs['Color'], mix.inputs[7])
nt.links.new(mix.outputs[2], bsdf.inputs['Base Color']); bsdf.inputs['Roughness'].default_value = 0.45

wall = col_mat('wall', srgb('#F6E7CC'), 0.9)
trim = col_mat('trim', srgb('#FBF7F0'), 0.6)
slab = col_mat('slab', srgb('#E8DCCB'), 0.85)
wood = col_mat('wood', srgb('#C68A4E'), 0.5)

R, H, T = 4.0, 3.6, 0.22
box('slab', -R-T, R, -0.48, -0.03, -R-T, R, slab, 0.06)
box('floor', -R, R, -0.03, 0.0, -R, R, floor, 0.0)
back = box('wall_back', -R-T, R, 0.0, H, -R-T, -R, wall, 0.03)
box('wall_left', -R-T, -R, 0.0, H, -R, R, wall, 0.03)
box('skirt_back', -R, R, 0.0, 0.16, -R, -R+0.03, trim, 0.008)
box('skirt_left', -R, -R+0.03, 0.0, 0.16, -R, R, trim, 0.008)
# round window through the back wall
bpy.ops.mesh.primitive_cylinder_add(radius=0.85, depth=1.0, vertices=64, location=P(0.6, 1.95, -R-0.1), rotation=(math.pi/2, 0, 0))
hole = bpy.context.object; hole.hide_render = hole.hide_viewport = True
bo = back.modifiers.new('win', 'BOOLEAN'); bo.object = hole; bo.operation = 'DIFFERENCE'
back.modifiers.move(1, 0)
bpy.ops.mesh.primitive_torus_add(major_radius=0.88, minor_radius=0.07, major_segments=64, minor_segments=16, location=P(0.6, 1.95, -R+0.02), rotation=(math.pi/2, 0, 0))
bpy.context.object.name = 'window_ring'; bpy.context.object.data.materials.append(wood)
bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=1.7, vertices=16, location=P(0.6, 1.95, -R-0.1), rotation=(0, math.pi/2, 0))
bpy.context.object.name = 'window_bar'; bpy.context.object.data.materials.append(wood)
# a shelf on the back wall
box('shelf_back', 1.9, 3.5, 1.7, 1.76, -R, -R+0.32, wood, 0.01)

# ---------- furniture (same spots as world.ts usePlush) ----------
bpy.ops.mesh.primitive_cylinder_add(radius=2.05, depth=0.025, vertices=96, location=P(0.3, 0.0125, 0.4))
rug = bpy.context.object; bv = rug.modifiers.new('bv', 'BEVEL'); bv.width = 0.02; bv.segments = 3
rm = col_mat('rug', srgb('#FFE07A'), 1.0); rm.node_tree.nodes['Principled BSDF'].inputs['Sheen Weight'].default_value = 1.0
rug.data.materials.append(rm)
bpy.ops.mesh.primitive_torus_add(major_radius=2.0, minor_radius=0.035, major_segments=96, minor_segments=12, location=P(0.3, 0.02, 0.4))
bpy.context.object.data.materials.append(col_mat('rug_edge', srgb('#FFD43B'), 1.0))
plush('sofa', -2.95, 0.6, 2.4, math.pi/2)
plush('table', 2.2, -1.9, 1.25)
plush('bed', -1.6, -2.6, 2.4)
plush('plant_pot', 3.15, -3.15, 1.6); plush('plant_leaves', 3.15, -3.15, 1.6)
plush('lamp_base', -3.3, -3.2, 2.3); shade = plush('lamp_shade', -3.3, -3.2, 2.3)
plush('pouf', 2.95, -0.55, 1.0)
for (c, x, z) in (('#FF8FA3', -0.16, 0.08), ('#4DB6FF', 0.15, -0.1)):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.1, depth=0.18, vertices=24, location=P(2.2+x, 0.92, -1.9+z))
    bpy.context.object.data.materials.append(col_mat('mug', srgb(c), 0.4))
# photo frames + anniversary board on the left wall (plush frames)
def wall_piece(name, z, y, w, h):
    src = pieces[name]; o = plush(name, 0, 0, 1)
    bb = [v[:] for v in src.bound_box]
    sx = w / (max(v[0] for v in bb) - min(v[0] for v in bb)); sy = h / (max(v[2] for v in bb) - min(v[2] for v in bb))
    o.scale = (sx, min(sx, sy), sy); o.rotation_euler = (0, 0, math.pi/2)
    import mathutils
    cx = sum(v[0] for v in bb)/8; cz = sum(v[2] for v in bb)/8; ymin = min(v[1] for v in bb)
    o.location = P(-R+0.02, y, z)
    o.location.z -= cz*sy; o.location.y -= -cx*sx  # centre the frame on (z, y)
    return o
def picture(z, y, w, h, color):
    bpy.ops.mesh.primitive_plane_add(size=1, location=P(-R+0.12, y, z), rotation=(math.pi/2, 0, math.pi/2))
    p = bpy.context.object; p.scale = (w, h, 1)
    p.data.materials.append(col_mat('pic', srgb(color), 0.7))
def frame(z, y, w, h, color, border=0.09):
    box('frame', -R, -R+0.07, y-h/2, y+h/2, z-w/2, z+w/2, wood, 0.015)
    bpy.ops.mesh.primitive_plane_add(size=1, location=P(-R+0.075, y, z), rotation=(math.pi/2, 0, math.pi/2))
    p = bpy.context.object; p.scale = (w-2*border, h-2*border, 1)
    p.data.materials.append(col_mat('pic', srgb(color), 0.7))
frame(-1.5, 1.95, 1.5, 1.9, '#FFF4E6')
frame(0.75, 2.35, 0.85, 0.85, '#BFE6FF')
frame(2.1, 1.85, 0.7, 0.7, '#FFE0E6')

# ---------- people + 豆豆 (bind pose, just for scale in the preview) ----------
def person(file, texname, x, z, ry, height=1.55):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=file)
    new = [o for o in bpy.data.objects if o not in before]
    for o in [o for o in new if o.name.startswith('Icosphere')]:
        new.remove(o); bpy.data.objects.remove(o)
    bpy.ops.object.empty_add(location=(0, 0, 0)); root = bpy.context.object
    for o in new:
        if o.parent is None: o.parent = root
    new.append(root)
    m = tex_mat(texname, f'{A}/couple/3d/couple_{texname}.jpg', 0.9, 0.6) if texname else None
    zs = []
    for o in new:
        if o.type == 'MESH':
            for md in list(o.modifiers):
                if md.type == 'ARMATURE': o.modifiers.remove(md)
            if m: o.data.materials.clear(); o.data.materials.append(m)
    bpy.context.view_layer.update()
    import mathutils
    pts = [o.matrix_world @ mathutils.Vector(v) for o in new if o.type == 'MESH' for v in o.bound_box]
    lo = min(p.z for p in pts); hi = max(p.z for p in pts)
    s = height / (hi - lo)
    root.scale = [c * s for c in root.scale]
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ mathutils.Vector(v) for o in new if o.type == 'MESH' for v in o.bound_box]
    lo = min(p.z for p in pts); cx = (min(p.x for p in pts)+max(p.x for p in pts))/2; cy = (min(p.y for p in pts)+max(p.y for p in pts))/2
    root.location.x += P(x, 0, z)[0] - cx; root.location.y += P(x, 0, z)[1] - cy; root.location.z += -lo
    root.rotation_euler.z += ry
    print('PERSON', file, root.name, tuple(root.location), tuple(root.scale), round(s,3))
    return new
person(f'{A}/couple/3d/boy.glb', 'boy', -0.9, 1.2, 0.6, 1.58)
person(f'{A}/couple/3d/girl.glb', 'girl', 1.4, 0.9, -0.6, 1.58)
dog = person(f'{A}/pet/3d/coach_v5.glb', None, 0.7, 1.9, 0.9, height=0.8)
fur = tex_mat('dog', f'{A}/pet/3d/body_base.jpg', 0.95, 0.8)
for o in dog:
    if o.type == 'MESH' and not o.data.materials: o.data.materials.append(fur)

# ---------- light ----------
# Every light (and glowing material) belongs to one layer. The app gets one
# bake per layer and mixes them live: day, night (the dim base: moon, sky),
# and three white-light layers it can switch and tint: lamp, string, accent.
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']
WORLD = {'day': ('#EAF0F7', 0.55), 'night': ('#3A3550', 0.45)}
lights = []
def light(kind, layer, energy, color, loc=None, rot=(0, 0, 0), **kw):
    bpy.ops.object.light_add(type=kind, location=loc or (0, 0, 0), rotation=rot)
    o = bpy.context.object; d = o.data; d.color = srgb(color)
    for k, v in kw.items(): setattr(d, k, v)
    o['layer'] = layer; o['E'] = energy; o['C'] = color; lights.append(o); return o
glows = []
def glow(name, color, strength, layer):
    m = col_mat(name, srgb(color), 0.5); b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Emission Color'].default_value = (*srgb(color), 1); b.inputs['Emission Strength'].default_value = strength
    m['layer'] = layer; m['S'] = strength; m['C'] = color; glows.append(m); return m

light('SUN', 'day', 3.2, '#FFF1DC', rot=(math.radians(52), 0, math.radians(200)), angle=math.radians(6))
light('AREA', 'day', 250, '#FFF6EC', P(4, 6, 6), (math.radians(-50), math.radians(30), 0), size=6)
light('AREA', 'night', 60, '#FFD9B0', P(4, 6, 6), (math.radians(-50), math.radians(30), 0), size=6)
light('AREA', 'night', 160, '#AFC4FF', P(0.6, 2.4, -R-1.2), (math.radians(110), 0, 0), size=1.6)  # moon through the window
light('POINT', 'lamp', 170, '#FFC98A', P(-3.3, 1.75, -3.2), shadow_soft_size=0.4)
shade_mat = shade.active_material  # lamp shade: plush texture by day, glows with the lamp layer
shade_glow = glow('shade_on', '#FFE2A8', 2.2, 'lamp')
# string lights along the top of both walls
bulb = glow('bulb', '#FFC870', 30, 'string')
bulbs = []
def string(p0, p1, n, sag=0.25):
    for i in range(n):
        t = (i + 0.5) / n
        x = p0[0] + (p1[0]-p0[0])*t; z = p0[2] + (p1[2]-p0[2])*t
        y = p0[1] - sag*4*t*(1-t)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.045, segments=12, ring_count=8, location=P(x, y, z))
        bpy.context.object.data.materials.append(bulb); bulbs.append(bpy.context.object)
        if i % 3 == 1: light('POINT', 'string', 9, '#FFC27A', P(x, y-0.08, z), shadow_soft_size=0.1)
string((-3.85, 3.25, -3.85), (3.8, 3.25, -3.85), 18)
string((-3.85, 3.25, -3.85), (-3.85, 3.25, 3.8), 18)
# accent: wall sconce + candle on the table
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.14, location=P(-R+0.16, 2.75, 0.0)); sconce = bpy.context.object; sconce.scale.x = 0.6
sconce.data.materials.append(glow('sconce', '#FFE0B0', 5, 'accent'))
light('POINT', 'accent', 70, '#FFCB8A', P(-R+0.4, 2.75, 0.0), shadow_soft_size=0.3)
bpy.ops.mesh.primitive_cylinder_add(radius=0.06, depth=0.14, location=P(2.25, 0.97, -1.7)); candle = bpy.context.object
candle.data.materials.append(col_mat('wax', srgb('#FFF6E8'), 0.5))
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.03, location=P(2.25, 1.08, -1.7)); flame = bpy.context.object
flame.data.materials.append(glow('flame', '#FFB050', 40, 'accent'))
light('POINT', 'accent', 12, '#FFA850', P(2.25, 1.15, -1.7), shadow_soft_size=0.05)

def set_layers(on, white=False, world_mode=None):
    """Switch to the given layers. white: lights in white (for the tintable bakes)."""
    for o in lights:
        o.data.energy = o['E'] if o['layer'] in on else 0.0
        o.data.color = (1, 1, 1) if white else srgb(o['C'])
    for m in glows:
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Emission Strength'].default_value = m['S'] if m['layer'] in on else 0.0
        b.inputs['Emission Color'].default_value = (1, 1, 1, 1) if white else (*srgb(m['C']), 1)
    shade.data.materials[0] = shade_glow if 'lamp' in on and not world_mode == 'bake' else shade_mat
    wm = 'day' if 'day' in on else ('night' if 'night' in on else None)
    if wm: bg.inputs['Color'].default_value = (*srgb(WORLD[wm][0]), 1); bg.inputs['Strength'].default_value = WORLD[wm][1]
    else: bg.inputs['Strength'].default_value = 0.0

NIGHT = os.environ.get('NIGHT') == '1'
set_layers({'night', 'lamp', 'string', 'accent'} if NIGHT else {'day'})
if NIGHT: sc.view_settings.exposure = 0.35
# ---------- camera: the app's default view ----------
th, ph, r, tgt = math.pi/4, 1.073, 21.5, (0, 0.9, 0)
s = math.sin(ph)*r
cam_p = (tgt[0]+s*math.sin(th), tgt[1]+math.cos(ph)*r, tgt[2]+s*math.cos(th))
bpy.ops.object.camera_add(location=P(*cam_p))
cam = bpy.context.object; sc.camera = cam
cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(float(os.environ.get('FOV', '34')))
bpy.ops.object.empty_add(location=P(*tgt)); t = bpy.context.object
c = cam.constraints.new('TRACK_TO'); c.target = t

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6
sc.render.film_transparent = True
sc.render.resolution_x, sc.render.resolution_y = 1080, 1350
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Base Contrast'
sc.render.filepath = OUT
os.makedirs(os.path.join(REPO, '.tmp', 'couple-room'), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, '.tmp', 'couple-room', 'room.blend'))
if os.environ.get('MODE') == 'bake':
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bake.py')).read())
elif os.environ.get('RENDER', '1') == '1':
    bpy.ops.render.render(write_still=True)
