/* Steve's Robot Rush: a small runner game. Steve leads an army of little robots through + / x gates,
   fights Glitch bots and beats a boss. Everything is drawn in code; sounds are made with Web Audio.
   Add ?auto to the address for an autopilot that plays by itself (used for testing). */
'use strict';
(() => {
  const TAU = Math.PI * 2;
  const ROAD = 4.6, CAM_H = 6.4, CAM_BACK = 8.5, SPEED = 11, SPACING = 13, MAX_VIS = 140, MAX_COUNT = 9999;
  const AUTO = new URLSearchParams(location.search).has('auto');

  // ------------------------------------------------------------------ save data
  const SAVE_KEY = 'steve-robot-rush-v1';
  const save = { level: 1, coins: 0, muted: false, up: { squad: 0, laser: 0, coin: 0 } };
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && typeof s === 'object') {
      if (Number.isFinite(s.level)) save.level = Math.max(1, s.level | 0);
      if (Number.isFinite(s.coins)) save.coins = Math.max(0, s.coins | 0);
      save.muted = !!s.muted;
      if (s.up) for (const k of Object.keys(save.up)) if (Number.isFinite(s.up[k])) save.up[k] = Math.max(0, s.up[k] | 0);
    }
  } catch (e) { /* no storage: play without saving */ }
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const R0 = rng(12345);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, u) => a + (b - a) * u;

  // ------------------------------------------------------------------ canvas
  const cv = document.getElementById('game');
  const ctx = cv.getContext('2d');
  let W = 400, H = 800, DPR = 1, PX = 380, HOR = 200;
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    W = Math.round(Math.min(vw, vh * 0.62));
    H = Math.round(vh);
    DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    PX = W * 0.95; HOR = H * 0.25;
    document.documentElement.style.setProperty('--w', W + 'px');
    document.documentElement.style.setProperty('--half', (W / 2) + 'px');
  }
  window.addEventListener('resize', resize);
  resize();

  let camZ = 0, camX = 0, shake = 0;
  function proj(x, y, z) {
    const dz = z - camZ;
    if (dz < 0.6) return null;
    const s = PX / dz;
    return { x: W / 2 + (x - camX) * s, y: HOR + (CAM_H - y) * s, s };
  }

  // ------------------------------------------------------------------ sprites
  function rrect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  const PAL_STEVE = { head: '#70dbcd', body: '#5fd0c1', leg: '#3fa59f', visor: '#f7963e', band: '#4aa09b', eye: '#ffffff', pupil: '#163c44', belly: '#f4fbfa', ball: '#70dbcd' };
  const PAL_BAD = { head: '#ff5f73', body: '#e8485d', leg: '#b8324a', visor: '#3a2350', band: '#24142f', eye: '#ffe14d', pupil: '#3a0010', belly: '#ffd0d6', ball: '#ffe14d' };
  function makeBot(P, frame, angry, white) {
    const c = document.createElement('canvas'); c.width = 100; c.height = 132;
    const g = c.getContext('2d');
    const legA = frame === 0 ? -5 : 4, legB = frame === 0 ? 4 : -5;
    g.fillStyle = P.leg;
    rrect(g, 27, 98 + legA, 18, 30 - legA, 8); g.fill();
    rrect(g, 55, 98 + legB, 18, 30 - legB, 8); g.fill();
    rrect(g, 12, 74 + legB, 14, 28, 7); g.fill();
    rrect(g, 74, 74 + legA, 14, 28, 7); g.fill();
    g.fillStyle = P.body; rrect(g, 24, 68, 52, 42, 16); g.fill();
    g.fillStyle = P.belly; rrect(g, 35, 76, 30, 24, 10); g.fill();
    g.strokeStyle = P.leg; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(64, 16); g.lineTo(71, 6); g.stroke();
    g.fillStyle = P.ball; g.beginPath(); g.arc(71, 7, 6, 0, TAU); g.fill();
    g.fillStyle = P.head; rrect(g, 6, 14, 88, 62, 26); g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; rrect(g, 16, 19, 22, 6, 3); g.fill();
    g.fillStyle = P.visor; rrect(g, 14, 25, 72, 42, 17); g.fill();
    g.fillStyle = P.band; rrect(g, 20, 31, 60, 30, 13); g.fill();
    for (const ex of [37, 63]) {
      g.fillStyle = P.eye; g.beginPath(); g.arc(ex, 46, 10.5, 0, TAU); g.fill();
      g.fillStyle = P.pupil; g.beginPath(); g.arc(ex + 1, 47, 5.8, 0, TAU); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + 3, 44, 2, 0, TAU); g.fill();
    }
    if (angry) {
      g.fillStyle = P.band;
      g.beginPath(); g.moveTo(24, 33); g.lineTo(48, 33); g.lineTo(48, 44); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(76, 33); g.lineTo(52, 33); g.lineTo(52, 44); g.closePath(); g.fill();
    }
    if (white) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = '#fff'; g.fillRect(0, 0, 100, 132);
    }
    return c;
  }
  const SPR = {
    steve: [makeBot(PAL_STEVE, 0), makeBot(PAL_STEVE, 1)],
    bad: [makeBot(PAL_BAD, 0, true), makeBot(PAL_BAD, 1, true)],
    badWhite: makeBot(PAL_BAD, 0, true, true),
  };
  function drawBot(spr, p, widthWorld, lift, alpha) {
    const w = widthWorld * p.s, h = w * 1.32;
    if (w < 1.2) return;
    if (alpha !== undefined && alpha < 1) ctx.globalAlpha = alpha;
    ctx.drawImage(spr, p.x - w / 2, p.y - h - (lift || 0) * p.s, w, h);
    if (alpha !== undefined && alpha < 1) ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ sound
  const Snd = (() => {
    let ac = null, master = null, music = null, timer = null, step = 0, nextT = 0, lastPop = 0;
    function init() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      master = ac.createGain(); master.gain.value = save.muted ? 0 : 0.55; master.connect(ac.destination);
      music = ac.createGain(); music.gain.value = 0.16; music.connect(master);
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
    function noise(d, g, freq, type) {
      if (!ac) return;
      const t = ac.currentTime, n = Math.floor(ac.sampleRate * d);
      const b = ac.createBuffer(1, n, ac.sampleRate), ch = b.getChannelData(0);
      for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const s = ac.createBufferSource(); s.buffer = b;
      const f = ac.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq || 800;
      const a = ac.createGain(); a.gain.value = g;
      s.connect(f); f.connect(a); a.connect(master); s.start(t);
    }
    const NOTE = m => 440 * Math.pow(2, (m - 69) / 12);
    const BASS = [36, 36, 48, 36, 43, 43, 55, 43, 45, 45, 57, 45, 41, 41, 53, 43];
    const ARP = [72, 76, 79, 84, 71, 74, 79, 83, 72, 76, 81, 84, 72, 77, 81, 84];
    function tick() {
      if (!ac) return;
      while (nextT < ac.currentTime + 0.12) {
        const dt = nextT - ac.currentTime;
        const i = step % 16;
        tone(NOTE(BASS[i]), 0.2, 'triangle', 0.5, null, dt, music);
        tone(NOTE(ARP[(step * 3) % 16]), 0.1, 'square', 0.09, null, dt, music);
        if (i % 4 === 0) tone(150, 0.12, 'sine', 0.6, 45, dt, music);
        nextT += 0.2; step++;
      }
    }
    return {
      init,
      setMuted(m) { if (master) master.gain.value = m ? 0 : 0.55; },
      musicOn() { if (!ac || timer) return; nextT = ac.currentTime + 0.05; timer = setInterval(tick, 30); },
      musicOff() { if (timer) clearInterval(timer); timer = null; },
      good() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.09, null, i * 0.05)); },
      bad() { tone(420, 0.3, 'sawtooth', 0.12, 120); },
      pop() {
        if (!ac || ac.currentTime - lastPop < 0.045) return;
        lastPop = ac.currentTime; tone(180 + Math.random() * 220, 0.07, 'square', 0.06, 70);
      },
      laser() { tone(1500 + Math.random() * 300, 0.07, 'square', 0.025, 500); },
      slam() { tone(110, 0.45, 'sine', 0.7, 35); noise(0.35, 0.5, 300); },
      saw() { noise(0.15, 0.25, 2500, 'highpass'); },
      boom() { noise(0.9, 0.7, 500); tone(80, 0.8, 'sine', 0.6, 30); },
      win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.1, null, i * 0.09)); },
      lose() { [[233, 0.35], [220, 0.35], [208, 0.35], [196, 0.9]].reduce((t, [f, d]) => { tone(f, d, 'sawtooth', 0.12, f * (d > 0.5 ? 0.94 : 1), t); return t + d + 0.03; }, 0); },
      coin() { tone(988, 0.07, 'square', 0.07, null, 0); tone(1319, 0.18, 'square', 0.07, null, 0.07); },
      click() { tone(660, 0.05, 'square', 0.06); },
    };
  })();

  // ------------------------------------------------------------------ level generation
  function startCount() { return 1 + save.up.squad * 2; }
  function applyOp(g, c) {
    if (g.o === '+') return c + g.v;
    if (g.o === '-') return c - g.v;
    if (g.o === 'x') return c * g.v;
    return Math.floor(c / g.v);
  }
  const isGood = g => g.o === '+' || g.o === 'x';
  const opText = g => (g.o === '/' ? '÷' : g.o === 'x' ? '×' : g.o) + g.v;

  function genLevel(n) {
    const R = rng(n * 7919 + 101);
    const len = Math.min(7 + Math.floor(n * 1.3), 20);
    const ev = [];
    let best = startCount(), avg = startCount(), z = 24;
    const amt = () => Math.round(3 + R() * (4 + n * 2) + avg * (0.15 + R() * 0.35));
    for (let i = 0; i < len; i++) {
      const r = R();
      if (i >= 2 && r < 0.25 && avg > 6) {
        const sz = Math.max(3, Math.round(avg * (0.3 + R() * 0.25)));
        const pos = squadPositions(sz, R);
        ev.push({ type: 'squad', z: z + 2, n: sz, n0: sz, pos, front: Math.min(...pos.map(q => q[1])) });
        best -= sz; avg -= sz;
      } else if (n >= 3 && i >= 1 && r < 0.25 + 0.06 + Math.min(0.14, n * 0.015)) {
        ev.push({ type: 'saw', z, x: 0, amp: 2.2 + R() * 1.4, w: 1.4 + R() * 0.9 + n * 0.04, ph: R() * TAU, r: 0.85, rot: 0 });
      } else {
        const T = [
          () => [{ o: '+', v: amt() }, { o: 'x', v: 2 }],
          () => [{ o: 'x', v: R() < 0.3 ? 3 : 2 }, { o: '-', v: amt() }],
          () => [{ o: '+', v: amt() }, { o: '-', v: amt() }],
          () => [{ o: '/', v: 2 }, { o: '+', v: amt() }],
          () => [{ o: '+', v: amt() }, { o: '+', v: amt() + amt() }],
          () => [{ o: '-', v: amt() }, { o: '/', v: 2 }],
          () => [{ o: 'x', v: 2 }, { o: 'x', v: 3 }],
        ];
        const wts = i === 0 ? [5, 0, 2, 0, 3, 0, 0] : n < 3 ? [3, 3, 2, 1, 2, 0, 1] : [3, 3, 2, 2, 1, 2, 1];
        let k = 0, s = wts.reduce((a, b) => a + b, 0) * R();
        while (s > wts[k]) { s -= wts[k]; k++; }
        let pair = T[k]();
        if (R() < 0.5) pair = [pair[1], pair[0]];
        const a = applyOp(pair[0], best), b = applyOp(pair[1], best);
        best = Math.min(MAX_COUNT, Math.max(a, b));
        avg = Math.min(MAX_COUNT, Math.max(1, Math.round((applyOp(pair[0], avg) + applyOp(pair[1], avg)) / 2)));
        ev.push({ type: 'gate', z, L: pair[0], Rg: pair[1], used: 0, flash: 0 });
      }
      best = Math.max(1, best); avg = Math.max(1, avg);
      z += SPACING;
    }
    const bossZ = z + 10;
    const hp = Math.round(Math.max(18, best * (3.2 + n * 0.12)));
    return { n, ev, bossZ, boss: { z: bossZ, hp, max: hp, slamT: 2.0, jump: 0, flash: 0, dead: false, deadT: 0 } };
  }
  function squadPositions(n, R) {
    const pos = [], m = Math.min(n, 90);
    const k = Math.min(1, 3.6 / (0.42 * Math.sqrt(m) * 1.15 + 0.01));
    for (let i = 0; i < m; i++) {
      const r = 0.42 * Math.sqrt(i + 0.6) * k, th = i * 2.39996;
      pos.push([r * Math.cos(th) * 1.15, r * Math.sin(th) * 0.8, R() * TAU]);
    }
    return pos;
  }

  // ------------------------------------------------------------------ game state
  let state = 'menu', lvl = null, playerZ = 0, crowdX = 0, targetX = 0, count = 1, t = 0, stateT = 0;
  let units = [], parts = [], pops = [], bolts = [], fightWith = null, fightAcc = 0, banner = null, earned = 0, runMax = 1;
  const STARS = Array.from({ length: 70 }, () => [R0(), R0() * 0.9, 0.5 + R0() * 1.6, R0() * TAU]);

  function newLevel() {
    lvl = genLevel(save.level);
    playerZ = 0; crowdX = 0; targetX = 0; count = startCount(); runMax = count;
    units = []; parts = []; pops = []; bolts = []; fightWith = null; banner = { text: 'LEVEL ' + save.level, t: 0 };
    camZ = playerZ - CAM_BACK;
  }

  function formation(i, n) {
    const k = Math.min(1, 3.7 / (0.42 * Math.sqrt(n) * 1.15 + 0.01));
    const r = 0.42 * Math.sqrt(i + 0.6) * k, th = i * 2.39996;
    return [r * Math.cos(th) * 1.15, -1.05 * Math.min(1, 0.4 + n / 25) + r * Math.sin(th) * 0.8];
  }
  function blobRadius() {
    const n = Math.min(count - 1, MAX_VIS);
    if (n <= 0) return 0.5;
    const k = Math.min(1, 3.7 / (0.42 * Math.sqrt(n) * 1.15 + 0.01));
    return 0.42 * Math.sqrt(n) * k * 1.15 + 0.4;
  }
  function syncUnits(dt) {
    const want = count > 0 ? Math.min(count - 1, MAX_VIS) : 0;
    while (units.length < want) {
      units.push({ ox: (R0() - 0.5) * 0.6, oz: -0.4, ph: R0() * TAU, born: 0 });
    }
    while (units.length > want) {
      const u = units.pop();
      burst(crowdX + u.ox, 0.5, playerZ + u.oz, PAL_STEVE.head, 5);
    }
    const n = units.length;
    for (let i = 0; i < n; i++) {
      const u = units[i], f = formation(i, n);
      u.ox = lerp(u.ox, f[0], Math.min(1, dt * 6));
      u.oz = lerp(u.oz, f[1], Math.min(1, dt * 6));
      u.born = Math.min(1, u.born + dt * 5);
    }
  }
  function setCount(c) {
    const before = count;
    count = clamp(Math.round(c), 0, MAX_COUNT);
    runMax = Math.max(runMax, count);
    return count - before;
  }
  function burst(x, y, z, color, n, power) {
    power = power || 1;
    for (let i = 0; i < n; i++) {
      parts.push({ x, y, z, vx: (R0() - 0.5) * 6 * power, vy: (2 + R0() * 5) * power, vz: (R0() - 0.5) * 6 * power,
        life: 0.5 + R0() * 0.5, max: 1, c: color, s: 0.12 + R0() * 0.12 });
    }
  }
  function popText(text, color, x, y, z, big) {
    const p = proj(x, y, z) || { x: W / 2, y: H * 0.6, s: 40 };
    pops.push({ text, color, x: p.x, y: p.y, t: 0, big: !!big });
  }

  // ------------------------------------------------------------------ input
  let drag = null;
  const keys = {};
  cv.addEventListener('pointerdown', e => {
    Snd.init();
    drag = { x: e.clientX, tx: targetX };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    targetX = drag.tx + (e.clientX - drag.x) / W * ROAD * 2.4;
  });
  const endDrag = () => { drag = null; };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  window.addEventListener('keydown', e => { keys[e.key] = true; });
  window.addEventListener('keyup', e => { keys[e.key] = false; });

  // ------------------------------------------------------------------ update
  function update(dt) {
    t += dt; stateT += dt;
    if (state === 'run' || state === 'fight' || state === 'boss') {
      if (keys.ArrowLeft || keys.a) targetX -= dt * 9;
      if (keys.ArrowRight || keys.d) targetX += dt * 9;
      if (AUTO) autopilot();
      const lim = Math.max(0, ROAD - blobRadius() - 0.1);
      targetX = clamp(targetX, -lim - 0.3, lim + 0.3);
      crowdX = lerp(crowdX, clamp(targetX, -lim, lim), Math.min(1, dt * 12));
    }
    if (state === 'run') {
      playerZ += SPEED * dt;
      for (const e of lvl.ev) {
        if (e.type === 'gate' && !e.used && playerZ >= e.z) passGate(e);
        if (e.type === 'squad' && e.n > 0 && playerZ + 0.6 >= e.z + e.front - 0.5) { state = 'fight'; fightWith = e; fightAcc = 0; }
      }
      if (playerZ >= lvl.bossZ - 8.5) {
        playerZ = lvl.bossZ - 8.5; state = 'boss'; stateT = 0;
        banner = { text: 'BOSS FIGHT!', t: 0, red: true };
      }
    } else if (state === 'fight') {
      fightAcc += dt;
      while (fightAcc > 0.05 && fightWith.n > 0 && count > 0) {
        fightAcc -= 0.05;
        const k = Math.min(count, fightWith.n, Math.max(1, Math.ceil(Math.min(count, fightWith.n) * 0.08)));
        setCount(count - k); fightWith.n -= k;
        const fx = crowdX + (R0() - 0.5) * 2;
        burst(fx, 0.6, fightWith.z + fightWith.front - 0.2, R0() < 0.5 ? PAL_BAD.head : PAL_STEVE.head, 3);
        Snd.pop();
        shake = Math.max(shake, 0.25);
      }
      if (count <= 0) lose();
      else if (fightWith.n <= 0) { fightWith = null; state = 'run'; }
    } else if (state === 'boss') {
      updateBoss(dt);
    }
    for (const e of lvl.ev) {
      if (e.type === 'saw') {
        e.x = e.amp * Math.sin(t * e.w + e.ph); e.rot += dt * 14;
        if ((state === 'run' || state === 'boss') && Math.abs(e.z - playerZ) < 5) sawHits(e);
      }
      if (e.flash > 0) e.flash -= dt;
    }
    syncUnits(dt);
    camZ = lerp(camZ, playerZ - CAM_BACK, Math.min(1, dt * 8));
    camX = lerp(camX, crowdX * 0.25, Math.min(1, dt * 4));
    for (const p of parts) { p.vy -= 18 * dt; p.x += p.vx * dt; p.y = Math.max(0, p.y + p.vy * dt); p.z += p.vz * dt; p.life -= dt; }
    parts = parts.filter(p => p.life > 0);
    for (const p of pops) p.t += dt;
    pops = pops.filter(p => p.t < 1.1);
    for (const b of bolts) b.t += dt;
    bolts = bolts.filter(b => b.t < b.d);
    if (banner) { banner.t += dt; if (banner.t > 1.6) banner = null; }
    shake = Math.max(0, shake - dt * 1.8);
    if ((state === 'win' || state === 'lose') && AUTO && stateT > 2.2 && !document.getElementById('result').classList.contains('hidden')) {
      document.getElementById('rNext').click();
    }
  }

  function passGate(e) {
    const left = crowdX < 0;
    const g = left ? e.L : e.Rg;
    e.used = left ? -1 : 1; e.flash = 0.5;
    const before = count, d = setCount(applyOp(g, count));
    const x = left ? -ROAD / 2 : ROAD / 2;
    if (isGood(g)) Snd.good(); else Snd.bad();
    popText((d >= 0 ? '+' : '') + d, isGood(g) ? '#7fe3ff' : '#ff6b7d', crowdX, 2.6, playerZ + 1, true);
    burst(x, 1.4, e.z, isGood(g) ? '#7fe3ff' : '#ff6b7d', 14, 1.2);
    if (count <= 0 && before > 0) lose();
  }

  function sawHits(e) {
    const r2 = e.r * e.r;
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i];
      const dx = crowdX + u.ox - e.x, dz = playerZ + u.oz - e.z;
      if (dx * dx + dz * dz < r2) {
        units.splice(i, 1);
        setCount(count - 1);
        burst(crowdX + u.ox, 0.5, playerZ + u.oz, PAL_STEVE.head, 6);
        Snd.saw();
      }
    }
    const dx = crowdX - e.x, dz = playerZ + 0.6 - e.z;
    if (dx * dx + dz * dz < r2 && count > 0) {
      if (count === 1) { setCount(0); burst(crowdX, 0.7, playerZ + 0.6, PAL_STEVE.head, 16); lose(); }
      else if (units.length) { units.pop(); setCount(count - 1); Snd.saw(); }
    }
  }

  function updateBoss(dt) {
    const B = lvl.boss;
    if (B.dead) {
      B.deadT += dt;
      return;
    }
    const dmg = count * (1 + 0.25 * save.up.laser) * dt;
    B.hp -= dmg;
    const shots = Math.min(count, 30);
    if (R0() < shots * dt * 1.6 && count > 0) {
      const i = units.length ? Math.floor(R0() * (units.length + 1)) : 0;
      const u = i < units.length ? units[i] : { ox: 0, oz: 0.6 };
      bolts.push({ x: crowdX + u.ox, z: playerZ + u.oz, tx: (R0() - 0.5) * 2.2, ty: 3 + R0() * 3.2, t: 0, d: 0.22 });
      if (R0() < 0.4) Snd.laser();
      B.flash = 0.06;
    }
    if (B.flash > 0) B.flash -= dt;
    B.slamT -= dt;
    if (B.jump > 0) {
      B.jump -= dt;
      if (B.jump <= 0) {
        const frac = Math.min(0.3, 0.1 + save.level * 0.006);
        const k = Math.min(count, Math.ceil(count * frac) + 1);
        setCount(count - k);
        shake = 0.9;
        Snd.slam();
        for (let a = 0; a < 26; a++) {
          const th = a / 26 * TAU;
          parts.push({ x: crowdX + Math.cos(th) * 1.5, y: 0.2, z: playerZ - 1 + Math.sin(th) * 1.5, vx: Math.cos(th) * 7, vy: 2, vz: Math.sin(th) * 7, life: 0.5, max: 1, c: '#ff9a3c', s: 0.18 });
        }
        popText('-' + k, '#ff6b7d', crowdX, 2.8, playerZ, true);
        if (count <= 0) { lose(); return; }
      }
    } else if (B.slamT <= 0) {
      B.jump = 0.55; B.slamT = Math.max(1.0, 1.7 - save.level * 0.03);
    }
    if (B.hp <= 0) {
      B.hp = 0; B.dead = true; B.deadT = 0;
      Snd.boom();
      shake = 1.2;
      for (let i = 0; i < 6; i++) burst((R0() - 0.5) * 3, 2 + R0() * 3, B.z, i % 2 ? PAL_BAD.head : '#ffe14d', 14, 1.6);
      setTimeout(() => win(), 1100);
    }
  }

  function autopilot() {
    let next = null;
    for (const e of lvl.ev) if (e.type === 'gate' && !e.used && e.z > playerZ && e.z - playerZ < 30) { next = e; break; }
    if (next) {
      const a = applyOp(next.L, count), b = applyOp(next.Rg, count);
      targetX = a >= b ? -2.3 : 2.3;
    }
  }

  // ------------------------------------------------------------------ win / lose
  function win() {
    if (state === 'win' || state === 'lose') return;
    state = 'win'; stateT = 0;
    Snd.musicOff(); Snd.win();
    earned = Math.round((20 + save.level * 5 + Math.min(60, Math.round(count / 8))) * (1 + 0.2 * save.up.coin));
    save.coins += earned; save.level += 1; persist();
    setTimeout(() => showResult(true), 900);
  }
  function lose() {
    if (state === 'win' || state === 'lose') return;
    state = 'lose'; stateT = 0;
    Snd.musicOff(); Snd.lose();
    const prog = clamp(playerZ / lvl.bossZ, 0, 1);
    earned = Math.round((5 + prog * (10 + save.level * 3)) * (1 + 0.2 * save.up.coin));
    save.coins += earned; persist();
    setTimeout(() => showResult(false), 1300);
  }

  // ------------------------------------------------------------------ drawing
  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, HOR + 10);
    g.addColorStop(0, '#120c2c'); g.addColorStop(0.7, '#2c1d5c'); g.addColorStop(1, '#5a2f78');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, HOR + 2);
    for (const s of STARS) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * s[2] + s[3]);
      ctx.fillStyle = '#fff';
      ctx.fillRect(s[0] * W, s[1] * HOR, 2, 2);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#3b2568';
    ctx.beginPath(); ctx.moveTo(0, HOR);
    for (let i = 0; i <= 12; i++) {
      const x = i / 12 * W, hh = 18 + 16 * Math.sin(i * 1.7 + 1) + 10 * Math.sin(i * 3.1);
      ctx.lineTo(x, HOR - hh);
    }
    ctx.lineTo(W, HOR); ctx.fill();
    ctx.fillStyle = '#271a4c';
    for (let i = 0; i < 9; i++) {
      const bx = ((i * 0.13 + 0.03) % 1) * W, bw = W * 0.06, bh = 14 + (i * 37 % 30);
      ctx.fillRect(bx, HOR - bh, bw, bh);
    }
    const gg = ctx.createLinearGradient(0, HOR, 0, H);
    gg.addColorStop(0, '#2a1a4a'); gg.addColorStop(1, '#120d26');
    ctx.fillStyle = gg; ctx.fillRect(0, HOR, W, H - HOR);
  }

  function drawRoad() {
    const seg = 4, k0 = Math.floor((camZ + 0.7) / seg), k1 = k0 + 34;
    for (let k = k1; k >= k0; k--) {
      const z0 = Math.max(k * seg, camZ + 0.7), z1 = (k + 1) * seg;
      if (z1 <= z0) continue;
      const a = proj(-ROAD, 0, z0), b = proj(ROAD, 0, z0), c = proj(ROAD, 0, z1), d = proj(-ROAD, 0, z1);
      if (!a || !d) continue;
      const fog = clamp((z1 - camZ) / 130, 0, 1);
      ctx.fillStyle = k % 2 ? mix('#4a3d86', '#3b2568', fog) : mix('#41357a', '#3b2568', fog);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.fill();
      if (k % 2 === 0) {
        const m0 = proj(-0.12, 0, z0), m1 = proj(0.12, 0, z0), m2 = proj(0.12, 0, Math.min(z1, z0 + 2)), m3 = proj(-0.12, 0, Math.min(z1, z0 + 2));
        ctx.fillStyle = 'rgba(255,255,255,' + (0.25 * (1 - fog)) + ')';
        ctx.beginPath(); ctx.moveTo(m0.x, m0.y); ctx.lineTo(m1.x, m1.y); ctx.lineTo(m2.x, m2.y); ctx.lineTo(m3.x, m3.y); ctx.fill();
      }
      for (const sd of [-1, 1]) {
        const e0 = proj(sd * ROAD, 0, z0), e1 = proj(sd * (ROAD + 0.35), 0, z0), e2 = proj(sd * (ROAD + 0.35), 0, z1), e3 = proj(sd * ROAD, 0, z1);
        ctx.fillStyle = k % 2 ? mix('#70dbcd', '#3b2568', fog) : mix('#ffb347', '#3b2568', fog);
        ctx.beginPath(); ctx.moveTo(e0.x, e0.y); ctx.lineTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y); ctx.lineTo(e3.x, e3.y); ctx.fill();
      }
    }
    // finish area under the boss
    const fz = lvl.bossZ - 3;
    if (fz - camZ > 0.7 && fz - camZ < 140) {
      for (let i = 0; i < 10; i++) {
        const x0 = -ROAD + i * ROAD / 5, x1 = x0 + ROAD / 5;
        const a = proj(x0, 0, fz), b = proj(x1, 0, fz), c = proj(x1, 0, fz + 0.9), d = proj(x0, 0, fz + 0.9);
        ctx.fillStyle = i % 2 ? '#fff' : '#222';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.fill();
      }
    }
  }
  const _mixCache = {};
  function mix(a, b, u) {
    const q = Math.round(u * 20) / 20, key = a + b + q;
    if (_mixCache[key]) return _mixCache[key];
    const pa = [1, 3, 5].map(i => parseInt(a.substr(i, 2), 16)), pb = [1, 3, 5].map(i => parseInt(b.substr(i, 2), 16));
    const r = 'rgb(' + pa.map((v, i) => Math.round(v + (pb[i] - v) * q)).join(',') + ')';
    _mixCache[key] = r;
    return r;
  }

  function quad(x0, y0, x1, y1, z) {
    const a = proj(x0, y0, z), b = proj(x1, y0, z), c = proj(x1, y1, z), d = proj(x0, y1, z);
    if (!a) return null;
    return [a, b, c, d];
  }
  function drawGate(e) {
    const p0 = proj(0, 0, e.z);
    if (!p0) return;
    const fade = e.used ? clamp(1 - (playerZ - e.z) / 6, 0, 1) : 1;
    for (const sd of [-1, 1]) {
      const g = sd < 0 ? e.L : e.Rg;
      const good = isGood(g);
      const chosen = e.used === sd, other = e.used && !chosen;
      const q = quad(sd < 0 ? -ROAD : 0.1, 0, sd < 0 ? -0.1 : ROAD, 2.7, e.z);
      if (!q) continue;
      let alpha = 0.42 * fade;
      if (chosen) alpha = (0.42 + 0.5 * Math.max(0, e.flash) / 0.5) * fade;
      if (other) alpha *= 0.4;
      ctx.fillStyle = good ? 'rgba(52,150,255,' + alpha + ')' : 'rgba(255,60,90,' + alpha + ')';
      ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); ctx.lineTo(q[1].x, q[1].y); ctx.lineTo(q[2].x, q[2].y); ctx.lineTo(q[3].x, q[3].y); ctx.fill();
      ctx.fillStyle = good ? 'rgba(130,210,255,' + 0.9 * fade + ')' : 'rgba(255,140,160,' + 0.9 * fade + ')';
      const bar = quad(sd < 0 ? -ROAD : 0.1, 2.45, sd < 0 ? -0.1 : ROAD, 2.7, e.z);
      ctx.beginPath(); ctx.moveTo(bar[0].x, bar[0].y); ctx.lineTo(bar[1].x, bar[1].y); ctx.lineTo(bar[2].x, bar[2].y); ctx.lineTo(bar[3].x, bar[3].y); ctx.fill();
      const lp = proj(sd * ROAD / 2, 1.35, e.z);
      const fs = Math.max(8, 1.25 * lp.s);
      ctx.globalAlpha = fade * (other ? 0.5 : 1);
      ctx.font = '900 ' + fs + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, fs * 0.14); ctx.strokeStyle = 'rgba(10,8,30,.85)';
      ctx.strokeText(opText(g), lp.x, lp.y);
      ctx.fillStyle = '#fff'; ctx.fillText(opText(g), lp.x, lp.y);
      ctx.globalAlpha = 1;
    }
    for (const x of [-ROAD, 0, ROAD]) {
      const q = quad(x - 0.12, 0, x + 0.12, 2.75, e.z);
      if (!q) continue;
      ctx.fillStyle = 'rgba(230,230,255,' + 0.9 * fade + ')';
      ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); ctx.lineTo(q[1].x, q[1].y); ctx.lineTo(q[2].x, q[2].y); ctx.lineTo(q[3].x, q[3].y); ctx.fill();
    }
  }

  function drawSaw(e) {
    const tl = proj(-e.amp - 0.9, 0, e.z), tr = proj(e.amp + 0.9, 0, e.z);
    if (!tl) return;
    ctx.strokeStyle = 'rgba(20,10,30,.6)'; ctx.lineWidth = Math.max(2, 0.2 * tl.s);
    ctx.beginPath(); ctx.moveTo(tl.x, tl.y); ctx.lineTo(tr.x, tr.y); ctx.stroke();
    const p = proj(e.x, 0.75, e.z);
    const r = e.r * p.s;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(e.rot);
    ctx.fillStyle = '#d9dbe8';
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const rr_ = i % 2 ? r * 0.78 : r;
      const a = i / 24 * TAU;
      ctx.lineTo(Math.cos(a) * rr_, Math.sin(a) * rr_);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8b8fa8'; ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff4d6d'; ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawSquad(e) {
    if (e.n <= 0) return;
    const vis = Math.min(e.n, e.pos.length);
    const items = [];
    for (let i = 0; i < vis; i++) items.push(e.pos[i]);
    items.sort((a, b) => b[1] - a[1]);
    for (const q of items) {
      const p = proj(q[0], 0, e.z + q[1]);
      if (!p) continue;
      const fr = Math.floor(t * 4 + q[2]) % 2;
      drawBot(SPR.bad[fr], p, 0.82, Math.abs(Math.sin(t * 5 + q[2])) * 0.12);
    }
    const lp = proj(0, 2.4, e.z);
    if (lp) bubble(String(e.n), lp.x, lp.y, '#ff4d6d', Math.max(14, lp.s * 0.5));
  }

  function drawBoss() {
    const B = lvl.boss;
    if (B.dead && B.deadT > 0.4) return;
    const jumpY = B.jump > 0 ? Math.sin((1 - B.jump / 0.55) * Math.PI) * 3 : 0;
    const p = proj(0, 0, B.z);
    if (!p) return;
    const sq = B.dead ? 1 + B.deadT * 2 : 1;
    const wobble = Math.sin(t * 3) * 0.05;
    const w = 6 * p.s * sq, h = w * 1.32;
    const x = p.x - w / 2, y = p.y - h - jumpY * p.s;
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.45 / (1 + jumpY * 0.2), w * 0.1, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(p.x, y + h); ctx.rotate(wobble); ctx.translate(-p.x, -(y + h));
    if (B.dead) ctx.globalAlpha = Math.max(0, 1 - B.deadT * 2.5);
    ctx.drawImage(SPR.bad[Math.floor(t * 2) % 2], x, y, w, h);
    if (B.flash > 0) { ctx.globalAlpha = 0.3; ctx.drawImage(SPR.badWhite, x, y, w, h); ctx.globalAlpha = 1; }
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 3; i++) {
      const cx = x + w * (0.3 + i * 0.2), cy = y + h * 0.12;
      ctx.beginPath(); ctx.moveTo(cx - w * 0.07, cy); ctx.lineTo(cx, cy - h * (i === 1 ? 0.16 : 0.11)); ctx.lineTo(cx + w * 0.07, cy); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawCrowd() {
    const list = units.map(u => [u.ox, u.oz, u]);
    list.push([0, 0.6, null]);
    list.sort((a, b) => b[1] - a[1]);
    const running = state === 'run';
    if (count > 0) {
      const sp = proj(crowdX, 0, playerZ - 0.6);
      if (sp) {
        ctx.fillStyle = 'rgba(0,0,0,.28)';
        ctx.beginPath(); ctx.ellipse(sp.x, sp.y, (blobRadius() + 0.4) * sp.s, (blobRadius() * 0.45 + 0.3) * sp.s, 0, 0, TAU); ctx.fill();
      }
    }
    for (const [ox, oz, u] of list) {
      if (!u && count <= 0) continue;
      const p = proj(crowdX + ox, 0, playerZ + oz);
      if (!p) continue;
      const ph = u ? u.ph : 0;
      const bob = running ? Math.abs(Math.sin(t * 12 + ph)) * 0.18 : Math.abs(Math.sin(t * 3 + ph)) * 0.05;
      const fr = running ? Math.floor(t * 8 + ph) % 2 : 0;
      if (u) drawBot(SPR.steve[fr], p, 0.78 * (0.3 + 0.7 * u.born), bob);
      else drawBot(SPR.steve[fr], p, 1.35, bob);
    }
    if (count > 0) {
      const lp = proj(crowdX, 2.5 + Math.min(1.2, blobRadius() * 0.15), playerZ - 0.3);
      if (lp) bubble(String(count), lp.x, lp.y, '#2fb3a4', Math.max(16, lp.s * 0.55));
    }
  }

  function bubble(text, x, y, color, fs) {
    ctx.font = '900 ' + fs + 'px system-ui, sans-serif';
    const w = ctx.measureText(text).width + fs * 0.9, h = fs * 1.35;
    ctx.fillStyle = color; rrect(ctx, x - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
    ctx.lineWidth = Math.max(2, fs * 0.12); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + fs * 0.04);
  }

  function drawBolts() {
    const B = lvl.boss;
    ctx.lineCap = 'round';
    for (const b of bolts) {
      const u = b.t / b.d;
      const a = proj(b.x, 1.0, b.z), c = proj(b.tx, b.ty, B.z);
      if (!a || !c) continue;
      const x0 = lerp(a.x, c.x, Math.max(0, u - 0.35)), y0 = lerp(a.y, c.y, Math.max(0, u - 0.35));
      const x1 = lerp(a.x, c.x, u), y1 = lerp(a.y, c.y, u);
      ctx.strokeStyle = 'rgba(120,255,240,.35)'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
  }

  function drawParts() {
    for (const p of parts) {
      const q = proj(p.x, p.y, p.z);
      if (!q) continue;
      const s = Math.max(1.5, p.s * q.s);
      ctx.globalAlpha = clamp(p.life * 2, 0, 1);
      ctx.fillStyle = p.c;
      ctx.fillRect(q.x - s / 2, q.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    if (!lvl || state === 'menu') return;
    const top = 14 + (window.visualViewport ? 0 : 0);
    const bw = W * 0.5, bx = W / 2 - bw / 2;
    ctx.fillStyle = 'rgba(10,8,30,.55)'; rrect(ctx, bx, top, bw, 12, 6); ctx.fill();
    ctx.fillStyle = '#70dbcd'; rrect(ctx, bx, top, Math.max(12, bw * clamp(playerZ / (lvl.bossZ - 8.5), 0, 1)), 12, 6); ctx.fill();
    ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#fff'; ctx.fillText('LEVEL ' + lvl.n, W / 2, top + 18);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(22, top + 8, 9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 17px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.fillText(String(save.coins), 37, top + 9);
    if (state === 'boss' || (state === 'win' && lvl.boss.dead)) {
      const B = lvl.boss, hw = W * 0.8, hx = W / 2 - hw / 2, hy = top + 44;
      ctx.fillStyle = 'rgba(10,8,30,.7)'; rrect(ctx, hx - 4, hy - 4, hw + 8, 26, 10); ctx.fill();
      ctx.fillStyle = '#ff4d6d'; rrect(ctx, hx, hy, Math.max(0, hw * B.hp / B.max), 18, 8); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('GLITCH BOSS  ' + Math.ceil(B.hp), W / 2, hy + 9);
    }
    for (const p of pops) {
      const u = p.t / 1.1;
      const fs = (p.big ? 34 : 24) * (1 + 0.4 * Math.max(0, 1 - p.t * 6));
      ctx.globalAlpha = clamp(1.6 - u * 1.6, 0, 1);
      ctx.font = '900 ' + fs + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,8,30,.9)';
      ctx.strokeText(p.text, p.x, p.y - u * 70);
      ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y - u * 70);
    }
    ctx.globalAlpha = 1;
    if (banner) {
      const u = banner.t;
      const s = u < 0.25 ? 0.5 + u * 2 : 1;
      const a = u > 1.2 ? Math.max(0, 1 - (u - 1.2) / 0.4) : 1;
      ctx.save(); ctx.globalAlpha = a; ctx.translate(W / 2, H * 0.36); ctx.scale(s, s);
      ctx.font = '900 ' + Math.round(W * 0.12) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(10,8,30,.9)'; ctx.strokeText(banner.text, 0, 0);
      ctx.fillStyle = banner.red ? '#ff4d6d' : '#ffd23f'; ctx.fillText(banner.text, 0, 0);
      ctx.restore();
    }
    if (state === 'run' && playerZ < 6 && !AUTO) {
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 6);
      ctx.font = '800 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
      ctx.fillText('←  drag to steer  →', W / 2, H * 0.9);
      ctx.globalAlpha = 1;
    }
  }

  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const sx = shake > 0 ? (R0() - 0.5) * shake * 14 : 0, sy = shake > 0 ? (R0() - 0.5) * shake * 14 : 0;
    ctx.save(); ctx.translate(sx, sy);
    drawSky();
    if (lvl) {
      drawRoad();
      const items = [];
      for (const e of lvl.ev) {
        if (e.z < camZ - 1 || e.z > camZ + 140) continue;
        if (e.type === 'gate') items.push([e.z, () => drawGate(e)]);
        else if (e.type === 'saw') items.push([e.z, () => drawSaw(e)]);
        else if (e.type === 'squad') items.push([e.z, () => drawSquad(e)]);
      }
      items.push([lvl.boss.z, drawBoss]);
      items.push([playerZ, drawCrowd]);
      items.sort((a, b) => b[0] - a[0]);
      for (const it of items) it[1]();
      drawBolts();
      drawParts();
    }
    ctx.restore();
    drawHud();
  }

  // ------------------------------------------------------------------ menus
  const $ = id => document.getElementById(id);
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
    $('menu').classList.remove('hidden');
    newLevel(); banner = null;
    refreshMenu();
  }
  function startGame() {
    Snd.init(); Snd.click();
    $('menu').classList.add('hidden');
    $('result').classList.add('hidden');
    newLevel();
    state = 'run'; stateT = 0;
    Snd.musicOn();
  }
  function showResult(won) {
    $('rTitle').textContent = won ? 'LEVEL CLEAR!' : 'STEVE GOT GLITCHED!';
    $('rSub').textContent = won ? 'Your army beat the Glitch Boss with ' + count + ' robots left.' : 'Try the other gates, or buy upgrades and try again.';
    $('rCoins').textContent = earned;
    $('rNext').textContent = won ? 'NEXT LEVEL' : 'TRY AGAIN';
    $('result').classList.remove('hidden');
    if (earned > 0) Snd.coin();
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
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    update(dt);
    render();
  }
  requestAnimationFrame(frame);
  window.__game = { get state() { return state; }, get count() { return count; }, get level() { return save.level; }, get z() { return playerZ; } };
})();
