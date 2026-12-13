# Bake mode for build.py (exec'd at the end of it, same globals).
# Output (OUTDIR): room.glb (meshes in world space, one UV = the atlas),
# albedo.jpg, lm_day.jpg, lm_night.jpg, lm_layers.jpg (lamp, string, accent
# in r, g, b) and room.json (encoding scales + glow positions).
import json, numpy as np

OUTDIR = os.environ.get('OUTDIR', os.path.join(REPO, 'assets', 'couple', '3d', 'baked'))
LM = int(os.environ.get('LM', '1024'))
AL = int(os.environ.get('AL', '2048'))
BS = int(os.environ.get('BAKE_SAMPLES', '256'))
os.makedirs(OUTDIR, exist_ok=True)

# ---- which object goes to which export mesh ----
PLUSH = {'sofa', 'table', 'bed', 'plant_pot', 'plant_leaves', 'lamp_base', 'lamp_shade', 'pouf'}
MATGROUP = {'floor': 'floor', 'wall': 'walls', 'slab': 'shell', 'trim': 'shell', 'wood': 'shell',
            'rug': 'rug', 'rug_edge': 'rug', 'mug': 'decor', 'wax': 'decor'}
pics = ['pic_board', 'pic_0', 'pic_1']
groups = {}
for o in list(sc.objects):
    if o.type != 'MESH' or o.hide_render: continue
    mname = o.active_material.name if o.active_material else ''
    base = mname.split('.')[0]
    if o.data.name in PLUSH or (o.data.name.split('.')[0] in PLUSH and base not in ('shade_on',)):
        g = o.data.name.split('.')[0]
    elif o == shade: g = 'lamp_shade'
    elif base == 'pic': g = pics[int(mname.split('.')[1]) if '.' in mname else 0]
    elif base in MATGROUP: g = MATGROUP[base]
    else: continue  # people, 豆豆, bulbs, sconce, flame: not baked
    groups.setdefault(g, []).append(o)
print('GROUPS', {k: len(v) for k, v in groups.items()})

# people and 豆豆 move in the app: keep them out of the bake
for o in sc.objects:
    if o.type == 'MESH' and not any(o in v for v in groups.values()) and o not in bulbs and o not in (sconce, flame):
        o.hide_render = True

# ---- make real, world-space, one mesh per group ----
bpy.ops.object.select_all(action='DESELECT')
outs = {}
for g, objs in groups.items():
    for o in objs:
        o.data = o.data.copy()
        bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.convert(target='MESH')  # applies bevel / boolean
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    for coll in (bpy.data.objects, bpy.data.meshes):  # free the name (the hidden source pieces hold it)
        other = coll.get(g)
        if other is not None and other not in (o, o.data): other.name = g + '_src'
    o.name = g; o.data.name = g
    if g in PLUSH:  # textures are baked, so the Tripo meshes can be lighter
        d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = float(os.environ.get('DECIMATE', '0.4'))
        bpy.ops.object.modifier_apply(modifier='dec')
    outs[g] = o
    o.select_set(False)
print('TRIS', {g: sum(len(p.vertices) - 2 for p in o.data.polygons) for g, o in outs.items()})

# ---- one lightmap atlas for everything ----
# The Tripo pieces keep their own UV layout (smart UV shreds their noisy
# surfaces into thousands of specks): each model gets a tile of the atlas.
# Everything else is unwrapped and packed into the rest (the top-left 3/4).
TILE = {'sofa': 0, 'table': 1, 'bed': 2, 'plant_pot': 3, 'plant_leaves': 3, 'lamp_base': 4, 'lamp_shade': 4, 'pouf': 5}
SPOTS = [(0.75, 0.0), (0.75, 0.25), (0.75, 0.5), (0.75, 0.75), (0.0, 0.0), (0.25, 0.0)]
S0 = 0.75  # the packed part: u, v in [0, 0.75] shifted up to v in [0.25, 1]
for g, o in outs.items():
    src = o.data.uv_layers[0]
    lm = o.data.uv_layers.new(name='lm')
    if g in TILE:
        ox, oy = SPOTS[TILE[g]]
        for d_src, d in zip(src.data, lm.data):
            u, v = d_src.uv
            d.uv = (ox + 0.01 + (u - math.floor(u) if u > 1 or u < 0 else u) * 0.23, oy + 0.01 + (v - math.floor(v) if v > 1 or v < 0 else v) * 0.23)
    o.data.uv_layers.active = lm
static = [o for g, o in outs.items() if g not in TILE]
bpy.ops.object.select_all(action='DESELECT')
for o in static: o.select_set(True)
bpy.context.view_layer.objects.active = outs['floor']
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
# more texels where the eye goes: floor, walls, rug (pack keeps relative sizes)
for g, k in (('floor', 2.0), ('walls', 1.6), ('rug', 1.5), ('shell', 1.2)):
    uv = outs[g].data.uv_layers['lm'].data
    for d in uv: d.uv = (d.uv[0] * k, d.uv[1] * k)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(margin=float(os.environ.get('UV_MARGIN', '0.004')), rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')
for o in static:
    for d in o.data.uv_layers['lm'].data: d.uv = (d.uv[0] * S0, 0.25 + d.uv[1] * S0)

# texture nodes read the render UV: keep that on the model's own UV, bake into 'lm'
for o in outs.values():
    first = o.data.uv_layers[0]
    if first.name != 'lm': first.active_render = True

# ---- bake targets ----
def new_img(name, size, float_buf=True):
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=float_buf)
    im.colorspace_settings.name = 'Non-Color'; return im
def target(im):
    for o in outs.values():
        for m in o.data.materials:
            if m is None: continue
            nt = m.node_tree
            n = nt.nodes.get('BAKE') or nt.nodes.new('ShaderNodeTexImage')
            n.name = 'BAKE'; n.image = im; n.select = True; nt.nodes.active = n
bpy.ops.object.select_all(action='DESELECT')
for o in outs.values(): o.select_set(True)
bpy.context.view_layer.objects.active = outs['floor']
sc.render.bake.margin = 8; sc.render.bake.use_clear = True
sc.render.bake.margin_type = 'EXTEND'

def bake(pass_filter, samples):
    sc.cycles.samples = samples
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=pass_filter, uv_layer='lm', margin=8)

def pixels(im):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3]  # top row first

def save_jpg(arr, path, q=90):
    from PIL import Image
    Image.fromarray(np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8)).save(path, quality=q)

# albedo: tints off (the app multiplies each slot's tint), rug white
for m in bpy.data.materials:
    if 'tint_node' in m: m.node_tree.nodes[m['tint_node']].inputs['Factor'].default_value = 0
for name, c in (('rug', '#FFFFFF'), ('rug_edge', '#F2E8D2')):
    bpy.data.materials[name].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*srgb(c), 1)
alb = new_img('albedo', AL); target(alb); bake({'COLOR'}, 1)
A_ = pixels(alb)
save_jpg(np.where(A_ <= 0.0031308, A_ * 12.92, 1.055 * np.power(np.clip(A_, 0, None), 1/2.4) - 0.055), f'{OUTDIR}/albedo.jpg', 92)  # sRGB jpg
# back to the look the lighting is fitted on
for m in bpy.data.materials:
    if 'tint_node' in m: m.node_tree.nodes[m['tint_node']].inputs['Factor'].default_value = 1
bpy.data.materials['rug'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*srgb('#FFE07A'), 1)
bpy.data.materials['rug_edge'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*srgb('#FFD43B'), 1)

# lighting: irradiance only (no albedo), one bake per layer
enc = {}
os.makedirs(f'{OUTDIR}/../.raw', exist_ok=True)
RAW = os.path.abspath(f'{OUTDIR}/../.raw')  # float lightmaps for denoise.py (not shipped)
def enc_save(arr, path):
    M = float(np.percentile(arr, 99.8)) or 1.0
    save_jpg(np.sqrt(np.clip(arr / M, 0, 1)), path)
    return M
for layer in ('day', 'night'):
    im = new_img('lm_' + layer, LM); target(im)
    set_layers({layer}, world_mode='bake'); bake({'DIRECT', 'INDIRECT'}, BS)
    px = pixels(im); np.save(f'{RAW}/lm_{layer}.npy', px)
    enc[layer] = enc_save(px, f'{OUTDIR}/lm_{layer}.jpg')
    print('BAKED', layer, enc[layer])
packed = []
for layer in ('lamp', 'string', 'accent'):
    im = new_img('lm_' + layer, LM); target(im)
    set_layers({layer}, white=True, world_mode='bake'); bake({'DIRECT', 'INDIRECT'}, BS)
    packed.append(pixels(im).mean(axis=2)); np.save(f'{RAW}/lm_{layer}.npy', packed[-1])
    print('BAKED', layer)
Ms = [float(np.percentile(p, 99.8)) or 1.0 for p in packed]
save_jpg(np.stack([np.sqrt(np.clip(p / M, 0, 1)) for p, M in zip(packed, Ms)], axis=2), f'{OUTDIR}/lm_layers.jpg')
enc['layers'] = Ms

# ---- glow bits the app lights itself (positions, three.js space) ----
def three(v): return [round(v.x, 3), round(v.z, 3), round(-v.y, 3)]
info = {
    'enc': enc,
    'layers': ['lamp', 'string', 'accent'],
    'colors': {o['layer']: o['C'] for o in lights if o['layer'] in ('lamp', 'string', 'accent')},
    'bulbs': [three(b.location) for b in bulbs],
    'sconce': three(sconce.location), 'flame': three(flame.location),
    'meshes': sorted(outs),
}
json.dump(info, open(f'{OUTDIR}/room.json', 'w'), indent=1)

# ---- export: geometry + the atlas UV only ----
for o in outs.values():
    for uv in [u for u in o.data.uv_layers if u.name != 'lm']: o.data.uv_layers.remove(uv)
    o.data.materials.clear()
bpy.ops.object.select_all(action='DESELECT')
for o in outs.values(): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{OUTDIR}/room.glb', use_selection=True, export_format='GLB',
                          export_materials='NONE', export_normals=False, export_texcoords=True, export_apply=True)
print('DONE', OUTDIR)
