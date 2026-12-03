// Steve's Robot Rush: a 3D squad shooter-runner starring Steve.
// Plain ES module + three.js (vendored). Everything is built in code: no models, images or audio files.
// Add ?auto to the address for an autopilot that plays by itself (used for testing).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';

const TAU = Math.PI * 2;
const ROAD_W = 9, HALF = ROAD_W / 2;
const SPEED = 8, BULLET_SPEED = 44, BULLET_RANGE = 27;
const MAX_VIS = 70, MAX_COUNT = 9999, MAX_BAD = 170;
const ENEMY_SPEED = 3.4;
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
const G = {
  head: new RoundedBoxGeometry(0.92, 0.7, 0.74, 3, 0.2),
  body: new RoundedBoxGeometry(0.64, 0.52, 0.48, 2, 0.15),
  visor: new RoundedBoxGeometry(0.74, 0.36, 0.12, 2, 0.06),
  eye: new THREE.SphereGeometry(0.09, 10, 8),
  pupil: new THREE.SphereGeometry(0.05, 8, 6),
  leg: new RoundedBoxGeometry(0.21, 0.44, 0.23, 1, 0.07),
  arm: new RoundedBoxGeometry(0.15, 0.15, 0.46, 1, 0.05),
  gun: new THREE.BoxGeometry(0.15, 0.17, 0.62),
  tip: new THREE.BoxGeometry(0.12, 0.12, 0.1),
  stick: new THREE.CylinderGeometry(0.026, 0.026, 0.26, 6),
  ball: new THREE.SphereGeometry(0.08, 10, 8),
  brow: new THREE.BoxGeometry(0.24, 0.06, 0.06),
  horn: new THREE.ConeGeometry(0.11, 0.38, 8),
};
const PAL_STEVE = { head: 0x70dbcd, body: 0x52c4b6, leg: 0x3a9e98, visor: 0xf7963e, eye: 0xffffff, pupil: 0x163c44, ball: 0xffb347, arm: 0x52c4b6 };
const PAL_BAD = { head: 0xff4d61, body: 0xd93a52, leg: 0x9e2a40, visor: 0x2a1740, eye: 0xffe14d, pupil: 0x3a0010, ball: 0xffe14d, arm: 0xd93a52 };
const PAL_BOSS = { head: 0x9b4dff, body: 0x7a35d6, leg: 0x4f2391, visor: 0x14081f, eye: 0xff2d55, pupil: 0x2a0010, ball: 0xff2d55, arm: 0x7a35d6 };

const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _l = new THREE.Matrix4(), _r = new THREE.Matrix4();
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), DIAG = new THREE.Vector3(1, 1, 0).normalize();
const WHITE = new THREE.Color(1, 1, 1);
const _flashC = new THREE.Color();

class Bots {
  constructor(pal, max, kind) {
    this.max = max; this.n = 0; this.kind = kind; this.parts = [];
    const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const add = (geo, color, locals, o = {}) => {
      const mat = o.basic ? new THREE.MeshBasicMaterial({ color: o.tint ? 0xffffff : color }) : std(o.tint ? 0xffffff : color, o.glow ? { emissive: color, emissiveIntensity: o.glow } : {});
      const mesh = new THREE.InstancedMesh(geo, mat, max * locals.length);
      mesh.castShadow = !!o.shadow; mesh.frustumCulled = false; mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (o.tint) { mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * locals.length * 3), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
      scene.add(mesh);
      this.parts.push({ mesh, locals, swing: o.swing || 0, base: new THREE.Color(color), tint: !!o.tint });
    };
    // legs: locals are the side (-1 / 1) and get a swing rotation each frame
    add(G.leg, pal.leg, [-1, 1], { swing: 1, shadow: true });
    add(G.body, pal.body, [T(0, 0.66, 0)], { tint: true, shadow: true });
    add(G.head, pal.head, [T(0, 1.22, 0)], { tint: true, shadow: true });
    add(G.visor, pal.visor, [T(0, 1.22, 0.34)], { glow: kind === 'steve' ? 0.35 : 0 });
    add(G.eye, pal.eye, [T(-0.17, 1.24, 0.4), T(0.17, 1.24, 0.4)], { basic: true });
    add(G.pupil, pal.pupil, [T(-0.17, 1.23, 0.48), T(0.17, 1.23, 0.48)], { basic: true });
    add(G.stick, 0x444a5a, [T(0, 1.68, 0)]);
    add(G.ball, pal.ball, [T(0, 1.83, 0)], { basic: kind !== 'steve' });
    if (kind === 'steve') {
      add(G.gun, 0x2b2f3d, [T(0.4, 0.74, 0.3)], { shadow: true });
      add(G.tip, 0x7ffcff, [T(0.4, 0.74, 0.64)], { basic: true });
      add(G.arm, pal.arm, [T(-0.4, 0.74, 0.16)]);
    } else {
      add(G.arm, pal.arm, [-1, 1], { swing: 2 });
      const br = s => new THREE.Matrix4().makeTranslation(s * 0.17, 1.42, 0.4).multiply(new THREE.Matrix4().makeRotationZ(s * -0.45));
      add(G.brow, 0x1a0a14, [br(-1), br(1)]);
      if (kind === 'boss') {
        const hr = s => new THREE.Matrix4().makeTranslation(s * 0.36, 1.66, 0).multiply(new THREE.Matrix4().makeRotationZ(s * -0.5));
        add(G.horn, 0xffd84a, [hr(-1), hr(1)]);
      }
    }
  }
  begin() { this.n = 0; }
  push(x, y, z, rotY, s, phase, flash, moving = 1) {
    if (this.n >= this.max) return;
    const i = this.n++;
    const bob = Math.abs(Math.sin(phase)) * 0.09 * s * moving;
    _q.setFromAxisAngle(UP, rotY);
    _b.compose(_p.set(x, y + bob, z), _q, _s.set(s, s, s));
    const sw = Math.sin(phase) * 0.75 * moving;
    for (const part of this.parts) {
      const nl = part.locals.length;
      for (let k = 0; k < nl; k++) {
        const L = part.locals[k];
        if (part.swing === 1) { // leg
          _l.makeTranslation(L * 0.17, 0.44, 0); _r.makeRotationX(sw * L); _l.multiply(_r); _r.makeTranslation(0, -0.22, 0); _l.multiply(_r);
          _m.multiplyMatrices(_b, _l);
        } else if (part.swing === 2) { // zombie arms reaching forward
          _l.makeTranslation(L * 0.42, 0.78, 0.16); _r.makeRotationX(-0.25 + Math.sin(phase * 1.3 + L) * 0.25 * moving); _l.multiply(_r);
          _m.multiplyMatrices(_b, _l);
        } else {
          _m.multiplyMatrices(_b, L);
        }
        part.mesh.setMatrixAt(i * nl + k, _m);
        if (part.tint) part.mesh.setColorAt(i * nl + k, flash > 0 ? _flashC.copy(part.base).lerp(WHITE, 0.6) : part.base);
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
let resultShown = false;
const units = [];             // visible squad members: {ox, oz, phase, s, rot}
const levelGroup = new THREE.Group(); scene.add(levelGroup);

const startCount = () => 1 + save.up.squad * 2;
const dmgUp = () => 1 + save.up.laser * 0.25;
const coinMul = () => 1 + save.up.coin * 0.2;
const fmt = n => (n >= 10000 ? (n / 1000).toFixed(0) + 'k' : String(Math.round(n)));

function blobRadius() { const v = Math.min(count, MAX_VIS); return 0.42 * Math.sqrt(v) * 0.85 + 0.35; }
function slot(i) {
  if (i === 0) return [0, 0.2];
  const a = i * 2.39996, r = 0.42 * Math.sqrt(i + 0.3);
  return [Math.cos(a) * r, Math.sin(a) * r * 0.85];
}

// ---------------- level generation
function genLevel(n) {
  const R = rng(n * 7919 + 13);
  const lv = { n, gates: [], enemies: [], barrels: [], cages: [] };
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
    const tz = z + 12;
    if (what === 'horde') {
      const size = Math.round(clamp(est * 0.6 + 3 + n * 0.8, 4, 130));
      const hp = ehp * Math.max(1, est / 16);
      const hx = (R() - 0.5) * (ROAD_W - 3);
      const cols = Math.ceil(Math.sqrt(size * 1.6));
      for (let i = 0; i < size; i++) {
        const row = Math.floor(i / cols), col = i % cols;
        lv.enemies.push({ x: clamp(hx + (col - (cols - 1) / 2) * 0.85 + (R() - 0.5) * 0.3, -HALF + 0.5, HALF - 0.5),
          z: tz + row * 0.95 + R() * 0.4, hp, max: hp, est, phase: R() * TAU, active: false, alive: true, flash: 0 });
      }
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
    z += 26;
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
  rateMul = 1; powMul = 1; fireAcc = 0; shake = 0; slowmo = 1;
  bullets.length = 0; parts.length = 0;
  for (const r of rings) { scene.remove(r.m); r.m.material.dispose(); }
  rings.length = 0;
  count = startCount();
  units.length = 0;
  for (let i = 0; i < Math.min(count, MAX_VIS); i++) units.push(newUnit(i, null));
  Object.assign(boss, { x: 0, z: L.endZ + 22, hp: L.bossHp, max: L.bossHp, alive: true, flash: 0, stompT: 0, minionT: 2, fall: 0, jump: 0, phase: 0 });
  clearFx();
  $('buffs').innerHTML = '';
  $('bossbar').classList.add('hidden');
  $('bossHp').style.width = '100%';
}
function newUnit(i, from) {
  const [tx, tz] = slot(i);
  const u = { ox: tx, oz: tz, phase: R0() * TAU, s: i === 0 ? 1.0 : 0.78, rot: 0 };
  if (from) { u.ox = from[0] - squadX; u.oz = from[1] - playerZ; }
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
function popup(text, cls, x, y, z, life = 0.9) {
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
function fireRate() { return Math.min(40, 5 + count * 0.9) * rateMul; }
function dps() { return (5 + count) * dmgUp() * powMul; }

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
    u.rot = damp(u.rot, facing, 6, dt);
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
    const x = squadX + u.ox + 0.4 * u.s, z = playerZ + u.oz + 0.7 * u.s, y = 0.74 * u.s;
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
    if (Math.abs(e.x - b.x) < 0.5 && e.z < bestZ) { bestZ = e.z; hit = e; type = 'e'; }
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
  e.alive = false; kills++;
  burst(e.x, 0.8, e.z, 0xff4d61, 12, 6);
  burst(e.x, 1.2, e.z, 0xffe14d, 3, 4, 0.7);
  if (shot) {
    Snd.pop();
    if (kills % 4 === 0) { runCoins++; popup('+1', 'gold small', e.x, 2, e.z, 0.6); }
  }
}

function updateEnemies(dt) {
  if (!L) return;
  const r = blobRadius();
  const live = state === 'run' || state === 'boss';
  for (const e of L.enemies) {
    if (!e.alive) continue;
    e.flash -= dt;
    if (!e.active && live && e.z - playerZ < 34) {
      e.active = true;
      // a much bigger army than expected meets tougher bots
      if (e.est) { e.hp *= clamp(count / e.est, 1, 2.5); e.max = e.hp; }
    }
    if (!e.active || !live) { e.phase += dt * 2; continue; }
    e.phase += dt * 12;
    e.z -= ENEMY_SPEED * dt * (state === 'boss' ? 1.2 : 1);
    const dx = squadX - e.x;
    e.x += clamp(dx, -1, 1) * 1.7 * dt;
    // contact with the squad: one robot each
    if (e.z - playerZ < r * 0.85 + 0.4 && e.z - playerZ > -r - 1 && Math.abs(dx) < r + 0.45) {
      killEnemy(e, false);
      Snd.ouch(); shake = Math.max(shake, 0.18);
      setCount(count - 1);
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
  const minHp = Math.round(dps() * 6.5);
  if (boss.max < minHp) { boss.max = boss.hp = minHp; }
  banner('BOSS FIGHT!', true, 1.6);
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
function killBoss() {
  boss.alive = false; boss.fall = 0.01;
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
  // dodge a full barrel that is about to hit
  for (const b of L.barrels) if (b.alive && b.z - playerZ < 4 && b.z > playerZ && Math.abs(b.x - targetX) < 2.2) tx = b.x > 0 ? -HALF : HALF;
  if (tx !== null) targetX = damp(targetX, tx, 5, dt);
}

// ------------------------------------------------------------------ win / lose
function win() {
  state = 'win'; stateT = 0; resultShown = false;
  const base = 20 + save.level * 5 + Math.min(60, count / 8);
  earned = Math.round((base + runCoins) * coinMul());
  save.coins += earned; save.level += 1; persist();
  Snd.musicOff(); setTimeout(() => Snd.win(), 350);
  banner('VICTORY!', false, 2.2);
}
function lose() {
  state = 'lose'; stateT = 0; resultShown = false;
  earned = Math.round(runCoins * coinMul());
  save.coins += earned; persist();
  Snd.musicOff(); Snd.lose();
  banner('GLITCHED!', true, 1.6);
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
    const d = (ASPECT < 1 ? 9 : 8) + Math.min(4, blobRadius() * 1.1);
    _cp.set(squadX + Math.sin(a) * d, 2.2 + d * 0.3, playerZ + Math.cos(a) * d);
    _cl.set(squadX, ASPECT < 1 ? -2.6 : -2.5, playerZ);
  } else if (state === 'boss' || state === 'lose') {
    _cp.set(squadX * 0.35, 13 * k, playerZ - 11.5 * k);
    _cl.set(squadX * 0.2, 0.8, playerZ + 11);
  } else {
    _cp.set(squadX * 0.45, 10.5 * k, playerZ - 10 * k);
    _cl.set(squadX * 0.3, 0, playerZ + 9);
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
    if (state === 'menu') y = Math.max(0, Math.sin(T * 4 + i * 0.9)) * 0.12;
    steveBots.push(squadX + u.ox, y, playerZ + u.oz, u.rot, u.s, u.phase, 0, mov);
  }
  if (L) {
    for (const c of L.cages) {
      if (!c.alive || c.z - playerZ > 90) continue;
      for (const a of c.allies) {
        const hop = Math.max(0, Math.sin(a.ph)) * 0.25;
        steveBots.push(c.x + a.ox, 0.3 + hop, c.z + a.oz, Math.PI + Math.sin(a.ph * 0.5) * 0.4, 0.72, a.ph, 0, 0.6);
      }
    }
  }
  steveBots.end();

  badBots.begin();
  if (L) for (const e of L.enemies) {
    if (!e.alive || e.z - playerZ > 95) continue;
    badBots.push(e.x, 0, e.z, Math.PI, 0.82, e.phase, e.flash, e.active ? 1 : 0.2);
  }
  badBots.end();

  bossBots.begin();
  if (L && (boss.alive || boss.fall < 1) && boss.z - playerZ < 120) {
    const s = 5.6 + Math.min(1.6, L.n * 0.12);
    const sink = boss.fall > 0 ? boss.fall * boss.fall * 9 : 0;
    bossBots.push(boss.x, boss.jump - sink, boss.z, Math.PI, s * (1 - boss.fall * 0.3), boss.phase, boss.flash, state === 'boss' ? 1 : 0.3);
  }
  bossBots.end();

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

  renderer.render(scene, camera);

  // DOM overlays
  updatePops(dt);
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
  $('hud').classList.add('hidden');
  $('menu').classList.remove('hidden');
  newLevel();
  refreshMenu();
}
function startGame() {
  Snd.init(); Snd.click();
  $('menu').classList.add('hidden');
  $('result').classList.add('hidden');
  newLevel();
  $('hud').classList.remove('hidden');
  $('hLevel').textContent = 'LEVEL ' + save.level;
  state = 'intro'; stateT = 0; resultShown = false;
  banner('LEVEL ' + save.level, false, 1.1);
  if (save.level <= 2) hint('Your robots shoot by themselves. Steer to aim! Shoot red gates to turn them blue.', 5);
  Snd.musicOn();
}
function showResult(won) {
  resultShown = true;
  $('rTitle').textContent = won ? 'LEVEL CLEAR!' : 'STEVE GOT GLITCHED!';
  $('rSub').textContent = won ? 'Your army smashed the Glitch Boss with ' + fmt(count) + ' robots left.' : 'Shoot the red gates to flip them, break cages for more robots, and buy upgrades.';
  $('rCoins').textContent = earned;
  $('rNext').textContent = won ? 'NEXT LEVEL' : 'TRY AGAIN';
  $('hud').classList.add('hidden');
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
  get endZ() { return L && L.endZ; }, get kills() { return kills; }, get bossHp() { return boss.hp; }, get fps() { return Math.round(fps); },
};
