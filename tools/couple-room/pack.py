"""
After `MODE=bake python build.py`: denoise every object's lightmaps (Intel
OIDN, its lightmap filter), pack them and the albedo bakes into the shipped
atlases, and give room.glb two UV sets pointing into them:
  TEXCOORD_0 → albedo.jpg (2048²)       TEXCOORD_1 → lm_*.jpg (2048×1024)
Plain Python (pip install oidn numpy pillow), not inside Blender (its own
libtbb clashes with the oidn wheel's); the wheel's libtbb is preloaded below.
"""
import ctypes, glob, importlib.util, json, os, struct
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.environ.get('OUTDIR', os.path.join(REPO, 'assets', 'couple', '3d', 'baked'))
RAW = os.environ.get('RAW', os.path.join(REPO, 'assets', 'couple', '3d', '.raw'))
AW, AH = 2048, 2048  # albedo atlas
LW, LH = 2048, 1024  # lightmap atlas
os.makedirs(OUT, exist_ok=True)

spec = importlib.util.find_spec('oidn')
for tbb in glob.glob(os.path.join(os.path.dirname(spec.origin), 'lib.linux.x64', 'libtbb.so*')):
    ctypes.CDLL(tbb, mode=ctypes.RTLD_GLOBAL)
import oidn
dev = oidn.NewDevice(); oidn.CommitDevice(dev)

def denoise(rgb):
    rgb = np.ascontiguousarray(rgb.astype(np.float32)); out = np.zeros_like(rgb)
    f = oidn.NewFilter(dev, 'RTLightmap'); h, w = rgb.shape[:2]
    oidn.SetSharedFilterImage(f, 'color', rgb, oidn.FORMAT_FLOAT3, w, h)
    oidn.SetSharedFilterImage(f, 'output', out, oidn.FORMAT_FLOAT3, w, h)
    oidn.CommitFilter(f); oidn.ExecuteFilter(f); oidn.ReleaseFilter(f)
    return np.clip(out, 0, None)

meta = json.load(open(os.path.join(RAW, 'bake.json')))
names = meta['meshes']

def pack(sizes, W, H):
    """Square power-of-two tiles, biggest first, into free rectangles (guillotine)."""
    free = [(0, 0, W, H)]; spots = {}
    for n in sorted(sizes, key=lambda n: -sizes[n]):
        s = sizes[n]
        free.sort(key=lambda r: (r[1], r[0]))
        for i, (x, y, w, h) in enumerate(free):
            if w >= s and h >= s:
                spots[n] = (x, y); free.pop(i)
                if w > s: free.append((x + s, y, w - s, s))
                if h > s: free.append((x, y + s, w, h - s))
                break
        else: raise SystemExit(f'atlas full at {n}')
    return spots

alb = {n: np.load(os.path.join(RAW, f'{n}.albedo.npy')) for n in names}
light = {}
for n in names:
    light[n] = {
        'day': denoise(np.load(os.path.join(RAW, f'{n}.day.npy'))),
        'night': denoise(np.load(os.path.join(RAW, f'{n}.night.npy'))),
    }
    for l in ('lamp', 'string', 'accent'):
        g = np.load(os.path.join(RAW, f'{n}.{l}.npy'))
        light[n][l] = denoise(np.repeat(g[:, :, None], 3, axis=2)).mean(axis=2)
a_spot = pack({n: alb[n].shape[0] for n in names}, AW, AH)
l_spot = pack({n: light[n]['day'].shape[0] for n in names}, LW, LH)

def srgb(a): return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.clip(a, 0, None), 1 / 2.4) - 0.055)
def save(arr, path, q=90): Image.fromarray(np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8)).save(path, quality=q)

A = np.zeros((AH, AW, 3), np.float32)
for n in names:
    x, y = a_spot[n]; s = alb[n].shape[0]; A[y:y + s, x:x + s] = alb[n]
save(srgb(A), os.path.join(OUT, 'albedo.jpg'), 92)

enc = {}
for l in ('day', 'night'):
    M = float(np.percentile(np.concatenate([light[n][l].ravel() for n in names]), 99.8)) or 1.0
    L = np.zeros((LH, LW, 3), np.float32)
    for n in names:
        x, y = l_spot[n]; s = light[n][l].shape[0]; L[y:y + s, x:x + s] = light[n][l]
    save(np.sqrt(np.clip(L / M, 0, 1)), os.path.join(OUT, f'lm_{l}.jpg')); enc[l] = M
chans, Ms = [], []
for l in ('lamp', 'string', 'accent'):
    M = float(np.percentile(np.concatenate([light[n][l].ravel() for n in names]), 99.8)) or 1.0
    C = np.zeros((LH, LW), np.float32)
    for n in names:
        x, y = l_spot[n]; s = light[n][l].shape[0]; C[y:y + s, x:x + s] = light[n][l]
    chans.append(np.sqrt(np.clip(C / M, 0, 1))); Ms.append(M)
save(np.stack(chans, axis=2), os.path.join(OUT, 'lm_layers.jpg')); enc['layers'] = Ms

# ---- room.glb: per-object UV → TEXCOORD_0 (albedo atlas) + TEXCOORD_1 (lightmap atlas) ----
b = open(os.path.join(RAW, 'room.glb'), 'rb').read()
jl = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + jl])
binc = bytearray(b[20 + jl + 8:])
import re
for node in j['nodes']:
    if 'mesh' not in node: continue
    name = re.sub(r'\.\d+$', '', node['name']); node['name'] = name
    mesh = j['meshes'][node['mesh']]; mesh['name'] = name
    s_a = alb[name].shape[0]; s_l = light[name]['day'].shape[0]
    for prim in mesh['primitives']:
        acc = j['accessors'][prim['attributes']['TEXCOORD_0']]
        bv = j['bufferViews'][acc['bufferView']]
        off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
        uv = np.frombuffer(bytes(binc[off:off + acc['count'] * 8]), np.float32).reshape(-1, 2).copy()
        def place(spot, s, W, H):
            return np.stack([(spot[0] + uv[:, 0] * s) / W, (spot[1] + uv[:, 1] * s) / H], 1).astype(np.float32)
        ua, ul = place(a_spot[name], s_a, AW, AH), place(l_spot[name], s_l, LW, LH)
        binc[off:off + acc['count'] * 8] = ua.tobytes()
        acc['min'] = ua.min(0).tolist(); acc['max'] = ua.max(0).tolist()
        while len(binc) % 4: binc.append(0)
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(binc), 'byteLength': ul.nbytes, 'target': 34962})
        binc += ul.tobytes()
        j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(ul), 'type': 'VEC2',
                               'min': ul.min(0).tolist(), 'max': ul.max(0).tolist()})
        prim['attributes']['TEXCOORD_1'] = len(j['accessors']) - 1
j['buffers'][0]['byteLength'] = len(binc)
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
while len(binc) % 4: binc.append(0)
glb = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(binc)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(binc)) + b'BIN\x00' + bytes(binc)
open(os.path.join(OUT, 'room.glb'), 'wb').write(glb)

info = {k: meta[k] for k in ('layers', 'colors', 'bulbs', 'sconce', 'flame', 'meshes')}
info['enc'] = enc
info['atlas'] = {'albedo': [AW, AH], 'light': [LW, LH]}
json.dump(info, open(os.path.join(OUT, 'room.json'), 'w'), indent=1)
print('packed', len(names), 'meshes', enc)
