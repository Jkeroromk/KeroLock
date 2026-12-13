import * as THREE from 'three';
import { File } from 'expo-file-system';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { localUri, shims } from '@/components/pet/coachModel';

/**
 * The couple room with its lighting baked in Blender, the way the room on
 * jkeroro.com is made (Jkeroromk/3D-portfolio). Every object is baked on its
 * own and then packed into two atlases: albedo.jpg (UV 0) holds the colours
 * (untinted: each furniture slot's tint is multiplied on top), and the
 * lightmaps (UV 1) hold light only:
 *   lm_day     daylight (sun, sky)                  RGB
 *   lm_night   the dim night base (moon, sky)       RGB
 *   lm_layers  lamp, string lights, accent (sconce + candle), baked in white
 *              light, one per channel, so the app can switch and colour them.
 * A texel's light is s² · enc (s = the stored value), see room.json.
 * People and 豆豆 move, so they stay real-time (scene lights) with a soft
 * contact shadow each.
 *
 * Built by tools/couple-room: build.py + bake.py (Blender, headless), then pack.py.
 */

const PACK = require('@/assets/couple/3d/baked/room.glb');
const INFO = require('@/assets/couple/3d/baked/room.json') as BakedInfo;
const TEX = {
  albedo: require('@/assets/couple/3d/baked/albedo.jpg'),
  day: require('@/assets/couple/3d/baked/lm_day.jpg'),
  night: require('@/assets/couple/3d/baked/lm_night.jpg'),
  layers: require('@/assets/couple/3d/baked/lm_layers.jpg'),
} as const;

/** A JPEG expo-gl uploads from a local file (as coachModel's loadTexture, any size). */
async function loadJpg(mod: number, w: number, h: number) {
  const uri = await localUri(mod);
  const t = new THREE.Texture();
  t.image = { data: { localUri: uri }, width: w, height: h } as any;
  (t as any).isDataTexture = true; // EXGL's non-DOM upload path
  t.flipY = false; // glTF UV convention
  t.colorSpace = THREE.NoColorSpace; // decoded in the shader
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export interface BakedInfo {
  enc: { day: number; night: number; layers: [number, number, number] };
  layers: ['lamp', 'string', 'accent'];
  colors: Record<'lamp' | 'string' | 'accent', string>;
  bulbs: [number, number, number][];
  sconce: [number, number, number];
  flame: [number, number, number];
  meshes: string[];
  atlas: { albedo: [number, number]; light: [number, number] };
}

export interface BakedAssets {
  meshes: Record<string, THREE.BufferGeometry>;
  maps: Record<keyof typeof TEX, THREE.Texture>;
  info: BakedInfo;
}

let cache: Promise<BakedAssets> | null = null;
/** Load the baked room once (cached; retried after a failure). */
export function loadBakedRoom(): Promise<BakedAssets> {
  if (cache) return cache;
  cache = (async () => {
    shims();
    const entries = await Promise.all(
      (Object.keys(TEX) as (keyof typeof TEX)[]).map(async (k) => {
        const [w, h] = k === 'albedo' ? INFO.atlas.albedo : INFO.atlas.light;
        return [k, await loadJpg(TEX[k], w, h)] as const;
      }),
    );
    const maps = Object.fromEntries(entries) as BakedAssets['maps'];
    const bytes = await new File(await localUri(PACK)).bytes();
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const gltf = await new Promise<any>((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    const meshes: Record<string, THREE.BufferGeometry> = {};
    gltf.scene.traverse((o: any) => { if (o.isMesh) meshes[o.name] = o.geometry; });
    for (const k of INFO.meshes) if (!meshes[k]) throw new Error(`baked room: no ${k}`);
    return { meshes, maps, info: INFO };
  })();
  cache.catch(() => { cache = null; });
  return cache;
}

/** Uniforms every baked material shares (night, layer colours, exposure). */
export function bakedShared(info: BakedInfo) {
  return {
    uAlbedo: { value: null as THREE.Texture | null },
    uDay: { value: null as THREE.Texture | null },
    uNightMap: { value: null as THREE.Texture | null },
    uLayers: { value: null as THREE.Texture | null },
    uEnc: { value: new THREE.Vector3(info.enc.day, info.enc.night, 1) },
    uLayerEnc: { value: new THREE.Vector3(...info.enc.layers) },
    uNight: { value: 0 },
    /** Linear colour × intensity of each light layer (lamp, string, accent). */
    uLamp: { value: new THREE.Color(info.colors.lamp) },
    uString: { value: new THREE.Color(info.colors.string).multiplyScalar(0) },
    uAccent: { value: new THREE.Color(info.colors.accent).multiplyScalar(0) },
    uExposure: { value: 1 },
  };
}
export type BakedShared = ReturnType<typeof bakedShared>;

const vertex = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vLm;
  varying vec2 vPic;
  attribute vec2 pic;
  #ifndef USE_UV1
  attribute vec2 uv1;
  #endif
  void main() {
    vUv = uv;
    vLm = uv1;
    vPic = pic;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uDay;
  uniform sampler2D uNightMap;
  uniform sampler2D uLayers;
  uniform sampler2D uPicture;
  uniform float uHasPicture;
  uniform vec3 uEnc;
  uniform vec3 uLayerEnc;
  uniform float uNight;
  uniform vec3 uLamp;
  uniform vec3 uString;
  uniform vec3 uAccent;
  uniform float uExposure;
  uniform vec3 uTint;
  uniform vec3 uEmit;
  varying vec2 vUv;
  varying vec2 vLm;
  varying vec2 vPic;

  vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
  // Narkowicz's ACES fit: soft highlights like the Blender renders
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

  void main() {
    vec3 albedo = toLinear(texture2D(uAlbedo, vUv).rgb);
    // the photos are sRGB DataTextures (decoded by the GPU) whose first row is the bottom
    if (uHasPicture > 0.5) albedo = texture2D(uPicture, vPic).rgb;
    vec3 d = texture2D(uDay, vLm).rgb;
    vec3 n = texture2D(uNightMap, vLm).rgb;
    vec3 l = texture2D(uLayers, vLm).rgb;
    vec3 light = mix(d * d * uEnc.x, n * n * uEnc.y, uNight);
    l = l * l * uLayerEnc;
    light += l.r * uLamp + l.g * uString + l.b * uAccent;
    vec3 c = albedo * uTint * light * uExposure + uEmit;
    gl_FragColor = vec4(pow(aces(c), vec3(1.0 / 2.2)), 1.0);
  }
`;

/** One baked mesh's material: shared light + its own tint (and glow). */
export function bakedMaterial(shared: BakedShared, picture?: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uTint: { value: new THREE.Color('#FFFFFF') },
      uEmit: { value: new THREE.Color(0, 0, 0) },
      uPicture: { value: picture ?? null },
      uHasPicture: { value: picture ? 1 : 0 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
  });
}

/**
 * A picture's own 0..1 coordinates (the atlas UV is for light only): the
 * frames hang on the left wall (x = const), so z runs across and y up.
 */
export function pictureUv(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    a[i * 2] = (p.getZ(i) - b.min.z) / Math.max(1e-6, b.max.z - b.min.z);
    a[i * 2 + 1] = (p.getY(i) - b.min.y) / Math.max(1e-6, b.max.y - b.min.y);
  }
  g.setAttribute('pic', new THREE.BufferAttribute(a, 2));
}

/** Every geometry needs the attributes the shader declares. */
export function ensurePicAttr(g: THREE.BufferGeometry) {
  if (!g.attributes.uv1) throw new Error('baked room: mesh without a lightmap UV');
  if (!g.attributes.pic) g.setAttribute('pic', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
}

/** A soft round shadow on the floor under someone (they aren't in the bake). */
export function contactShadow() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const r = Math.sqrt(dx * dx + dy * dy);
    const a = Math.max(0, 1 - r);
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 0;
    data[i + 3] = Math.round(255 * a * a * (3 - 2 * a));
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.needsUpdate = true;
  const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.38 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return mesh;
}
