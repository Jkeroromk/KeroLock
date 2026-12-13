"""
Denoise the baked lightmaps (Intel OIDN, its lightmap filter) and write the
shipped JPGs again: run after `MODE=bake python build.py`, with plain Python
(pip install oidn numpy pillow), not inside Blender (its own libtbb clashes).
On Linux the oidn wheel needs its libtbb preloaded, done below.
"""
import ctypes, glob, json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUTDIR = os.environ.get('OUTDIR', os.path.join(REPO, 'assets', 'couple', '3d', 'baked'))
RAW = os.path.abspath(os.path.join(OUTDIR, '..', '.raw'))

import importlib.util
spec = importlib.util.find_spec('oidn')
libdir = os.path.join(os.path.dirname(spec.origin), 'lib.linux.x64')
for tbb in glob.glob(os.path.join(libdir, 'libtbb.so*')):
    ctypes.CDLL(tbb, mode=ctypes.RTLD_GLOBAL)
import oidn

dev = oidn.NewDevice(); oidn.CommitDevice(dev)

def denoise(rgb):
    rgb = np.ascontiguousarray(rgb.astype(np.float32))
    out = np.zeros_like(rgb)
    f = oidn.NewFilter(dev, 'RTLightmap')
    h, w = rgb.shape[:2]
    oidn.SetSharedFilterImage(f, 'color', rgb, oidn.FORMAT_FLOAT3, w, h)
    oidn.SetSharedFilterImage(f, 'output', out, oidn.FORMAT_FLOAT3, w, h)
    oidn.CommitFilter(f); oidn.ExecuteFilter(f); oidn.ReleaseFilter(f)
    return np.clip(out, 0, None)

def save(arr, path):
    Image.fromarray(np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8)).save(path, quality=90)

info = json.load(open(os.path.join(OUTDIR, 'room.json')))
for layer in ('day', 'night'):
    d = denoise(np.load(os.path.join(RAW, f'lm_{layer}.npy')))
    M = float(np.percentile(d, 99.8)) or 1.0
    save(np.sqrt(np.clip(d / M, 0, 1)), os.path.join(OUTDIR, f'lm_{layer}.jpg'))
    info['enc'][layer] = M
chans = []
for layer in ('lamp', 'string', 'accent'):
    g = np.load(os.path.join(RAW, f'lm_{layer}.npy'))
    chans.append(denoise(np.repeat(g[:, :, None], 3, axis=2)).mean(axis=2))
Ms = [float(np.percentile(c, 99.8)) or 1.0 for c in chans]
save(np.stack([np.sqrt(np.clip(c / M, 0, 1)) for c, M in zip(chans, Ms)], axis=2), os.path.join(OUTDIR, 'lm_layers.jpg'))
info['enc']['layers'] = Ms
json.dump(info, open(os.path.join(OUTDIR, 'room.json'), 'w'), indent=1)
print('denoised', info['enc'])
