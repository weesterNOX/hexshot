// The menu's woodland band, live: the game's own models (skins/default/models) placed as the game's
// band_stage prefab places them (stage.json), lit by its sun and sky, the clips playing at their own speed.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

const host = document.getElementById('stage3d');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const stage = await (await fetch(new URL('stage.json', import.meta.url))).json();
const env = stage.env;
const c3 = a => new THREE.Color(a[0], a[1], a[2]);
scene.background = new THREE.Color('#3a5a2c');
scene.fog = new THREE.Fog('#4f6a3a', 14, 46);

// the stage's light: its sky and ground, a warm low sun and the campfire
scene.add(new THREE.HemisphereLight(c3(env.sky).multiplyScalar(1.6), c3(env.ground).multiplyScalar(1.4), 1.6));
const sun = new THREE.DirectionalLight(c3(env.sun_color), 2.6);
const sd = new THREE.Vector3(...env.sun_dir).normalize();
sun.position.copy(sd.clone().multiplyScalar(-14));
sun.target.position.set(0, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 40 });
sun.shadow.bias = -0.0015;
scene.add(sun, sun.target);
const fireLight = new THREE.PointLight('#ff9a3c', 6, 6, 1.6);
fireLight.position.set(0.03, 0.55, 0.78);
scene.add(fireLight);

// the camera as the stage's (a portrait shot); a wide header moves it so the band stands right of the text
const cam = new THREE.PerspectiveCamera(stage.cam.fov, 1, 0.1, 80);
const camPos = new THREE.Vector3(...stage.cam.pos), camTarget = new THREE.Vector3(...stage.cam.target);

const loader = new GLTFLoader();
const models = {};
const names = [...new Set(stage.ents.map(e => e[0]))];
let loaded = 0;
await Promise.all(names.map(n => new Promise(res => loader.load(new URL(`models/${n}.glb`, import.meta.url).href, g => {
  // matte as in the game; the ink outline is an inverted hull, so only its back faces may show
  g.scene.traverse(k => { if (k.isMesh) for (const m of [].concat(k.material)) {
    if (m.name === 'outline') { m.side = THREE.FrontSide; continue; }
    m.metalness = 0; m.roughness = 0.85;
  } });
  models[n] = g; loaded++; res();
}, undefined, () => res()))));

const mixers = [];
const deg = Math.PI / 180;
const tmp = new THREE.Object3D();
// static models: one instanced mesh per part, each placement's "night" grade as its instance colour
const groups = {};
for (const e of stage.ents) {
  const [n, x, y, z, ry, s, r, g, b, clip] = e;
  const m = models[n];
  if (!m) continue;
  if (clip) {
    const o = skClone(m.scene);
    o.position.set(x, y, z); o.rotation.y = ry * deg; o.scale.setScalar(s);
    o.traverse(k => { if (k.isMesh) { k.castShadow = true; k.frustumCulled = false; tint(k, r, g, b); } });
    scene.add(o);
    const a = m.animations.find(a => a.name === clip) || m.animations[0];
    if (a) {
      const mx = new THREE.AnimationMixer(o);
      const act = mx.clipAction(a);
      act.play();
      if (!/^band/.test(n)) act.time = Math.random() * a.duration;
      mixers.push(mx);
    }
    continue;
  }
  (groups[n] ||= []).push(e);
}
function tint(mesh, r, g, b) {
  const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  mesh.material = ms.map(mt => {
    if (mt.name === 'outline') return mt;
    const c = mt.clone();
    if (c.color) c.color.multiply(new THREE.Color(r, g, b));
    return c;
  });
  if (mesh.material.length === 1) mesh.material = mesh.material[0];
}
for (const [n, list] of Object.entries(groups)) {
  const root = models[n].scene;
  root.updateMatrixWorld(true);
  root.traverse(k => {
    if (!k.isMesh) return;
    const im = new THREE.InstancedMesh(k.geometry, k.material, list.length);
    im.receiveShadow = /^tile_/.test(n);
    im.castShadow = !/^tile_|^scatter_/.test(n) && Math.abs(list[0][3]) < 20;
    list.forEach((e, i) => {
      tmp.position.set(e[1], e[2], e[3]); tmp.rotation.set(0, e[4] * deg, 0); tmp.scale.setScalar(e[5]);
      tmp.updateMatrix();
      im.setMatrixAt(i, tmp.matrix.clone().multiply(k.matrixWorld));
      im.setColorAt(i, new THREE.Color(e[6], e[7], e[8]));
    });
    scene.add(im);
  });
}

// the campfire's flames and the fireflies: soft additive sprites (the game's campfire and fireflies fx)
const dot = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const sprite = (color, size) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.setScalar(size); scene.add(s); return s;
};
const flames = Array.from({ length: 26 }, (_, i) => ({ s: sprite('#ff8a2a', 0.3), t: i / 26 }));
const flies = Array.from({ length: 22 }, () => ({ s: sprite('#e8ff8a', 0.09), p: new THREE.Vector3((Math.random() - 0.5) * 9, 0.3 + Math.random() * 1.6, -2.5 + Math.random() * 4), k: Math.random() * 10 }));
for (const [fx, x, y, z] of stage.emit) if (fx === 'menu_window') sprite('#ffc76a', 0.9).position.set(x, y + 0.2, z);

function size() {
  const w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / h;
  // narrow (a phone): the band centred and close; wide (a PC): a bit further, moved right of the headline
  const wide = Math.min(Math.max((cam.aspect - 1.1) / 0.9, 0), 1);
  const near = 0.6 + 0.12 * wide;            // share of the stage camera's distance
  const side = -1.5 * wide;                   // sideways shift (band goes right)
  const tgt = camTarget.clone().add(new THREE.Vector3(side, 0.12, 0.35));
  cam.position.copy(tgt).add(camPos.clone().sub(camTarget).multiplyScalar(near)).add(new THREE.Vector3(0, -0.1 * wide, 0));
  cam.lookAt(tgt);
  cam.updateProjectionMatrix();
}
new ResizeObserver(size).observe(host);
size();

const clock = new THREE.Clock();
let shown = true;
new IntersectionObserver(es => { shown = es[0].isIntersecting; }).observe(host);
function frame() {
  requestAnimationFrame(frame);
  if (!shown || document.hidden) { clock.getDelta(); return; }
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  for (const mx of mixers) mx.update(dt);
  fireLight.intensity = 5.5 + Math.sin(t * 13) * 0.8 + Math.sin(t * 7.3) * 0.6;
  for (const f of flames) {
    f.t = (f.t + dt * 1.4) % 1;
    const a = f.t;
    f.s.position.set(0.03 + Math.sin(a * 9 + f.s.id) * 0.07 * a, 0.12 + a * 0.75, 0.78 + Math.cos(a * 7 + f.s.id) * 0.05);
    f.s.scale.setScalar(0.34 * (1 - a) + 0.05);
    f.s.material.color.setHSL(0.08 - a * 0.06, 1, 0.55 - a * 0.2);
    f.s.material.opacity = 1 - a;
  }
  for (const f of flies) {
    f.s.position.set(f.p.x + Math.sin(t * 0.5 + f.k) * 0.6, f.p.y + Math.sin(t * 0.9 + f.k * 2) * 0.25, f.p.z + Math.cos(t * 0.4 + f.k) * 0.5);
    f.s.material.opacity = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2 + f.k * 3));
  }
  renderer.render(scene, cam);
}
if (still) { size(); renderer.render(scene, cam); } else frame();
host.classList.add('live');
