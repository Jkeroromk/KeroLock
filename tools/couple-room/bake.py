# Bake mode for build.py (exec'd at the end of it, same globals).
#
# Every object is unwrapped and baked on its own (its own UV square, its own
# resolution, its own margins), so nothing bleeds into its neighbours; pack.py
# then denoises each one and packs them into the shipped atlas.
#
# Writes to RAW (assets/couple/3d/.raw, not shipped):
#   <name>.albedo.npy, <name>.day.npy, <name>.night.npy, <name>.lamp.npy, …
#   room.glb  meshes in world space, UV 0..1 per object
#   bake.json sizes, light colours, glow positions
import json, numpy as np

RAW = os.environ.get('RAW', os.path.join(REPO, 'assets', 'couple', '3d', '.raw'))
BS = int(os.environ.get('BAKE_SAMPLES', '192'))
K = float(os.environ.get('RES_SCALE', '1'))  # 0.25 for a quick test
os.makedirs(RAW, exist_ok=True)

# ---- which object goes to which export mesh ----
PLUSH = {'sofa', 'table', 'bed', 'plant_pot', 'plant_leaves', 'lamp_base', 'lamp_shade', 'pouf'}
BYNAME = {'slab': 'slab', 'floor': 'floor', 'wall_back': 'wall_back', 'wall_left': 'wall_left',
          'skirt_back': 'skirts', 'skirt_left': 'skirts', 'shelf_back': 'shelf', 'frame': 'frames',
          'window_ring': 'window', 'window_bar': 'window'}
MATGROUP = {'rug': 'rug', 'rug_edge': 'rug', 'mug': 'decor', 'wax': 'decor'}
# lightmap / albedo size per object (px); the floor gets more albedo for its planks
SIZE = {'floor': (512, 1024), 'wall_back': (256, 512), 'wall_left': (256, 512), 'rug': (256, 512),
        'slab': (256, 256), 'window': (256, 256), 'skirts': (128, 128), 'shelf': (128, 128), 'frames': (128, 256),
        'decor': (64, 128), 'pic_board': (64, 64), 'pic_0': (32, 32), 'pic_1': (32, 32),
        'sofa': (512, 512), 'bed': (512, 512), 'pouf': (256, 512), 'table': (256, 512),
        'plant_pot': (128, 256), 'plant_leaves': (256, 512), 'lamp_base': (128, 256), 'lamp_shade': (256, 256)}
pics = ['pic_board', 'pic_0', 'pic_1']
groups = {}
for o in list(sc.objects):
    if o.type != 'MESH' or o.hide_render: continue
    mname = o.active_material.name if o.active_material else ''
    base = mname.split('.')[0]
    nbase = o.name.split('.')[0]
    if o == shade: g = 'lamp_shade'
    elif o.data.name.split('.')[0] in PLUSH: g = o.data.name.split('.')[0]
    elif nbase in BYNAME: g = BYNAME[nbase]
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
import bmesh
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
    # faces nobody sees (buried in the floor or the slab) would bake black and bleed: drop them
    hide_down = {'floor': 'down', 'wall_back': 'down', 'wall_left': 'down', 'skirts': 'down', 'slab': 'up'}.get(g)
    if hide_down:
        bm = bmesh.new(); bm.from_mesh(o.data)
        kill = [f for f in bm.faces if (f.normal.z < -0.9 if hide_down == 'down' else f.normal.z > 0.9)]
        bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(o.data); bm.free()
    # empty material slots (the boolean cutter brings one) stop the bake for that object
    for i in reversed(range(len(o.material_slots))):
        if o.material_slots[i].material is None:
            o.active_material_index = i; bpy.ops.object.material_slot_remove()
    outs[g] = o
    o.select_set(False)
print('TRIS', {g: sum(len(p.vertices) - 2 for p in o.data.polygons) for g, o in outs.items()})

# ---- each object its own 0..1 UV ('lm') ----
for g, o in outs.items():
    src = o.data.uv_layers[0] if len(o.data.uv_layers) else None
    lm = o.data.uv_layers.new(name='lm'); o.data.uv_layers.active = lm
    if src is not None: src.active_render = True  # texture nodes keep reading the model's own UV
    lsz = max(16, int(SIZE[g][0] * K))
    if g in PLUSH:
        # the Tripo models' own layout (smart UV shreds their noisy surfaces into specks)
        for a, b in zip(src.data, lm.data): b.uv = (min(max(a.uv[0], 0), 1), min(max(a.uv[1], 0), 1))
        continue
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=4.0 / lsz, rotate=True)  # ~4 px between islands at its lightmap size
    bpy.ops.object.mode_set(mode='OBJECT')

# ---- bake ----
def new_img(name, size):
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    im.colorspace_settings.name = 'Non-Color'; return im
def target(o, im):
    for m in o.data.materials:
        if m is None: continue
        nt = m.node_tree
        n = nt.nodes.get('BAKE') or nt.nodes.new('ShaderNodeTexImage')
        n.name = 'BAKE'; n.image = im; n.select = True; nt.nodes.active = n
def pixels(im):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3]  # top row first
sc.render.bake.margin_type = 'EXTEND'; sc.render.bake.use_clear = True

def bake_all(tag, pass_filter, samples, size_index):
    sc.cycles.samples = samples
    for g, o in outs.items():
        size = max(16, int(SIZE[g][size_index] * K))
        im = new_img(f'{g}.{tag}', size)
        # several objects share materials (wood, plush): point them all at this image
        for m in bpy.data.materials:
            if m.node_tree and m.node_tree.nodes.get('BAKE'): m.node_tree.nodes['BAKE'].select = False
        target(o, im)
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type='DIFFUSE', pass_filter=pass_filter, uv_layer='lm', margin=max(4, size // 16))
        px = pixels(im)
        np.save(f'{RAW}/{g}.{tag}.npy', px if tag in ('albedo', 'day', 'night') else px.mean(axis=2))
        bpy.data.images.remove(im)
    print('BAKED', tag)

# albedo: tints off (the app multiplies each slot's tint), rug white
for m in bpy.data.materials:
    if 'tint_node' in m: m.node_tree.nodes[m['tint_node']].inputs['Factor'].default_value = 0
for name, c in (('rug', '#FFFFFF'), ('rug_edge', '#F2E8D2')):
    bpy.data.materials[name].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*srgb(c), 1)
bake_all('albedo', {'COLOR'}, 1, 1)
for m in bpy.data.materials:
    if 'tint_node' in m: m.node_tree.nodes[m['tint_node']].inputs['Factor'].default_value = 1
bpy.data.materials['rug'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*srgb('#FFE07A'), 1)
bpy.data.materials['rug_edge'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*srgb('#FFD43B'), 1)

# lighting: irradiance only (no albedo), one bake per layer
for layer in ('day', 'night'):
    set_layers({layer}, world_mode='bake'); bake_all(layer, {'DIRECT', 'INDIRECT'}, BS, 0)
for layer in ('lamp', 'string', 'accent'):  # white light: the app tints them
    set_layers({layer}, white=True, world_mode='bake'); bake_all(layer, {'DIRECT', 'INDIRECT'}, BS, 0)

# ---- what pack.py and the app need ----
def three(v): return [round(v.x, 3), round(v.z, 3), round(-v.y, 3)]
json.dump({
    'layers': ['lamp', 'string', 'accent'],
    'colors': {o['layer']: o['C'] for o in lights if o['layer'] in ('lamp', 'string', 'accent')},
    'bulbs': [three(b.location) for b in bulbs],
    'sconce': three(sconce.location), 'flame': three(flame.location),
    'meshes': sorted(outs),
}, open(f'{RAW}/bake.json', 'w'), indent=1)

# ---- export: geometry + the per-object UV only (pack.py moves it into the atlas) ----
for o in outs.values():
    for uv in [u for u in o.data.uv_layers if u.name != 'lm']: o.data.uv_layers.remove(uv)
    o.data.materials.clear()
bpy.ops.object.select_all(action='DESELECT')
for o in outs.values(): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{RAW}/room.glb', use_selection=True, export_format='GLB',
                          export_materials='NONE', export_normals=False, export_texcoords=True, export_apply=True)
print('DONE', RAW)
