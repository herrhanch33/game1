// Steve's Robot Rush: a 3D squad shooter-runner starring Steve.
// Plain ES module + three.js (vendored). Everything is built in code: no models, images or audio files.
// Add ?auto to the address for an autopilot that plays by itself (used for testing).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';

const TAU = Math.PI * 2;
const ROAD_W = 10.5, HALF = ROAD_W / 2;
const SPEED = 9.5, BULLET_SPEED = 44, BULLET_RANGE = 27;
const MAX_VIS = 40, MAX_COUNT = 9999, MAX_BAD = 170;
const ENEMY_SPEED = 4, RAGE_TIME = 4.5;
const AUTO = new URLSearchParams(location.search).has('auto');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, u) => a + (b - a) * u;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const R0 = rng(987654);

// ------------------------------------------------------------------ save
const SAVE_KEY = 'steve-robot-rush-v1';
const save = { level: 1, coins: 0, muted: false, up: { squad: 0, laser: 0, coin: 0 } };
try {
  const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (s) { Object.assign(save, s); save.up = Object.assign({ squad: 0, laser: 0, coin: 0 }, s.up || {}); }
} catch (e) { /* ignore */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }

const $ = id => document.getElementById(id);

// ------------------------------------------------------------------ sound (Web Audio synth)
const Snd = (() => {
  let ac = null, master = null, music = null, timer = null, step = 0, nextT = 0;
  const last = {};
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = save.muted ? 0 : 0.5; master.connect(ac.destination);
    music = ac.createGain(); music.gain.value = 0.13; music.connect(master);
  }
  function gate(name, gap) {
    if (!ac) return false;
    if (ac.currentTime - (last[name] || 0) < gap) return false;
    last[name] = ac.currentTime; return true;
  }
  function tone(f, d, type, g, f2, when, dest) {
    if (!ac) return;
    const t = ac.currentTime + (when || 0);
    const o = ac.createOscillator(), a = ac.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(g || 0.1, t + 0.008);
    a.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(a); a.connect(dest || master);
    o.start(t); o.stop(t + d + 0.03);
  }
  let nbuf = null;
  function noise(d, g, freq, type) {
    if (!ac) return;
    if (!nbuf) {
      const n = Math.floor(ac.sampleRate * 1.5);
      nbuf = ac.createBuffer(1, n, ac.sampleRate);
      const ch = nbuf.getChannelData(0);
      for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
    }
    const t = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = nbuf;
    const f = ac.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq || 800;
    const a = ac.createGain();
    a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(f); f.connect(a); a.connect(master); s.start(t); s.stop(t + d + 0.05);
  }
  const NOTE = m => 440 * Math.pow(2, (m - 69) / 12);
  const BASS = [36, 36, 48, 36, 43, 43, 55, 43, 45, 45, 57, 45, 41, 41, 53, 43];
  const ARP = [72, 76, 79, 84, 71, 74, 79, 83, 72, 76, 81, 84, 72, 77, 81, 84];
  function tick() {
    if (!ac) return;
    while (nextT < ac.currentTime + 0.12) {
      const dt = nextT - ac.currentTime;
      const i = step % 16;
      tone(NOTE(BASS[i]), 0.18, 'triangle', 0.5, null, dt, music);
      if (step % 2 === 0) tone(NOTE(ARP[(step * 3) % 16]), 0.09, 'square', 0.08, null, dt, music);
      if (i % 4 === 0) tone(150, 0.12, 'sine', 0.7, 45, dt, music);
      nextT += 0.17; step++;
    }
  }
  return {
    init,
    setMuted(m) { if (master) master.gain.value = m ? 0 : 0.5; },
    musicOn() { if (!ac || timer) return; nextT = ac.currentTime + 0.05; timer = setInterval(tick, 30); },
    musicOff() { if (timer) clearInterval(timer); timer = null; },
    shot() { if (gate('shot', 0.06)) tone(1300 + Math.random() * 400, 0.06, 'square', 0.022, 380); },
    hit() { if (gate('hit', 0.05)) tone(300 + Math.random() * 100, 0.04, 'square', 0.03, 120); },
    pop() { if (gate('pop', 0.04)) { tone(200 + Math.random() * 200, 0.08, 'square', 0.07, 60); noise(0.08, 0.12, 1800); } },
    ouch() { if (gate('ouch', 0.06)) tone(520, 0.12, 'sawtooth', 0.06, 180); },
    good() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.09, null, i * 0.05)); },
    bad() { tone(420, 0.3, 'sawtooth', 0.12, 120); },
    tick() { if (gate('tick', 0.03)) tone(900 + Math.random() * 300, 0.035, 'triangle', 0.06); },
    power() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.1, 'square', 0.08, null, i * 0.04)); },
    boom() { noise(0.7, 0.6, 600); tone(90, 0.6, 'sine', 0.6, 30); },
    bigboom() { noise(1.4, 0.8, 400); tone(70, 1.2, 'sine', 0.8, 22); },
    stomp() { tone(80, 0.5, 'sine', 0.8, 28); noise(0.4, 0.5, 250); },
    free() { [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.14, 'triangle', 0.12, null, i * 0.06)); },
    win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.1, null, i * 0.09)); },
    lose() { [[233, 0.35], [220, 0.35], [208, 0.35], [196, 0.9]].reduce((t, [f, d]) => { tone(f, d, 'sawtooth', 0.12, f * (d > 0.5 ? 0.94 : 1), t); return t + d + 0.03; }, 0); },
    coin() { tone(988, 0.07, 'square', 0.07, null, 0); tone(1319, 0.18, 'square', 0.07, null, 0.07); },
    saw() { if (gate('saw', 0.09)) noise(0.12, 0.22, 2600, 'highpass'); },
    ctick() { if (gate('ctick', 0.05)) { tone(1319, 0.05, 'square', 0.05); tone(1760, 0.1, 'square', 0.05, null, 0.05); } },
    rage() { [330, 440, 554, 659, 880].forEach((f, i) => tone(f, 0.16, 'sawtooth', 0.08, f * 1.5, i * 0.05)); },
    zap() { noise(0.5, 0.6, 1200); tone(900, 0.4, 'sawtooth', 0.2, 90); },
    click() { tone(660, 0.05, 'square', 0.06); },
  };
})();

// ------------------------------------------------------------------ renderer + scene
const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('menu').classList.add('hidden');
  $('nogl').classList.remove('hidden');
  throw e;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 260);
let VW = 1, VH = 1, ASPECT = 1, CAMK = 1;
function resize() {
  VW = window.innerWidth; VH = window.innerHeight; ASPECT = VW / VH;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(VW, VH, false);
  camera.aspect = ASPECT;
  // portrait phones: wider lens and a camera pulled further back so the whole road fits
  camera.fov = ASPECT < 1 ? clamp(48 + (1 - ASPECT) * 30, 50, 68) : 50;
  CAMK = ASPECT < 1 ? clamp(0.78 / ASPECT, 1, 1.5) : 1;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// sky with soft clouds
scene.background = canvasTex(512, 512, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#2f7fe0'); gr.addColorStop(0.55, '#74b9ff'); gr.addColorStop(1, '#d4efff');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const r = rng(77);
  for (let i = 0; i < 14; i++) {
    const cx = r() * w, cy = 40 + r() * h * 0.45, s = 20 + r() * 40;
    g.fillStyle = 'rgba(255,255,255,' + (0.35 + r() * 0.35) + ')';
    for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(cx + (k - 2.5) * s * 0.6, cy + Math.sin(k * 1.7) * s * 0.25, s * (0.55 + r() * 0.4), 0, TAU); g.fill(); }
  }
});
scene.fog = new THREE.Fog(0xcbe9ff, 50, 120);

const hemi = new THREE.HemisphereLight(0xe8f6ff, 0x4b6f8a, 1.5);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 26, bottom: -12, near: 1, far: 70 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);

const std = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.55, metalness: 0.05 }, o));

// ------------------------------------------------------------------ world: water, bridge, islands
const TRACK_LEN = 760;
const water = (() => {
  const tex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#23a9c9'; g.fillRect(0, 0, w, h);
    const r = rng(5);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = 'rgba(255,255,255,' + (0.12 + r() * 0.25) + ')'; g.lineWidth = 2 + r() * 3;
      const x = r() * w, y = r() * h, l = 14 + r() * 30;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 5, x + l, y); g.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(30, 80);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 1100), std(0xffffff, { map: tex, roughness: 0.3, metalness: 0.1 }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, -5, TRACK_LEN / 2 - 60); m.receiveShadow = true;
  scene.add(m);
  return { mesh: m, tex };
})();

const roadTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#c9d4e3'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#b8c5d8';
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) g.fillRect(x * 64, y * 64, 64, 64);
  g.fillStyle = '#ffffff'; g.fillRect(w / 2 - 5, 30, 10, 90);
  g.fillStyle = '#9fb0c8'; g.fillRect(0, 0, 8, h); g.fillRect(w - 8, 0, 8, h);
});
roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping; roadTex.repeat.set(2, TRACK_LEN / 9);
const road = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W, 0.8, TRACK_LEN), [
  std(0x8b9ab3), std(0x8b9ab3), std(0xffffff, { map: roadTex }), std(0x8b9ab3), std(0x8b9ab3), std(0x8b9ab3),
]);
road.position.set(0, -0.4, TRACK_LEN / 2 - 40); road.receiveShadow = true;
scene.add(road);
// curbs
for (const s of [-1, 1]) {
  const c = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.5, TRACK_LEN), std(0xff8a3d));
  c.position.set(s * (HALF + 0.22), 0.25, TRACK_LEN / 2 - 40); c.castShadow = c.receiveShadow = true;
  scene.add(c);
}
// rail posts, rails, pillars
{
  const n = Math.floor(TRACK_LEN / 4);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 1.1, 0.22), std(0xffffff), n * 2);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    m.makeTranslation(s * (HALF + 0.22), 0.9, -40 + i * 4); posts.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m);
  }
  scene.add(posts);
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, TRACK_LEN), std(0xffffff));
    r.position.set(s * (HALF + 0.22), 1.45, TRACK_LEN / 2 - 40); scene.add(r);
  }
  const pn = Math.floor(TRACK_LEN / 18);
  const pil = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.9, 1.2, 5, 10), std(0x7d8ca6), pn * 2);
  for (let i = 0; i < pn; i++) for (const s of [-1, 1]) {
    m.makeTranslation(s * (HALF - 1.2), -3, -40 + i * 18); pil.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m);
  }
  scene.add(pil);
}
// floating islands with trees
{
  const r = rng(31);
  const N = 70;
  const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), std(0x9a7b62, { flatShading: true }), N);
  const grass = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 0.9, 0.35, 8), std(0x6cd66a, { flatShading: true }), N);
  const tree = new THREE.InstancedMesh(new THREE.ConeGeometry(0.7, 1.8, 7), std(0x2fae6a, { flatShading: true }), N * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (12 + r() * 45), z = -30 + r() * (TRACK_LEN + 20), y = -4 + r() * 3, sc = 2 + r() * 4;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * TAU);
    m.compose(p.set(x, y - sc * 0.5, z), q, s.set(sc, sc * 0.9, sc)); rock.setMatrixAt(i, m);
    m.compose(p.set(x, y + sc * 0.28, z), q, s.set(sc * 0.95, 1, sc * 0.95)); grass.setMatrixAt(i, m);
    for (let k = 0; k < 2; k++) {
      const a = r() * TAU, d = r() * sc * 0.5, ts = 0.8 + r() * 1.2;
      m.compose(p.set(x + Math.cos(a) * d, y + sc * 0.3 + ts * 0.9, z + Math.sin(a) * d), q, s.set(ts, ts, ts));
      tree.setMatrixAt(i * 2 + k, m);
    }
  }
  scene.add(rock, grass, tree);
}

// finish arena: wider platform, target rings, checker line
const arena = new THREE.Group();
{
  const plat = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 8, 0.9, 44), std(0xb7c3d6));
  plat.position.set(0, -0.44, 20); plat.receiveShadow = true; arena.add(plat);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 0.06, 40), std(0xff5f73, { roughness: 0.8 }));
  ring.position.set(0, 0.03, 24); ring.receiveShadow = true; arena.add(ring);
  const ring2 = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.08, 40), std(0xffd84a, { roughness: 0.8 }));
  ring2.position.set(0, 0.05, 24); ring2.receiveShadow = true; arena.add(ring2);
  const chk = canvasTex(256, 32, (g) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 16, j * 16, 16, 16); } });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 1.1), std(0xffffff, { map: chk }));
  line.rotation.x = -Math.PI / 2; line.position.set(0, 0.02, -1); arena.add(line);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 5, 10), std(0xffffff));
    post.position.set(s * (HALF + 0.4), 2.5, -1); post.castShadow = true; arena.add(post);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.08), std(0xff5f73));
    flag.position.set(s * (HALF + 0.4) - s * 0.7, 4.5, -1); arena.add(flag);
  }
}
scene.add(arena);

// ------------------------------------------------------------------ robots (instanced, multi-part)
// Robots are built to look like Steve's mascot: a big round head, an orange face plate with two big eyes,
// little ears, an antenna with a ball, a small body with a white belly, stubby arms and legs.
const G = {
  head: new RoundedBoxGeometry(1.5, 1.16, 1.16, 7, 0.46),
  body: new RoundedBoxGeometry(0.78, 0.66, 0.6, 5, 0.28),
  sph: new THREE.SphereGeometry(1, 18, 12),          // scaled per part: belly, eyes, pupils, ears, antenna ball
  visor: new RoundedBoxGeometry(1.26, 0.8, 0.3, 5, 0.14),
  goggle: new RoundedBoxGeometry(1.02, 0.5, 0.1, 4, 0.05),
  plate: new RoundedBoxGeometry(0.62, 0.34, 0.12, 3, 0.05),
  leg: new RoundedBoxGeometry(0.27, 0.36, 0.31, 3, 0.11),
  arm: new RoundedBoxGeometry(0.2, 0.42, 0.22, 3, 0.09),
  gun: new RoundedBoxGeometry(0.18, 0.18, 0.5, 2, 0.06),
  tip: new THREE.BoxGeometry(0.12, 0.12, 0.1),
  stick: new THREE.CylinderGeometry(0.035, 0.035, 0.36, 6),
  pack: new RoundedBoxGeometry(0.48, 0.42, 0.2, 3, 0.08),
  brow: new THREE.BoxGeometry(0.36, 0.09, 0.08),
  horn: new THREE.ConeGeometry(0.17, 0.52, 8),
};
const PAL_STEVE = { head: 0x56d0c2, body: 0x4bc5b8, leg: 0x3f9a94, ear: 0x4aa8a0, visor: 0xf7963e, ring: 0x48a59d, eye: 0xffffff, pupil: 0x163c44, ball: 0x70dbcd, belly: 0xffffff };
const PAL_BAD = { head: 0xff4d61, body: 0xe2405a, leg: 0x9e2a40, ear: 0xb8324a, visor: 0x2a1740, ring: 0x1a0d2b, eye: 0xffe14d, pupil: 0x3a0010, ball: 0xffe14d, belly: 0xffb9c2 };
const PAL_BOSS = { head: 0x9b4dff, body: 0x8540e6, leg: 0x4f2391, ear: 0x5f2bb0, visor: 0x14081f, ring: 0x0a0412, eye: 0xff2d55, pupil: 0x2a0010, ball: 0xff2d55, belly: 0xd9c2ff };

const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _l = new THREE.Matrix4(), _r = new THREE.Matrix4(), _h = new THREE.Matrix4();
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1), DIAG = new THREE.Vector3(1, 1, 0).normalize();
const WHITE = new THREE.Color(1, 1, 1);
const _flashC = new THREE.Color();
const SQUASH = new THREE.Vector3(1, 0.1, 1);

class Bots {
  constructor(pal, max, kind) {
    this.max = max; this.n = 0; this.kind = kind; this.parts = [];
    const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const TS = (x, y, z, sx, sy, sz) => T(x, y, z).scale(new THREE.Vector3(sx, sy, sz));
    const add = (geo, color, locals, o = {}) => {
      const mat = o.basic ? new THREE.MeshBasicMaterial({ color: o.tint ? 0xffffff : color }) : std(o.tint ? 0xffffff : color, o.glow ? { emissive: color, emissiveIntensity: o.glow } : {});
      const mesh = new THREE.InstancedMesh(geo, mat, max * locals.length);
      mesh.castShadow = !!o.shadow; mesh.frustumCulled = false; mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (o.tint) { mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * locals.length * 3), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
      scene.add(mesh);
      this.parts.push({ mesh, locals, swing: o.swing || 0, eye: !!o.eye, head: !!o.head, base: new THREE.Color(color), tint: !!o.tint });
    };
    const steve = kind === 'steve';
    const H = { head: true };
    add(G.leg, pal.leg, [-1, 1], { swing: 1, shadow: true });                        // legs swing
    add(G.body, pal.body, [T(0, 0.64, 0)], { tint: true, shadow: true });
    add(G.sph, pal.belly, [TS(0, 0.6, 0.25, 0.27, 0.25, 0.08)], { basic: steve });
    add(G.head, pal.head, [T(0, 1.5, 0)], { tint: true, shadow: true, ...H });
    add(G.sph, pal.ear, [TS(-0.76, 1.46, 0, 0.13, 0.3, 0.26), TS(0.76, 1.46, 0, 0.13, 0.3, 0.26)], H);
    add(G.visor, pal.visor, [T(0, 1.46, 0.46)], { glow: steve ? 0.35 : 0, ...H });
    add(G.goggle, pal.ring, [T(0, 1.46, 0.585)], H);
    const ey = steve ? 0.215 : 0.18, ex = 0.27, ez = 0.635;
    add(G.sph, pal.eye, [TS(-ex, 1.46, ez, ey, ey, 0.05), TS(ex, 1.46, ez, ey, ey, 0.05)], { basic: true, eye: true, ...H });
    add(G.sph, pal.pupil, [TS(-ex + 0.02, 1.45, ez + 0.04, ey * 0.62, ey * 0.62, 0.04), TS(ex - 0.02, 1.45, ez + 0.04, ey * 0.62, ey * 0.62, 0.04)], { basic: true, eye: true, ...H });
    add(G.stick, steve ? 0x4aa8a0 : 0x3a2030, [T(0.42, 2.2, 0).multiply(new THREE.Matrix4().makeRotationZ(-0.35))], H);
    add(G.sph, pal.ball, [TS(0.5, 2.42, 0, 0.16, 0.16, 0.16)], { basic: !steve, glow: steve ? 0.5 : 0, ...H });
    if (steve) {
      // glossy streak on the forehead and an orange plate on the back of the head (what you see while they run)
      add(G.sph, 0xffffff, [T(-0.44, 1.93, 0.36).multiply(new THREE.Matrix4().makeRotationZ(0.5)).scale(new THREE.Vector3(0.2, 0.05, 0.06))], { basic: true, ...H });
      add(G.plate, 0xf7963e, [T(0, 1.5, -0.56)], { glow: 0.35, ...H });
      add(G.arm, pal.body, [-1], { swing: 3 });                                        // free arm swings
      add(G.arm, pal.body, [T(0.47, 0.84, 0).multiply(new THREE.Matrix4().makeRotationX(-1.25)).multiply(T(0, -0.16, 0))]);
      add(G.gun, 0xf7963e, [T(0.47, 0.76, 0.5)], { shadow: true });
      add(G.tip, 0x7ffcff, [T(0.47, 0.76, 0.78)], { basic: true });
      add(G.pack, 0xf7963e, [T(0, 0.68, -0.36)], { glow: 0.3 });                      // orange backpack
    } else {
      add(G.arm, pal.body, [-1, 1], { swing: 2 });                                     // grabby arms
      const br = s => T(s * 0.27, 1.73, 0.66).multiply(new THREE.Matrix4().makeRotationZ(s * -0.5));
      add(G.brow, 0x12060e, [br(-1), br(1)], H);
      if (kind === 'boss') {
        const hr = s => T(s * 0.55, 2.2, 0).multiply(new THREE.Matrix4().makeRotationZ(s * -0.45));
        add(G.horn, 0xffd84a, [hr(-1), hr(1)], H);
      }
    }
  }
  begin() { this.n = 0; }
  // col: optional colour override for body and head; blink: 1 while the eyes are shut
  // look: how far the head is turned (radians), so a running robot can glance back at you
  push(x, y, z, rotY, s, phase, flash, moving = 1, col = null, blink = 0, look = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    const bob = Math.abs(Math.sin(phase)) * 0.12 * s * moving;
    _q.setFromAxisAngle(UP, rotY);
    _q.multiply(_q2.setFromAxisAngle(FWD, Math.sin(phase) * 0.11 * moving));           // waddle
    _b.compose(_p.set(x, y + bob, z), _q, _s.set(s, s, s));
    const sw = Math.sin(phase) * 0.8 * moving;
    _r.makeRotationY(look + Math.sin(phase * 0.5) * 0.12 * moving); _h.multiplyMatrices(_b, _r);
    for (const part of this.parts) {
      const B = part.head ? _h : _b;
      const nl = part.locals.length;
      for (let k = 0; k < nl; k++) {
        const L = part.locals[k];
        if (part.swing === 1) {        // leg
          _l.makeTranslation(L * 0.2, 0.36, 0); _r.makeRotationX(sw * L); _l.multiply(_r); _r.makeTranslation(0, -0.18, 0); _l.multiply(_r);
          _m.multiplyMatrices(_b, _l);
        } else if (part.swing === 2) { // enemy arms reaching forward
          _l.makeTranslation(L * 0.47, 0.84, 0); _r.makeRotationX(-1.3 + Math.sin(phase * 1.3 + L) * 0.3 * moving); _l.multiply(_r); _r.makeTranslation(0, -0.16, 0); _l.multiply(_r);
          _m.multiplyMatrices(_b, _l);
        } else if (part.swing === 3) { // swinging arm
          _l.makeTranslation(L * 0.47, 0.84, 0); _r.makeRotationX(-sw * 0.9 * L); _l.multiply(_r); _r.makeTranslation(0, -0.16, 0); _l.multiply(_r);
          _m.multiplyMatrices(_b, _l);
        } else if (part.eye && blink) {
          _l.copy(L).scale(SQUASH); _m.multiplyMatrices(B, _l);
        } else {
          _m.multiplyMatrices(B, L);
        }
        part.mesh.setMatrixAt(i * nl + k, _m);
        if (part.tint) part.mesh.setColorAt(i * nl + k, flash > 0 ? _flashC.copy(col || part.base).lerp(WHITE, this.kind === 'boss' ? 0.25 : 0.6) : (col || part.base));
      }
    }
  }
  end() {
    for (const part of this.parts) {
      part.mesh.count = this.n * part.locals.length;
      part.mesh.instanceMatrix.needsUpdate = true;
      if (part.tint) part.mesh.instanceColor.needsUpdate = true;
    }
  }
}
const steveBots = new Bots(PAL_STEVE, MAX_VIS + 60, 'steve');
const badBots = new Bots(PAL_BAD, MAX_BAD, 'bad');
const bossBots = new Bots(PAL_BOSS, 1, 'boss');

// ------------------------------------------------------------------ bullets + particles
const MAX_BUL = 160;
const bulletCore = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.13, 0.9), new THREE.MeshBasicMaterial({ color: 0xbffcff, toneMapped: false }), MAX_BUL);
const bulletGlow = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.42, 1.5),
  new THREE.MeshBasicMaterial({ color: 0x00c8ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), MAX_BUL);
for (const b of [bulletCore, bulletGlow]) { b.frustumCulled = false; b.count = 0; b.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(b); }
const bullets = [];

const MAX_PART = 600;
const partMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_PART);
partMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PART * 3), 3);
partMesh.frustumCulled = false; partMesh.count = 0; scene.add(partMesh);
const parts = [];
function burst(x, y, z, color, n, power = 6, size = 1) {
  const c = new THREE.Color(color);
  for (let i = 0; i < n && parts.length < MAX_PART; i++) {
    const a = R0() * TAU, e = R0() * 0.9 + 0.2, sp = power * (0.4 + R0() * 0.8);
    parts.push({ x, y, z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp * 1.3 + 2, vz: Math.sin(a) * Math.cos(e) * sp,
      life: 0.5 + R0() * 0.5, t: 0, s: size * (0.6 + R0() * 0.9), r: R0() * TAU, c: c.clone().offsetHSL(0, 0, (R0() - 0.5) * 0.2) });
  }
}
// shockwave rings
const rings = [];
const ringGeo = new THREE.RingGeometry(0.8, 1, 40);
function ring(x, z, color, size = 6) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.15, z); scene.add(m);
  rings.push({ m, t: 0, size });
}

// coins, the boss's warning zone, special enemy colours
const MAX_COIN = 90;
const coinGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.09, 16); coinGeo.rotateX(Math.PI / 2);
const coinMesh = new THREE.InstancedMesh(coinGeo, std(0xffd23f, { emissive: 0xb37a00, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.3 }), MAX_COIN);
coinMesh.frustumCulled = false; coinMesh.count = 0; coinMesh.castShadow = true; scene.add(coinMesh);
const warnMesh = new THREE.Mesh(new THREE.PlaneGeometry(HALF, 12), new THREE.MeshBasicMaterial({ color: 0xff1f3d, transparent: true, opacity: 0.4, depthWrite: false }));
warnMesh.rotation.x = -Math.PI / 2; warnMesh.visible = false; warnMesh.renderOrder = 3; scene.add(warnMesh);
const COL_BRUTE = new THREE.Color(0x8a1030), COL_BOMB1 = new THREE.Color(0xffb020), COL_BOMB2 = new THREE.Color(0xfff2a0);
const rageEl = $('rage'), rageFill = $('rageFill');

// every level gets one of four looks
const THEMES = [
  { sky: ['#2f7fe0', '#74b9ff', '#d4efff'], fog: 0xcbe9ff, water: 0xffffff, hemi: 1.5, sun: 0xfff4e0, sunI: 2.6 },   // day
  { sky: ['#ff6a4d', '#ffab66', '#ffe6b8'], fog: 0xffd9b3, water: 0xffc7a6, hemi: 1.35, sun: 0xffb877, sunI: 2.7 },  // sunset
  { sky: ['#0a0f33', '#27357a', '#6a7fd1'], fog: 0x4a5aa6, water: 0x7f8fe0, hemi: 1.45, sun: 0xe6ecff, sunI: 2.4 },  // night
  { sky: ['#a55cff', '#ff8fd0', '#ffe3f4'], fog: 0xffd3ee, water: 0xffb5e2, hemi: 1.5, sun: 0xfff0fa, sunI: 2.5 },   // candy
];
function skyTex(t, night) {
  return canvasTex(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, t.sky[0]); gr.addColorStop(0.55, t.sky[1]); gr.addColorStop(1, t.sky[2]);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = rng(77);
    if (night) for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(255,255,255,' + (0.4 + r() * 0.6) + ')'; g.fillRect(r() * w, r() * h * 0.6, 2, 2); }
    for (let i = 0; i < 14; i++) {
      const cx = r() * w, cy = 16 + r() * h * 0.2, s = 22 + r() * 34;
      g.fillStyle = 'rgba(255,255,255,' + (night ? 0.12 : 0.35 + r() * 0.35) + ')';
      for (let k = 0; k < 6; k++) { const rad = s * (0.55 + r() * 0.4); g.beginPath(); g.ellipse(cx + (k - 2.5) * s * 0.6, cy + Math.sin(k * 1.7) * s * 0.1, rad, rad * 0.42, 0, 0, TAU); g.fill(); }
    }
  });
}
let themeNow = -1;
function applyTheme(i) {
  i = ((i % THEMES.length) + THEMES.length) % THEMES.length;
  if (i === themeNow) return;
  themeNow = i;
  const t = THEMES[i];
  if (!t.tex) t.tex = skyTex(t, i === 2);
  scene.background = t.tex; scene.fog.color.setHex(t.fog);
  water.mesh.material.color.setHex(t.water);
  hemi.intensity = t.hemi; sun.color.setHex(t.sun); sun.intensity = t.sunI;
}

// ------------------------------------------------------------------ labels (canvas textures)
function labelTex(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { c, g: c.getContext('2d'), t };
}
function drawLabel(Lb, big, small, color) {
  const { c, g, t } = Lb;
  g.clearRect(0, 0, c.width, c.height);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const bigY = small ? c.height * 0.42 : c.height * 0.52;
  g.font = '900 ' + Math.round(c.height * (small ? 0.5 : 0.66)) + 'px system-ui, Arial, sans-serif';
  g.lineWidth = c.height * 0.09; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(big, c.width / 2, bigY);
  g.fillStyle = color || '#fff'; g.fillText(big, c.width / 2, bigY);
  if (small) {
    g.font = '900 ' + Math.round(c.height * 0.22) + 'px system-ui, Arial, sans-serif';
    g.lineWidth = c.height * 0.06; g.strokeText(small, c.width / 2, c.height * 0.83);
    g.fillStyle = '#fff'; g.fillText(small, c.width / 2, c.height * 0.83);
  }
  t.needsUpdate = true;
}
function labelMesh(Lb, w, h) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: Lb.t, transparent: true, depthWrite: false, fog: false }));
  m.rotation.y = Math.PI; // face the camera (camera looks toward +z)
  m.renderOrder = 5;
  return m;
}

// ------------------------------------------------------------------ game state
let state = 'menu', stateT = 0, T = 0;
let L = null;                 // current level data
let playerZ = 0, squadX = 0, targetX = 0, count = 1, kills = 0, earned = 0, runCoins = 0;
let rateMul = 1, powMul = 1, fireAcc = 0, shake = 0, slowmo = 1;
let cheerT = 0;                           // squad does a happy spin-hop when it grows
let rage = 0, rageT = 0;                  // rage meter 0..1 and seconds of rage left
const warn = { t: 0, side: 1 };           // the boss's lightning slam warning
let resultShown = false;
const units = [];             // visible squad members: {ox, oz, phase, s, rot}
const levelGroup = new THREE.Group(); scene.add(levelGroup);

const startCount = () => 1 + save.up.squad * 2;
const dmgUp = () => 1 + save.up.laser * 0.25;
const coinMul = () => 1 + save.up.coin * 0.2;
const fmt = n => (n >= 10000 ? (n / 1000).toFixed(0) + 'k' : String(Math.round(n)));

const FORM = 0.56;              // spacing of the squad
function blobRadius() { const v = Math.min(count, MAX_VIS); return FORM * Math.sqrt(v) * 0.85 + 0.45; }
function slot(i) {
  if (i === 0) return [0, 0.2];
  const a = i * 2.39996, r = FORM * Math.sqrt(i + 0.9);
  return [Math.cos(a) * r, Math.sin(a) * r * 0.85];
}

// ---------------- level generation
function genLevel(n) {
  const R = rng(n * 7919 + 13);
  const lv = { n, gates: [], enemies: [], barrels: [], cages: [], coins: [], saws: [] };
  let z = 26, est = startCount();
  const segs = 6 + Math.min(8, Math.floor(n * 0.6));
  const ehp = 1 + (n - 1) * 0.15;
  const cycle = ['horde', 'cage', 'horde', 'barrel', 'horde', 'barrel', 'horde', 'cage', 'horde', 'horde', 'barrel', 'horde', 'cage', 'horde'];
  for (let s = 0; s < segs; s++) {
    // gate pair
    const plus = Math.max(3, Math.round(est * (0.35 + R() * 0.45)) + 3 + Math.floor(n * 0.5));
    const minus = -(Math.round(est * (0.25 + R() * 0.25)) + 2 + Math.floor(n * 0.6));
    let pair;
    const k = R();
    if (s === 0) pair = [{ op: '+', v: plus }, { op: '+', v: minus }];
    else if (k < 0.3 && est >= 4) pair = [{ op: 'x', v: n > 5 && R() < 0.3 ? 3 : 2 }, { op: '+', v: plus }];
    else if (k < 0.55) pair = [{ op: '+', v: minus }, { op: '+', v: plus }];
    else if (k < 0.75) pair = [{ op: '+', v: Math.round(plus * 0.5) + 1 }, { op: '+', v: plus + Math.round(est * 0.3) + 2 }];
    else pair = [{ op: '+', v: -Math.max(2, Math.round(-minus * 0.35)) }, { op: '+', v: Math.max(2, Math.round(plus * 0.35)) }];
    if (R() < 0.5) pair.reverse();
    lv.gates.push({ z, sides: pair.map((g, i) => ({ op: g.op, v: g.v, x: (i ? 1 : -1) * HALF / 2, pts: 0 })), passed: false });
    const outs = pair.map(g => g.op === 'x' ? est * g.v : est + g.v);
    est = clamp(Math.max(...outs) * 0.8 + Math.min(...outs) * 0.2, 1, MAX_COUNT);

    // the thing after the gate
    const what = n === 1 && s === 0 ? 'horde' : cycle[(s + n) % cycle.length];
    const tz = z + 11;
    if (what === 'horde') {
      const size = Math.round(clamp(est * 0.6 + 3 + n * 0.8 * Math.min(1, (s + 1) / 3), 4, 48));
      // the whole horde takes a bit over a second of the expected army's fire
      const hp = Math.max(ehp, (5 + est) * (1.1 + Math.min(0.6, n * 0.03)) / size);
      const hx = (R() - 0.5) * (ROAD_W - 3);
      const cols = Math.ceil(Math.sqrt(size * 1.6));
      for (let i = 0; i < size; i++) {
        const row = Math.floor(i / cols), col = i % cols;
        lv.enemies.push({ x: clamp(hx + (col - (cols - 1) / 2) * 0.85 + (R() - 0.5) * 0.3, -HALF + 0.5, HALF - 0.5),
          z: tz + row * 0.95 + R() * 0.4, hp, max: hp, est, phase: R() * TAU, active: false, alive: true, flash: 0 });
      }
      // one bot in a big horde is a bomb (shoot it and it takes its friends with it); later hordes bring a brute
      const rows = Math.ceil(size / cols);
      if (size >= 8 && s >= 1 && (n >= 2 || s >= 2)) lv.enemies[lv.enemies.length - 1 - Math.floor(size / 2)].type = 'x';
      if ((n >= 2 && s >= 2) || s >= 4) lv.enemies.push({ type: 'B', x: clamp(hx, -HALF + 1.2, HALF - 1.2), z: tz + rows * 0.95 + 1.6, hp: Math.max(hp * 10, (5 + est) * 0.6), max: Math.max(hp * 10, (5 + est) * 0.6), est, phase: R() * TAU, active: false, alive: true, flash: 0 });
      est = Math.max(1, est - size * 0.35);
    } else if (what === 'barrel') {
      const two = n >= 2 && R() < 0.6;
      const kinds = ['bots', 'rate', 'power'];
      const xs = two ? [-HALF / 2, HALF / 2] : [(R() < 0.5 ? -1 : 1) * (1 + R() * 2)];
      for (const x of xs) {
        const kind = kinds[Math.floor(R() * 3)];
        const hp = Math.round((14 + n * 6 + est * 0.6) * (two ? 0.8 : 1));
        const gain = Math.max(3, Math.round(est * 0.3 + 3 + n));
        lv.barrels.push({ x, z: tz, hp, max: hp, kind, gain, alive: true, flash: 0 });
      }
      est += Math.max(2, Math.round(est * 0.1));
    } else {
      const gain = Math.max(3, Math.round(est * 0.35 + 3 + n));
      const hp = Math.round(18 + n * 7 + est * 0.7);
      lv.cages.push({ x: (R() < 0.5 ? -1 : 1) * (1.2 + R() * 1.6), z: tz, hp, max: hp, gain, alive: true, flash: 0 });
      est += gain * 0.6;
    }
    // on the way to the next gate: a row of coins, sometimes guarded by a rolling saw
    const lane = (Math.floor(R() * 5) - 2) * 1.6, slant = (R() - 0.5) * 1.2;
    for (let i = 0; i < 5; i++) lv.coins.push({ x: clamp(lane + slant * (i - 2), -HALF + 0.7, HALF - 0.7), z: z + 15.2 + i * 1.1, alive: true });
    if ((n >= 2 && s >= 1 && R() < 0.55) || (n === 1 && s === 3)) lv.saws.push({ z: z + 17.6, amp: HALF - 1.3, sp: 1.3 + R() * 0.8 + n * 0.03, ph: R() * TAU, x: 0, hitT: 0, said: false });
    z += 23;
  }
  lv.endZ = z + 4;
  lv.est = est;
  // boss HP: what an average army for this level needs about 7-12 seconds of fire for
  lv.bossHp = Math.round((5 + 10 + 12 * n) * (7 + Math.min(5, n * 0.4)));
  lv.minions = n >= 3;
  return lv;
}

// ---------------- building level visuals
const GATE_BLUE = 0x2f8cff, GATE_RED = 0xff3b4e;
function disposeGroup(g) {
  g.traverse(o => {
    if (o.geometry && !o.userData.shared) o.geometry.dispose();
    if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
  });
  g.clear();
}
function buildLevel() {
  disposeGroup(levelGroup);
  arena.position.z = L.endZ;
  const w = HALF - 0.35;
  const postG = new THREE.BoxGeometry(0.32, 3.4, 0.32);
  for (const gp of L.gates) {
    for (const g of gp.sides) {
      const grp = new THREE.Group(); grp.position.set(g.x, 0, gp.z);
      const frameMat = std(GATE_BLUE);
      for (const s of [-1, 1]) { const p = new THREE.Mesh(postG, frameMat); p.position.set(s * w / 2, 1.7, 0); p.castShadow = true; grp.add(p); }
      const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.32, 0.4, 0.4), frameMat); top.position.y = 3.4; grp.add(top);
      const pmat = new THREE.MeshBasicMaterial({ color: GATE_BLUE, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.3, 3.2), pmat); panel.position.y = 1.6; grp.add(panel);
      const lab = labelTex(256, 128);
      const lm = labelMesh(lab, w - 0.3, (w - 0.3) * 0.5); lm.position.set(0, 1.9, -0.05); grp.add(lm);
      g.grp = grp; g.frameMat = frameMat; g.pmat = pmat; g.lab = lab; g.shown = null; g.good = undefined;
      levelGroup.add(grp);
      refreshGate(g, true);
    }
  }
  for (const sw of L.saws) {
    const grp = new THREE.Group(); grp.position.set(0, 1.15, sw.z);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.14, 20).rotateX(Math.PI / 2), std(0xd7dde8, { metalness: 0.7, roughness: 0.25 }));
    disc.castShadow = true; grp.add(disc);
    const toothG = new THREE.ConeGeometry(0.2, 0.36, 4), toothM = std(0xeef2f8, { metalness: 0.7, roughness: 0.25 });
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU, t = new THREE.Mesh(toothG, toothM);
      t.position.set(Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0); t.rotation.z = a - Math.PI / 2; grp.add(t);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 16).rotateX(Math.PI / 2), std(0xff3b4e)); grp.add(hub);
    sw.mesh = grp; levelGroup.add(grp);
  }
  const barrelGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.9, 18);
  const bandGeo = new THREE.CylinderGeometry(0.88, 0.88, 0.22, 18);
  for (const b of L.barrels) {
    const col = b.kind === 'bots' ? 0x2fd3c0 : b.kind === 'rate' ? 0xffc43d : 0xff5fd8;
    const grp = new THREE.Group(); grp.position.set(b.x, 0, b.z);
    b.mat = std(col);
    const body = new THREE.Mesh(barrelGeo, b.mat); body.position.y = 0.95; body.castShadow = true; grp.add(body);
    for (const y of [0.35, 1.55]) { const band = new THREE.Mesh(bandGeo, std(0x3a3f55)); band.position.y = y; grp.add(band); }
    b.lab = labelTex(256, 160);
    const lm = labelMesh(b.lab, 2.6, 1.62); lm.position.set(0, 2.9, 0); grp.add(lm);
    b.grp = grp; b.shown = null; levelGroup.add(grp);
    refreshBarrel(b);
  }
  const barGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6);
  for (const c of L.cages) {
    const grp = new THREE.Group(); grp.position.set(c.x, 0, c.z);
    c.mat = std(0x6b7590, { metalness: 0.5, roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.3, 20), c.mat); base.position.y = 0.15; grp.add(base);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.25, 20), c.mat); lid.position.y = 2.6; grp.add(lid);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU; const bar = new THREE.Mesh(barGeo, c.mat);
      bar.position.set(Math.cos(a) * 1.42, 1.4, Math.sin(a) * 1.42); bar.castShadow = true; grp.add(bar);
    }
    c.lab = labelTex(256, 160);
    const lm = labelMesh(c.lab, 2.8, 1.75); lm.position.set(0, 3.9, 0); grp.add(lm);
    const vis = Math.min(7, c.gain);
    c.allies = Array.from({ length: vis }, (_, i) => { const [ox, oz] = i === 0 ? [0, 0] : [Math.cos(i) * 0.75, Math.sin(i) * 0.75]; return { ox, oz, ph: R0() * TAU }; });
    c.grp = grp; c.shown = null; levelGroup.add(grp);
    refreshCage(c);
  }
}
function refreshGate(g, quiet) {
  const txt = g.op === 'x' ? '×' + g.v : (g.v >= 0 ? '+' : '−') + Math.abs(g.v);
  if (txt === g.shown) return;
  const good = g.op === 'x' || g.v > 0;
  const was = g.good;
  g.shown = txt; g.good = good;
  drawLabel(g.lab, txt, null, '#fff');
  const col = good ? GATE_BLUE : GATE_RED;
  g.frameMat.color.setHex(col); g.pmat.color.setHex(col);
  if (!quiet && was === false && good) {
    popup('FLIPPED!', 'good big', g.grp.position.x, 3.5, g.grp.position.z);
    Snd.good(); burst(g.grp.position.x, 2, g.grp.position.z, GATE_BLUE, 30, 7);
  }
}
function refreshBarrel(b) {
  const big = String(Math.max(0, Math.ceil(b.hp)));
  const small = b.kind === 'bots' ? '+' + b.gain + ' ROBOTS' : b.kind === 'rate' ? 'FIRE RATE UP' : 'POWER UP';
  if (big === b.shown) return;
  b.shown = big; drawLabel(b.lab, big, small, '#fff');
}
function refreshCage(c) {
  const big = String(Math.max(0, Math.ceil(c.hp)));
  if (big === c.shown) return;
  c.shown = big; drawLabel(c.lab, big, 'FREE +' + c.gain, '#ffe14d');
}

// ---------------- boss
const boss = { x: 0, z: 0, hp: 1, max: 1, phase: 0, alive: false, flash: 0, stompT: 0, minionT: 0, fall: 0, jump: 0 };

function newLevel() {
  L = genLevel(save.level);
  buildLevel();
  playerZ = 0; squadX = 0; targetX = 0; kills = 0; earned = 0; runCoins = 0;
  rateMul = 1; powMul = 1; fireAcc = 0; shake = 0; slowmo = 1; rage = 0; rageT = 0; warn.t = 0;
  applyTheme(save.level - 1);
  bullets.length = 0; parts.length = 0;
  for (const r of rings) { scene.remove(r.m); r.m.material.dispose(); }
  rings.length = 0;
  count = startCount();
  units.length = 0;
  for (let i = 0; i < Math.min(count, MAX_VIS); i++) units.push(newUnit(i, null));
  Object.assign(boss, { x: 0, z: L.endZ + 22, hp: L.bossHp, max: L.bossHp, alive: true, flash: 0, stompT: 0, minionT: 2, slamT: 1.5, hits: 0, fall: 0, jump: 0, phase: 0 });
  clearFx();
  $('buffs').innerHTML = '';
  $('bossbar').classList.add('hidden');
  $('bossHp').style.width = '100%';
}
function newUnit(i, from) {
  const [tx, tz] = slot(i);
  const u = { ox: tx, oz: tz, phase: R0() * TAU, s: i === 0 ? 1.0 : 0.68, rot: 0, look: 0, lookT: 0, lookAt: T + 1 + R0() * 6, side: R0() < 0.5 ? -1 : 1 };
  if (from) { u.ox = from[0] - squadX; u.oz = from[1] - playerZ; u.rot = Math.PI; }   // new robots arrive facing you, then turn round
  return u;
}
function setCount(c, from) {
  const before = count;
  count = clamp(Math.round(c), 0, MAX_COUNT);
  const want = Math.min(count, MAX_VIS);
  while (units.length < want) units.push(newUnit(units.length, from));
  while (units.length > want) {
    const u = units.pop();
    burst(squadX + u.ox, 0.7, playerZ + u.oz, 0x70dbcd, 6, 5);
  }
  if (count !== before) bumpBubble();
  if (count > before && before > 0 && (state === 'run' || state === 'boss')) cheerT = 0.6;
  if (count <= 0 && (state === 'run' || state === 'boss' || state === 'intro')) lose();
}

// ------------------------------------------------------------------ input
const keys = {};
let drag = null;
canvas.addEventListener('pointerdown', e => { Snd.init(); drag = { x: e.clientX, tx: targetX }; if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  const k = (ROAD_W * 1.25) / Math.min(VW, 700);
  targetX = drag.tx + (e.clientX - drag.x) * k;
});
const endDrag = () => { drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
window.addEventListener('keydown', e => { keys[e.key] = true; if (e.key.startsWith('Arrow')) e.preventDefault(); });
window.addEventListener('keyup', e => { keys[e.key] = false; });

// ------------------------------------------------------------------ DOM fx: popups, bubble, banner
const fxEl = $('fx');
const pops = [];
const _v = new THREE.Vector3();
function toScreen(x, y, z) {
  _v.set(x, y, z).project(camera);
  return [(_v.x * 0.5 + 0.5) * VW, (-_v.y * 0.5 + 0.5) * VH, _v.z < 1];
}
// Steve's face in the corner: he reacts to what happens and says a few words
const palEl = $('pal'), palSay = $('palSay'), palPup = $('palPup');
const SAY = {
  happy: ['Yay!', 'More me!', 'Woohoo!', 'Nice!', 'Hi, new me!'],
  ouch: ['Ouch!', 'Hey!', 'Yikes!', 'Not nice!', 'Ow ow ow!'],
  gold: ['Shiny!', 'Power up!', 'Ooh!'],
  mad: ['ROBO RAGE!'],
};
let palMood = '', palT = 0, sayT = 0, palQuiet = 0;
function pal(mood, text, time = 1.1) {
  palEl.classList.remove('happy', 'ouch', 'mad', 'sad');
  if (mood) palEl.classList.add(mood);
  palMood = mood; palT = time;
  if (text === undefined && SAY[mood] && palQuiet <= 0) text = SAY[mood][Math.floor(R0() * SAY[mood].length)];
  if (text) { palSay.textContent = text; palSay.classList.add('show'); sayT = Math.max(time, 1.1); palQuiet = 2.2; }
}
function updatePal(dt) {
  palQuiet -= dt;
  if (palT > 0) { palT -= dt; if (palT <= 0) { if (rageT > 0) pal('mad', '', rageT); else if (palMood !== 'sad') { palEl.classList.remove('happy', 'ouch', 'mad'); palMood = ''; } } }
  if (sayT > 0) { sayT -= dt; if (sayT <= 0) palSay.classList.remove('show'); }
  palEl.classList.toggle('blink', !palMood && (T % 2.9) < 0.12);
  const dx = clamp((targetX - squadX) * 3 + squadX * 0.5, -3.2, 3.2);
  palPup.setAttribute('transform', 'translate(' + dx.toFixed(1) + ',' + (state === 'boss' ? -2.5 : 0) + ')');
}
function popup(text, cls, x, y, z, life = 0.9) {
  if (cls && cls.includes('big')) { if (cls.includes('bad')) pal('ouch'); else if (cls.includes('good')) pal('happy'); else if (cls.includes('gold') && palQuiet <= 0) pal('happy', SAY.gold[Math.floor(R0() * 3)]); }
  if (pops.length > 26) { const old = pops.shift(); old.el.remove(); }
  const el = document.createElement('div'); el.className = 'pop ' + (cls || ''); el.textContent = text;
  fxEl.appendChild(el);
  pops.push({ el, x, y, z, t: 0, life });
}
function clearFx() { for (const p of pops) p.el.remove(); pops.length = 0; }
function updatePops(dt) {
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.t += dt;
    if (p.t > p.life) { p.el.remove(); pops.splice(i, 1); continue; }
    const [sx, sy, ok] = toScreen(p.x, p.y, p.z);
    const u = p.t / p.life;
    const sc = u < 0.15 ? 0.6 + u / 0.15 * 0.6 : 1.2 - Math.min(0.2, (u - 0.15));
    p.el.style.opacity = ok ? String(u > 0.7 ? (1 - u) / 0.3 : 1) : '0';
    p.el.style.transform = 'translate(-50%,-50%) translate(' + sx.toFixed(1) + 'px,' + (sy - u * 60).toFixed(1) + 'px) scale(' + sc.toFixed(2) + ')';
  }
}
const bubbleEl = $('bubble'), bCount = $('bCount');
function bumpBubble() { bubbleEl.classList.remove('bump'); void bubbleEl.offsetWidth; bubbleEl.classList.add('bump'); }
const bannerEl = $('banner');
let bannerT = 0;
function banner(text, red, time = 1.4) {
  bannerEl.textContent = text; bannerEl.classList.toggle('red', !!red); bannerEl.classList.add('show'); bannerT = time;
}
const hintEl = $('hint');
let hintT = 0;
function hint(text, time = 4) { hintEl.textContent = text; hintEl.classList.remove('hidden'); hintT = time; }

// ------------------------------------------------------------------ update
function fireRate() { return Math.min(40, 5 + count * 0.9) * rateMul * (rageT > 0 ? 1.8 : 1); }
function dps() { return (5 + count) * dmgUp() * powMul * (rageT > 0 ? 2 : 1); }

function update(dt) {
  T += dt; stateT += dt;
  const playing = state === 'run' || state === 'boss';

  // steering
  if (playing || state === 'intro') {
    if (AUTO) autopilot(dt);
    const kx = (keys.ArrowRight || keys.d || keys.D ? 1 : 0) - (keys.ArrowLeft || keys.a || keys.A ? 1 : 0);
    targetX += kx * 11 * dt;
    const lim = Math.max(0, HALF - blobRadius() * 0.75 - 0.25);
    const cl = clamp(targetX, -lim, lim);
    if (drag) drag.tx += cl - targetX;
    targetX = cl;
    squadX = damp(squadX, targetX, 14, dt);
  }
  if (state === 'intro' && stateT > 0.9) { state = 'run'; stateT = 0; }
  if (state === 'run') {
    playerZ += SPEED * dt;
    if (playerZ >= L.endZ) { playerZ = L.endZ; startBoss(); }
  }

  updateUnits(dt);
  if (playing) fire(dt);
  updateBullets(dt);
  updateEnemies(dt);
  if (state === 'run') { updateGates(); updateObstacles(); }
  updateCoinsAndSaws(dt);
  if (rageT > 0) { rageT -= dt; rage = Math.max(0, rageT / RAGE_TIME); }
  if (cheerT > 0) cheerT -= dt;
  updateProps(dt);
  updateBoss(dt);
  updateParticles(dt);

  if (state === 'win' && stateT > 2.4 && !resultShown) showResult(true);
  if (state === 'lose' && stateT > 1.6 && !resultShown) showResult(false);

  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) bannerEl.classList.remove('show'); }
  if (hintT > 0) { hintT -= dt; if (hintT <= 0) hintEl.classList.add('hidden'); }
}

function updateUnits(dt) {
  const facing = 0; // robots face +z; menu and win cameras sit in front, so they look right at you
  const moving = state === 'run' || state === 'intro' ? 1 : state === 'boss' ? 0.35 : 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const [tx, tz] = slot(i);
    u.ox = damp(u.ox, tx, 6, dt); u.oz = damp(u.oz, tz, 6, dt);
    u.phase += dt * (moving ? 13 : 3);
    u.rot = damp(u.rot, facing, 5, dt);
    // every few seconds a robot glances back over its shoulder at you
    if (state === 'run' || state === 'intro') {
      if (u.lookT > 0) u.lookT -= dt;
      else if (T > u.lookAt) { u.lookT = 0.9 + R0() * 0.5; u.lookAt = T + 2.5 + R0() * 6; u.side = R0() < 0.5 ? -1 : 1; }
    } else u.lookT = 0;
    u.look = damp(u.look, u.lookT > 0 ? u.side * 2.75 : 0, 10, dt);
  }
}

function fire(dt) {
  if (!units.length) return;
  const rate = fireRate();
  fireAcc += rate * dt;
  const dmg = dps() / rate;
  let shots = 0;
  while (fireAcc >= 1) {
    fireAcc -= 1;
    // favour front-row shooters so the stream looks dense up front
    const i = units.length < 4 ? Math.floor(R0() * units.length) : Math.floor(Math.pow(R0(), 1.4) * units.length);
    const u = units[i];
    if (bullets.length >= MAX_BUL) break;
    const x = squadX + u.ox + 0.47 * u.s, z = playerZ + u.oz + 0.8 * u.s, y = 0.76 * u.s;
    bullets.push({ x: x + (R0() - 0.5) * 0.06, y, z, z0: z, dmg });
    shots++;
  }
  if (shots) Snd.shot();
}

function updateBullets(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const pz = b.z;
    b.z += BULLET_SPEED * dt;
    if (b.z - b.z0 > BULLET_RANGE) { bullets.splice(i, 1); continue; }
    if (hitTest(b, pz)) bullets.splice(i, 1);
  }
}

function hitTest(b, pz) {
  const z0 = pz - 0.3, z1 = b.z + 0.3;
  let bestZ = Infinity, hit = null, type = '';
  for (const e of L.enemies) {
    if (!e.alive || e.z < z0 - 0.5 || e.z > z1 + 0.5) continue;
    if (Math.abs(e.x - b.x) < (e.type === 'B' ? 1.05 : 0.5) && e.z < bestZ) { bestZ = e.z; hit = e; type = 'e'; }
  }
  for (const c of L.barrels) {
    if (!c.alive || c.z < z0 - 0.9 || c.z > z1 + 0.9) continue;
    if (Math.abs(c.x - b.x) < 0.95 && c.z - 0.8 < bestZ) { bestZ = c.z - 0.8; hit = c; type = 'b'; }
  }
  for (const c of L.cages) {
    if (!c.alive || c.z < z0 - 1.5 || c.z > z1 + 1.5) continue;
    if (Math.abs(c.x - b.x) < 1.5 && c.z - 1.4 < bestZ) { bestZ = c.z - 1.4; hit = c; type = 'c'; }
  }
  for (const gp of L.gates) {
    if (gp.passed || gp.z < z0 || gp.z > z1) continue;
    for (const g of gp.sides) {
      if (g.op === 'x') continue;
      if (Math.abs(g.x - b.x) < HALF / 2 - 0.2 && gp.z < bestZ) { bestZ = gp.z; hit = g; type = 'g'; }
    }
  }
  if (boss.alive && state === 'boss' && boss.z - 2 < z1 && boss.z + 2 > z0 && Math.abs(boss.x - b.x) < 3 && boss.z - 2 < bestZ) { hit = boss; type = 'boss'; bestZ = boss.z - 2; }
  if (!hit) return false;
  const hz = Math.max(pz, Math.min(b.z, bestZ));
  if (type === 'e') {
    hit.hp -= b.dmg; hit.flash = 0.07;
    if (hit.hp <= 0) killEnemy(hit, true);
    else { burst(b.x, b.y + 0.4, hz, 0xffffff, 2, 3, 0.6); Snd.hit(); }
  } else if (type === 'b' || type === 'c') {
    hit.hp -= b.dmg; hit.flash = 0.06;
    burst(b.x, b.y + 0.5, hz, type === 'b' ? 0xffe14d : 0xcfd6ff, 1, 4, 0.6);
    Snd.tick();
    if (hit.hp <= 0) { if (type === 'b') breakBarrel(hit); else breakCage(hit); }
    else if (type === 'b') refreshBarrel(hit); else refreshCage(hit);
  } else if (type === 'g') {
    // each shot nudges the gate up; a full second of fire is worth about 5 + 15% of the squad
    hit.pts += (5 + count * 0.15) / fireRate();
    if (hit.pts >= 1) { const k = Math.floor(hit.pts); hit.pts -= k; hit.v += k; refreshGate(hit); }
    burst(b.x, 1.1, hz - 0.1, hit.v > 0 ? 0x7fc4ff : 0xff8a95, 1, 3, 0.5);
    Snd.tick();
  } else if (type === 'boss') {
    boss.hp -= b.dmg; boss.hits = (boss.hits || 0) + 1;
    if (boss.hits % 4 === 0) boss.flash = 0.05;
    burst(b.x, 1.5 + R0() * 4, boss.z - 1.8, 0xffe0ff, 2, 4, 0.7);
    Snd.hit();
    if (boss.hp <= 0) killBoss();
  }
  return true;
}

function killEnemy(e, shot) {
  if (!e.alive) return;
  e.alive = false; kills++;
  const big = e.type === 'B';
  burst(e.x, 0.8, e.z, big ? 0x8a1030 : 0xff4d61, big ? 40 : 12, big ? 9 : 6, big ? 1.5 : 1);
  burst(e.x, 1.2, e.z, 0xffe14d, 3, 4, 0.7);
  if (e.type === 'x') explode(e.x, e.z);
  if (big) {
    ring(e.x, e.z, 0xff4d61, 6); Snd.boom(); shake = Math.max(shake, 0.4);
    if (shot) { runCoins += 3; popup('+3', 'gold', e.x, 2.6, e.z, 0.8); }
  }
  if (shot) {
    Snd.pop();
    if (kills % 6 === 0) { runCoins++; popup('+1', 'gold small', e.x, 2, e.z, 0.6); }
    addRage(big ? 4 : 1);
  }
}
// a bomb bot goes off: everything near it goes too (other bombs chain)
function explode(x, z) {
  burst(x, 1, z, 0xff9a3d, 36, 10, 1.3); burst(x, 1, z, 0xffe14d, 16, 7);
  ring(x, z, 0xffb347, 7); Snd.boom(); shake = Math.max(shake, 0.45);
  for (const o of L.enemies) {
    if (!o.alive || Math.hypot(o.x - x, o.z - z) > 2.8) continue;
    if (o.type === 'B') { o.hp -= o.max * 0.5; o.flash = 0.1; if (o.hp <= 0) killEnemy(o, true); } else killEnemy(o, true);
  }
}
// kills fill the rage meter; a full meter doubles the squad's fire for a few seconds
function addRage(k) {
  if (rageT > 0 || !(state === 'run' || state === 'boss')) return;
  rage += k / (14 + L.n * 2);
  if (rage >= 1) { rage = 1; rageT = RAGE_TIME; banner('ROBO RAGE!', false, 1.1); Snd.rage(); shake = Math.max(shake, 0.3); palQuiet = 0; pal('mad', 'ROBO RAGE!', RAGE_TIME); }
}

function updateEnemies(dt) {
  if (!L) return;
  const r = blobRadius();
  const live = state === 'run' || state === 'boss';
  for (const e of L.enemies) {
    if (!e.alive) continue;
    e.flash -= dt;
    if (!e.active && live && e.z - playerZ < 24) {
      e.active = true;
      // a much bigger army than expected meets tougher bots
      if (e.est) { e.hp *= clamp(count / e.est, 1, 2.5); e.max = e.hp; }
    }
    if (!e.active || !live) { e.phase += dt * 2; continue; }
    e.phase += dt * 12;
    e.z -= ENEMY_SPEED * dt * (state === 'boss' ? 1.2 : 1) * (e.type === 'B' ? 0.7 : 1);
    const dx = squadX - e.x;
    e.x += clamp(dx, -1, 1) * 1.7 * dt;
    // contact with the squad: one robot each
    if (e.z - playerZ < r * 0.85 + 0.4 && e.z - playerZ > -r - 1 && Math.abs(dx) < r + 0.45) {
      const big = Math.ceil(count * 0.008);   // big armies lose more per hit
      const lost = e.type === 'B' ? (5 + L.n) * big : e.type === 'x' ? (3 + Math.floor(L.n / 2)) * big : big;
      killEnemy(e, false);
      if (lost > 1) popup('−' + Math.min(lost, count), 'bad big', squadX, 3, playerZ + 1);
      Snd.ouch(); shake = Math.max(shake, lost > 1 ? 0.5 : 0.18);
      setCount(count - lost);
      if (state === 'lose') return;
      continue;
    }
    if (e.z < playerZ - 6) e.alive = false;
  }
}

function updateGates() {
  for (const gp of L.gates) {
    if (gp.passed || playerZ < gp.z) continue;
    gp.passed = true;
    const g = squadX < 0 ? gp.sides[0] : gp.sides[1];
    const o = gp.sides[0] === g ? gp.sides[1] : gp.sides[0];
    const before = count;
    const after = g.op === 'x' ? count * g.v : count + g.v;
    g.grp.visible = false;
    o.fade = 1;
    setCount(after, [g.x, gp.z]);
    const diff = count - before;
    if (diff >= 0) { Snd.good(); popup((g.op === 'x' ? '×' + g.v : '+' + diff), 'good big', squadX, 2.8, playerZ + 1); burst(g.x, 1.5, gp.z, GATE_BLUE, 26, 6); ring(squadX, playerZ, 0x6fffd2, 5); }
    else { Snd.bad(); popup('−' + (-diff), 'bad big', squadX, 2.8, playerZ + 1); burst(g.x, 1.5, gp.z, GATE_RED, 26, 6); shake = Math.max(shake, 0.35); }
  }
}

function updateObstacles() {
  const r = blobRadius();
  for (const b of L.barrels) {
    if (!b.alive || playerZ < b.z - 0.6) continue;
    if (Math.abs(b.x - squadX) < r * 0.8 + 0.85) {
      // ran into a full barrel: it blows up on the squad
      b.alive = false; b.grp.visible = false;
      const lost = Math.min(count, 2 + Math.ceil(L.n * 0.8));
      burst(b.x, 1, b.z, 0xff9a3d, 40, 9); ring(b.x, b.z, 0xff9a3d, 7);
      Snd.boom(); shake = 0.6;
      popup('BOOM −' + lost, 'bad big', squadX, 3, playerZ + 1);
      setCount(count - lost);
    } else if (playerZ > b.z + 2) { b.alive = false; b.grp.visible = false; }
  }
  for (const c of L.cages) if (c.alive && playerZ > c.z + 3) { c.alive = false; c.grp.visible = false; }
}

function updateCoinsAndSaws(dt) {
  if (!L) return;
  const r = blobRadius();
  for (const s of L.saws) s.x = Math.sin(T * s.sp + s.ph) * s.amp;
  if (state !== 'run') return;
  for (const c of L.coins) {
    if (!c.alive) continue;
    const dz = c.z - playerZ;
    if (dz < -3) { c.alive = false; continue; }
    if (dz < r * 0.9 + 0.3 && Math.abs(c.x - squadX) < r * 0.9 + 0.5) {
      c.alive = false; runCoins++; Snd.ctick(); burst(c.x, 1, c.z, 0xffd84a, 5, 4, 0.6);
    }
  }
  for (const s of L.saws) {
    if (Math.abs(s.z - playerZ) > r * 0.8 + 0.4 || Math.abs(s.x - squadX) > r * 0.75 + 1.0) continue;
    s.hitT -= dt;
    if (s.hitT > 0) continue;
    s.hitT = 0.1;
    if (!s.said) { s.said = true; popup('SAW!', 'bad big', squadX, 3, playerZ + 1); }
    Snd.saw(); shake = Math.max(shake, 0.3);
    burst(s.x, 0.8, s.z, 0x70dbcd, 8, 6);
    setCount(count - Math.max(1, Math.ceil(count * 0.05)));
    if (state !== 'run') return;
  }
}

function breakBarrel(b) {
  b.alive = false; b.grp.visible = false;
  const col = b.kind === 'bots' ? 0x2fd3c0 : b.kind === 'rate' ? 0xffc43d : 0xff5fd8;
  burst(b.x, 1, b.z, col, 40, 9); burst(b.x, 1, b.z, 0xffffff, 14, 6);
  ring(b.x, b.z, col, 7);
  Snd.boom(); Snd.power(); shake = Math.max(shake, 0.3);
  if (b.kind === 'bots') { setCount(count + b.gain, [b.x, b.z]); popup('+' + b.gain + ' ROBOTS', 'good big', b.x, 3, b.z); }
  else if (b.kind === 'rate') { rateMul *= 1.3; popup('FIRE RATE UP!', 'gold big', b.x, 3, b.z); showBuffs(); }
  else { powMul *= 1.35; popup('POWER UP!', 'gold big', b.x, 3, b.z); showBuffs(); }
}
function showBuffs() {
  const el = $('buffs');
  el.innerHTML = '';
  if (rateMul > 1.01) el.insertAdjacentHTML('beforeend', '<div class="buff rate">FIRE RATE ×' + rateMul.toFixed(1) + '</div>');
  if (powMul > 1.01) el.insertAdjacentHTML('beforeend', '<div class="buff pow">POWER ×' + powMul.toFixed(1) + '</div>');
}
function breakCage(c) {
  c.alive = false;
  burst(c.x, 1.4, c.z, 0x9aa6c4, 36, 8); burst(c.x, 2, c.z, 0xffe14d, 16, 6);
  ring(c.x, c.z, 0x70dbcd, 6);
  Snd.free(); shake = Math.max(shake, 0.25);
  c.grp.visible = false;
  popup('FREED +' + c.gain + '!', 'good big', c.x, 3.2, c.z);
  setCount(count + c.gain, [c.x, c.z]);
}
function updateProps(dt) {
  if (!L) return;
  for (const c of L.cages) for (const a of c.allies) a.ph += dt * 6;
  for (const g of L.gates) for (const s of g.sides) {
    if (s.fade > 0) { s.fade -= dt * 3; s.grp.scale.setScalar(Math.max(0.01, s.fade)); if (s.fade <= 0) s.grp.visible = false; }
  }
  for (const b of L.barrels) if (b.alive) { b.flash -= dt; b.mat.emissive.setHex(b.flash > 0 ? 0x666666 : 0x000000); }
  for (const c of L.cages) if (c.alive) { c.flash -= dt; c.mat.emissive.setHex(c.flash > 0 ? 0x555555 : 0x000000); }
}

// ---------------- boss
function startBoss() {
  state = 'boss'; stateT = 0;
  // a big army still gets a proper fight (at least ~4 seconds of full fire)
  const minHp = Math.round(dps() / (rageT > 0 ? 2 : 1) * 7.5);
  if (boss.max < minHp) { boss.max = boss.hp = minHp; }
  banner('BOSS FIGHT!', true, 1.6); palQuiet = 0; pal('ouch', 'He is HUGE!', 1.4);
  $('bossbar').classList.remove('hidden');
  boss.x = squadX * 0.5;
  Snd.stomp(); shake = 0.4;
}
function updateBoss(dt) {
  if (!boss.alive) {
    if (boss.fall > 0 && boss.fall < 1) boss.fall = Math.min(1, boss.fall + dt * 4);
    return;
  }
  boss.flash -= dt;
  if (state !== 'boss') { boss.phase += dt * 2; return; }
  const r = blobRadius();
  const stopZ = playerZ + r + 4.6;
  const speed = 2.6 + L.n * 0.08;
  boss.x = damp(boss.x, squadX * 0.6, 1.2, dt);
  if (boss.z > stopZ) {
    const before = boss.phase;
    boss.z = Math.max(stopZ, boss.z - speed * dt);
    boss.phase += dt * 5;
    if (Math.floor(boss.phase / Math.PI) !== Math.floor(before / Math.PI)) { Snd.stomp(); shake = Math.max(shake, 0.25); }
  } else {
    boss.stompT += dt;
    boss.jump = Math.max(0, Math.sin(Math.min(1, boss.stompT / 1.1) * Math.PI)) * 1.6;
    if (boss.stompT >= 1.1) {
      boss.stompT = 0;
      const lost = Math.max(2, Math.ceil(count * 0.12));
      Snd.stomp(); shake = 0.8;
      ring(boss.x, boss.z - 1, 0xff2d55, 9);
      burst(squadX, 0.5, playerZ, 0x70dbcd, 20, 7);
      popup('STOMP −' + Math.min(lost, count), 'bad big', squadX, 3, playerZ + 1);
      setCount(count - lost);
      if (state !== 'boss') return;
    }
  }
  // lightning slam: a red warning covers the half of the road you are standing on; get out before it lands
  if (warn.t > 0) {
    warn.t -= dt;
    if (warn.t <= 0) { slamLand(); if (state !== 'boss') return; }
  } else {
    boss.slamT -= dt;
    if (boss.slamT <= 0) { boss.slamT = Math.max(1.6, 2.6 - L.n * 0.06); warn.side = squadX >= 0 ? 1 : -1; warn.t = 1.0; Snd.bad(); }
  }
  // the boss throws minions at you from level 3
  if (L.minions) {
    boss.minionT -= dt;
    if (boss.minionT <= 0 && boss.z - playerZ > 7) {
      boss.minionT = 3.2;
      const n = 3 + Math.floor(L.n / 2);
      for (let i = 0; i < n; i++) L.enemies.push({ x: clamp(boss.x + (i - (n - 1) / 2) * 0.9, -HALF + 0.5, HALF - 0.5), z: boss.z - 2, hp: 1 + L.n * 0.2, max: 1, phase: R0() * TAU, active: true, alive: true, flash: 0 });
    }
  }
  $('bossHp').style.width = (100 * Math.max(0, boss.hp) / boss.max).toFixed(1) + '%';
}
function slamLand() {
  const x = warn.side * HALF / 2;
  for (let i = 0; i < 5; i++) burst(x + (R0() - 0.5) * 3, 0.5, playerZ - 3 + i * 2, 0xff2d55, 14, 9, 1.2);
  ring(x, playerZ, 0xff2d55, 8); Snd.zap(); shake = Math.max(shake, 0.7);
  if (squadX * warn.side > -0.25) {
    const lost = Math.max(3, Math.ceil(count * 0.15));
    popup('ZAPPED −' + Math.min(lost, count), 'bad big', squadX, 3, playerZ + 1);
    setCount(count - lost);
  } else { palQuiet = 0; popup('DODGED!', 'good big', squadX, 3, playerZ + 1); pal('happy', 'Missed me!'); addRage(3); }
}
function killBoss() {
  boss.alive = false; boss.fall = 0.01; warn.t = 0;
  for (const e of L.enemies) if (e.alive) killEnemy(e, false);
  burst(boss.x, 3, boss.z, 0x9b4dff, 80, 12, 1.6);
  burst(boss.x, 3, boss.z, 0xffe14d, 50, 10, 1.2);
  burst(boss.x, 3, boss.z, 0xffffff, 30, 8);
  ring(boss.x, boss.z, 0xffe14d, 12); ring(boss.x, boss.z, 0xff2d55, 8);
  Snd.bigboom(); shake = 1.2; slowmo = 0.25;
  $('bossbar').classList.add('hidden');
  win();
}

function updateParticles(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t += dt;
    if (p.t > p.life) { parts.splice(i, 1); continue; }
    p.vy -= 22 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.1) { p.y = 0.1; p.vy *= -0.35; p.vx *= 0.7; p.vz *= 0.7; }
    p.r += dt * 8;
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.t += dt;
    const u = r.t / 0.5;
    if (u >= 1) { scene.remove(r.m); r.m.material.dispose(); rings.splice(i, 1); continue; }
    r.m.scale.setScalar(0.5 + u * r.size); r.m.material.opacity = 0.9 * (1 - u);
  }
}

// ---------------- autopilot (testing): pick the better gate, else aim at the nearest target
function autopilot(dt) {
  let tx = null;
  for (const gp of L.gates) {
    if (gp.passed || gp.z < playerZ) continue;
    if (gp.z - playerZ > 22) break;
    const val = g => g.op === 'x' ? count * g.v : count + g.v;
    tx = (val(gp.sides[0]) >= val(gp.sides[1]) ? gp.sides[0] : gp.sides[1]).x;
    break;
  }
  if (tx === null) {
    let bz = Infinity;
    for (const c of L.cages) if (c.alive && c.z > playerZ && c.z < bz) { bz = c.z; tx = c.x; }
    for (const b of L.barrels) if (b.alive && b.z > playerZ + 3 && b.z < bz) { bz = b.z; tx = b.x; }
    let ex = 0, en = 0;
    for (const e of L.enemies) if (e.alive && e.active && e.z - playerZ < 20) { ex += e.x; en++; }
    if (en > 3) tx = ex / en;
    if (state === 'boss') tx = boss.x;
  }
  // roll past saws on the side they are not on, and step out of the boss's slam
  for (const sw of L.saws) {
    const dz = sw.z - playerZ;
    if (dz > -1 && dz < 11) tx = Math.sin((T + Math.max(0, dz) / SPEED) * sw.sp + sw.ph) * sw.amp > 0 ? -HALF : HALF;
  }
  if (state === 'boss' && warn.t > 0) tx = -warn.side * 2.4;
  // dodge a full barrel that is about to hit
  for (const b of L.barrels) if (b.alive && b.z - playerZ < 4 && b.z > playerZ && Math.abs(b.x - targetX) < 2.2) tx = b.x > 0 ? -HALF : HALF;
  if (tx !== null) targetX = damp(targetX, tx, 7, dt);
}

// ------------------------------------------------------------------ win / lose
function win() {
  state = 'win'; stateT = 0; resultShown = false;
  const base = 20 + save.level * 5 + Math.min(60, count / 8);
  earned = Math.round((base + runCoins) * coinMul());
  save.coins += earned; save.level += 1; persist();
  Snd.musicOff(); setTimeout(() => Snd.win(), 350);
  banner('VICTORY!', false, 2.2); palQuiet = 0; pal('happy', 'We did it!', 3);
}
function lose() {
  state = 'lose'; stateT = 0; resultShown = false; warn.t = 0; rageT = 0; rage = 0;
  earned = Math.round(runCoins * coinMul());
  save.coins += earned; persist();
  Snd.musicOff(); Snd.lose();
  banner('GLITCHED!', true, 1.6); palQuiet = 0; pal('sad', 'Noooo...', 3);
  $('bossbar').classList.add('hidden');
}

// ------------------------------------------------------------------ camera + render
const camPos = new THREE.Vector3(0, 4, 8), camLook = new THREE.Vector3(0, 1, 0);
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3();
function updateCamera(rdt) {
  const k = CAMK;
  if (state === 'win') {
    // swoop up and over the army to look back at their faces while they cheer
    const d = 7 + Math.min(5, blobRadius() * 1.4);
    _cp.set(squadX, 4 + d * 0.75, playerZ + d);
    _cl.set(squadX, 0.3, playerZ);
  } else if (state === 'menu') {
    const a = Math.sin(T * 0.35) * 0.45;
    const d = (ASPECT < 1 ? 6.2 : 5.4) + Math.min(4, blobRadius() * 1.2);
    _cp.set(squadX + Math.sin(a) * d, 1.6 + d * 0.22, playerZ + Math.cos(a) * d);
    _cl.set(squadX, ASPECT < 1 ? -1.9 - d * 0.08 : -1.2 - d * 0.1, playerZ);
  } else if (state === 'boss' || state === 'lose') {
    _cp.set(squadX * 0.35, 10.5 * k, playerZ - 10.5 * k);
    _cl.set(squadX * 0.2, ASPECT < 1 ? 1.2 : 2.8, playerZ + (ASPECT < 1 ? 12 : 11));
  } else {
    _cp.set(squadX * 0.5, 8.2 * k, playerZ - 9 * k);
    _cl.set(squadX * 0.35, 0.6, playerZ + (ASPECT < 1 ? 13 : 10));
  }
  const spd = state === 'intro' ? 3.2 : state === 'menu' ? 2 : 4;
  camPos.x = damp(camPos.x, _cp.x, spd, rdt); camPos.y = damp(camPos.y, _cp.y, spd, rdt); camPos.z = damp(camPos.z, _cp.z, spd * 1.5, rdt);
  camLook.x = damp(camLook.x, _cl.x, spd * 1.5, rdt); camLook.y = damp(camLook.y, _cl.y, spd, rdt); camLook.z = damp(camLook.z, _cl.z, spd * 1.5, rdt);
  shake = Math.max(0, shake - rdt * 2.2);
  const s = shake * shake * 0.6;
  camera.position.set(camPos.x + (R0() - 0.5) * s, camPos.y + (R0() - 0.5) * s, camPos.z);
  camera.lookAt(camLook);
  sun.position.set(camLook.x - 8, 22, playerZ - 4);
  sun.target.position.set(camLook.x, 0, playerZ + 8);
}

function render(dt) {
  // robots
  steveBots.begin();
  const mov = state === 'run' || state === 'intro' ? 1 : state === 'boss' ? 0.35 : state === 'menu' ? 0.25 : 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    let y = 0;
    if (state === 'win') y = Math.max(0, Math.sin(T * 9 + i * 0.7)) * 0.7;
    if (state === 'menu') y = Math.max(0, Math.sin(T * 4 + i * 0.9)) * 0.16;
    let rot = u.rot, look = u.look;
    if (cheerT > 0) {                      // staggered spin-hop
      const c = clamp((0.6 - cheerT) / 0.45 - (i % 7) * 0.035, 0, 1);
      if (c > 0 && c < 1) { rot += c * TAU; y += Math.sin(c * Math.PI) * 0.75 * u.s; }
    }
    if (state === 'menu') look = Math.sin(T * 1.3 + i * 1.7) * 0.35;
    steveBots.push(squadX + u.ox, y, playerZ + u.oz, rot, u.s, u.phase, 0, mov, null, ((T + i * 0.37) % 3.1) < 0.13 ? 1 : 0, look);
  }
  if (L) {
    for (const c of L.cages) {
      if (!c.alive || c.z - playerZ > 90) continue;
      for (const a of c.allies) {
        const hop = Math.max(0, Math.sin(a.ph)) * 0.25;
        steveBots.push(c.x + a.ox, 0.3 + hop, c.z + a.oz, Math.PI + Math.sin(a.ph * 0.5) * 0.4, 0.5, a.ph, 0, 0.6, null, ((T + a.ph) % 2.7) < 0.13 ? 1 : 0);
      }
    }
  }
  steveBots.end();

  badBots.begin();
  if (L) for (const e of L.enemies) {
    if (!e.alive || e.z - playerZ > 95) continue;
    const big = e.type === 'B';
    badBots.push(e.x, 0, e.z, Math.PI, big ? 1.35 : 0.6, e.phase, e.flash, e.active ? 1 : 0.2,
      big ? COL_BRUTE : e.type === 'x' ? (Math.sin(T * 14 + e.phase) > 0 ? COL_BOMB1 : COL_BOMB2) : null);
  }
  badBots.end();

  bossBots.begin();
  if (L && (boss.alive || boss.fall < 1) && boss.z - playerZ < 120) {
    const s = 4.5 + Math.min(1.3, L.n * 0.1);
    const sink = boss.fall > 0 ? boss.fall * boss.fall * 9 : 0;
    bossBots.push(boss.x, boss.jump - sink, boss.z, Math.PI, s * (1 - boss.fall) + 0.001, boss.phase, boss.flash, state === 'boss' ? 1 : 0.3);
  }
  bossBots.end();

  // coins, saws, slam warning
  let cn = 0;
  if (L) {
    for (const c of L.coins) {
      if (!c.alive || c.z - playerZ > 90 || cn >= MAX_COIN) continue;
      _q.setFromAxisAngle(UP, T * 4 + c.z);
      _m.compose(_p.set(c.x, 0.75 + Math.sin(T * 5 + c.z) * 0.1, c.z), _q, _s.set(1, 1, 1));
      coinMesh.setMatrixAt(cn++, _m);
    }
    for (const sw of L.saws) if (sw.mesh) { sw.mesh.position.x = sw.x; sw.mesh.rotation.z = -T * 9; }
  }
  coinMesh.count = cn; coinMesh.instanceMatrix.needsUpdate = true;
  warnMesh.visible = warn.t > 0;
  if (warn.t > 0) {
    warnMesh.position.set(warn.side * HALF / 2, 0.07, playerZ + 1.5);
    warnMesh.material.opacity = 0.3 + 0.3 * Math.abs(Math.sin(T * (warn.t < 0.4 ? 30 : 14)));
  }
  const hot = rageT > 0;
  bulletCore.material.color.setHex(hot ? 0xfff0b0 : 0xbffcff);
  bulletGlow.material.color.setHex(hot ? 0xff7a1a : 0x00c8ff);
  rageEl.classList.toggle('on', hot);
  rageFill.style.height = (rage * 100).toFixed(0) + '%';

  // bullets
  let n = 0;
  for (const b of bullets) {
    _m.makeTranslation(b.x, b.y, b.z);
    bulletCore.setMatrixAt(n, _m); bulletGlow.setMatrixAt(n, _m); n++;
  }
  bulletCore.count = bulletGlow.count = n;
  bulletCore.instanceMatrix.needsUpdate = bulletGlow.instanceMatrix.needsUpdate = true;

  // particles
  n = 0;
  for (const p of parts) {
    const u = 1 - p.t / p.life;
    _q.setFromAxisAngle(DIAG, p.r);
    _m.compose(_p.set(p.x, p.y, p.z), _q, _s.setScalar(p.s * (0.3 + u * 0.7)));
    partMesh.setMatrixAt(n, _m); partMesh.setColorAt(n, p.c); n++;
  }
  partMesh.count = n;
  partMesh.instanceMatrix.needsUpdate = true;
  partMesh.instanceColor.needsUpdate = true;

  water.tex.offset.x = Math.sin(T * 0.3) * 0.05;
  water.tex.offset.y = T * 0.02;

  if (!window.__norender) renderer.render(scene, camera);

  // DOM overlays
  updatePops(dt); updatePal(dt);
  const showBubble = units.length > 0 && state !== 'menu' && state !== 'lose';
  bubbleEl.classList.toggle('hidden', !showBubble);
  if (showBubble) {
    const [sx, sy] = toScreen(squadX, 2.2 + Math.min(1.5, blobRadius() * 0.25), playerZ + 0.3);
    bCount.textContent = fmt(count);
    bubbleEl.style.transform = 'translate(-50%,-100%) translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px)';
  }
  if (L && state !== 'menu') {
    $('hProg').style.width = (100 * clamp(playerZ / L.endZ, 0, 1)).toFixed(1) + '%';
    $('hCoins').textContent = save.coins + (state === 'win' || state === 'lose' ? 0 : runCoins);
  }
}

// ------------------------------------------------------------------ menus
const UPS = [
  { k: 'squad', ic: '\u{1F916}', nm: 'START SQUAD', lv: n => (1 + n * 2) + (n ? ' robots' : ' robot'), cost: n => Math.round(25 * Math.pow(1.6, n)) },
  { k: 'laser', ic: '⚡', nm: 'LASER POWER', lv: n => '+' + (n * 25) + '% damage', cost: n => Math.round(30 * Math.pow(1.6, n)) },
  { k: 'coin', ic: '\u{1FA99}', nm: 'COIN BONUS', lv: n => '+' + (n * 20) + '% coins', cost: n => Math.round(40 * Math.pow(1.7, n)) },
];
function refreshMenu() {
  $('mLevel').textContent = save.level;
  $('mCoins').textContent = save.coins;
  const shop = $('shop');
  shop.innerHTML = '';
  for (const u of UPS) {
    const n = save.up[u.k], c = u.cost(n);
    const b = document.createElement('button');
    b.className = 'up' + (save.coins < c ? ' cant' : '');
    b.innerHTML = '<span class="ic">' + u.ic + '</span><span class="nm">' + u.nm + '</span><span class="lv">' + u.lv(n) + '</span><span class="cost"><i class="coin"></i> ' + c + '</span>';
    b.addEventListener('click', () => {
      Snd.init();
      if (save.coins < c) { Snd.bad(); return; }
      save.coins -= c; save.up[u.k] += 1; persist(); Snd.coin();
      refreshMenu();
      if (state === 'menu') newLevel();
    });
    shop.appendChild(b);
  }
}
function showMenu() {
  state = 'menu'; stateT = 0;
  $('result').classList.add('hidden');
  $('hud').classList.add('hidden'); palEl.classList.add('hidden');
  $('menu').classList.remove('hidden');
  newLevel();
  refreshMenu();
}
function startGame() {
  Snd.init(); Snd.click();
  $('menu').classList.add('hidden');
  $('result').classList.add('hidden');
  newLevel();
  $('hud').classList.remove('hidden'); palEl.classList.remove('hidden'); palQuiet = 0; pal('happy', "Let's go!", 1.2);
  $('hLevel').textContent = 'LEVEL ' + save.level;
  state = 'intro'; stateT = 0; resultShown = false;
  banner('LEVEL ' + save.level, false, 1.1);
  if (save.level <= 2) hint('Steer to aim. Grab coins, dodge saws, shoot red gates until they turn blue!', 5);
  Snd.musicOn();
}
function showResult(won) {
  resultShown = true;
  $('rTitle').textContent = won ? 'LEVEL CLEAR!' : 'STEVE GOT GLITCHED!';
  $('rSub').textContent = won ? 'Your army smashed the Glitch Boss with ' + fmt(count) + ' robots left.' : 'Shoot the red gates to flip them, break cages for more robots, and buy upgrades.';
  $('rCoins').textContent = earned;
  $('rNext').textContent = won ? 'NEXT LEVEL' : 'TRY AGAIN';
  $('hud').classList.add('hidden'); palEl.classList.add('hidden');
  $('result').classList.remove('hidden');
  if (earned > 0) Snd.coin();
  if (AUTO) setTimeout(startGame, 1500);
}
$('play').addEventListener('click', startGame);
$('rNext').addEventListener('click', startGame);
$('rShop').addEventListener('click', () => { Snd.click(); showMenu(); });
const muteBtn = $('mute');
const setMuteIcon = () => { muteBtn.innerHTML = save.muted ? '&#128263;' : '&#128266;'; };
setMuteIcon();
muteBtn.addEventListener('click', () => { Snd.init(); save.muted = !save.muted; Snd.setMuted(save.muted); persist(); setMuteIcon(); });

// ------------------------------------------------------------------ loop
showMenu();
if (AUTO) setTimeout(startGame, 600);
let last = performance.now(), fps = 60;
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (rdt > 0) fps = lerp(fps, 1 / rdt, 0.05);
  slowmo = damp(slowmo, 1, 1.5, rdt);
  const dt = rdt * slowmo;
  update(dt);
  updateCamera(rdt);
  render(rdt);
}
requestAnimationFrame(frame);
window.__game = {
  get state() { return state; }, get count() { return count; }, get level() { return save.level; }, get z() { return playerZ; },
  get endZ() { return L && L.endZ; }, get kills() { return kills; }, get bossHp() { return boss.hp; }, get fps() { return Math.round(fps); }, get rage() { return rage; }, get coins() { return runCoins; },
};
