// Hover — app entry. Owns the loop, the input, the run state and the module wiring.
// Physics/lessons/rendering/HUD/live link live in ../{flight,game,scene,show,ui,net}.

import { initFlight } from '../flight/index.js';
import { makeGame, controls, sound } from '../game/index.js';
import { makeScene } from '../scene/index.js';
import { makeShow } from '../show/index.js';
import { makeUI } from '../ui/index.js';
import { connect } from '../net/index.js';
import './style.css';

const DT = 0.02;
const MAX_STEPS = 5;
const MAX_CATCHUP = 8;
const LESSON_COUNT = 8;
const SPAWN_GAP = 4;
const REC_CAP = 6000;
const DEAD = 0.15;
const UI_MS = 80;
const SEND_S = 0.02;

const SPECIAL = new Set(['Escape', 'KeyR', 'KeyC', 'KeyP', 'F1']);
const BLOCK = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

const ZERO = { gas: 0, yaw: 0, pitch: 0, roll: 0 };
const PUBLIC_SOLO = new URLSearchParams(location.search).get('solo') === '1';

let flightStep = null;
let scn = null;
let showFn = null;
let uiFn = null;
let net = null;
let soundFactory = typeof sound === 'function' ? sound : null;

const keys = new Set();
let touch = null;
let prevU = null;
let lastInput = ZERO;

let i = 0;
let paused = false;
let fpv = false;
let count = 32;
let simT = 0;
let game = null;
let targets = [];
let title = '';
let k = 0;
let goal = '';
let message = '';
let done = false;

let acc = 0;
let last = 0;
let fps = 60;
let lastUi = 0;
let lastSend = 0;
let audioFn = null;

const solo = spawn(0, 1);
const players = new Map();
const remoteU = new Map();
const peerArr = [];
let netId = '';
let connected = false;
let netTick = -1;

const rec = [];
let recStart = null;
let rep = null;

const bannerEl = document.createElement('div');
bannerEl.id = 'banner';
let bannerText = '';
let bannerUntil = 0;

addEventListener('error', (e) => showFatal(e.error || e.message));
addEventListener('unhandledrejection', (e) => showFatal(e.reason));
boot().catch(showFatal);

// ---------------------------------------------------------------- boot

async function boot() {
  if (document.readyState === 'loading') {
    await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  }
  document.body.appendChild(bannerEl);

  const canvas = document.getElementById('world');
  if (!canvas) throw new Error('Falta el canvas #world en la pagina');

  flightStep = requireFn(await call(initFlight, 'flight/initFlight'), 'step', 'flight/initFlight');

  scn = call(makeScene, 'scene/makeScene', canvas);
  if (!scn || typeof scn.draw !== 'function') throw new Error('scene/makeScene debe devolver { scene, camera, draw }');
  scn.draw = scn.draw.bind(scn);

  showFn = asFn(call(makeShow, 'show/makeShow', scn.scene), 'updateShow');
  uiFn = asFn(call(makeUI, 'ui/makeUI', action), 'updateUI');
  if (PUBLIC_SOLO) document.getElementById('hover-hud')?.classList.add('is-solo');

  if (typeof makeGame !== 'function') throw new Error('game/makeGame no es una funcion');
  if (typeof controls !== 'function') throw new Error('game/controls no es una funcion');

  setLesson(0, false);

  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', clearKeys);
  addEventListener('pointerdown', unlockAudio);
  addEventListener('resize', onResize);
  addEventListener('gamepadconnected', (e) => flash('mando ' + String((e.gamepad && e.gamepad.id) || '').slice(0, 18)));
  addEventListener('visibilitychange', () => {
    if (document.hidden) clearKeys();
    last = 0;
    acc = 0;
  });
  onResize();

  requestAnimationFrame(frame);
  window.HOVER_BOOTED = true;

  const splash = document.getElementById('boot');
  if (splash) {
    splash.classList.add('gone');
    setTimeout(() => splash.remove(), 400);
  }
  flash('esc menu · r reinicio · c camara · p repeticion');
}

function call(fn, label, ...args) {
  if (typeof fn !== 'function') throw new Error('No existe ' + label);
  try {
    return fn(...args);
  } catch (err) {
    throw new Error(label + ' fallo: ' + msg(err));
  }
}

function requireFn(v, key, label) {
  const f = typeof v === 'function' ? v : v && typeof v[key] === 'function' ? v[key].bind(v) : null;
  if (!f) throw new Error(label + ' no devuelve una funcion');
  return f;
}

function asFn(v, key) {
  return typeof v === 'function' ? v : v && typeof v[key] === 'function' ? v[key].bind(v) : null;
}

function msg(err) {
  return (err && (err.stack || err.message)) || String(err);
}

let fatalEl = null;

function showFatal(err) {
  console.error(err);
  if (!fatalEl) {
    fatalEl = document.createElement('div');
    fatalEl.id = 'fatal';
    fatalEl.innerHTML =
      '<strong>HOVER no pudo iniciar</strong><pre></pre><small>Construye desde la carpeta del proyecto con ' +
      '<code>npm run build</code> y abre <code>dist/index.html</code>. Si falta un modulo, revisa su archivo fuente.</small>';
    document.body.appendChild(fatalEl);
  }
  fatalEl.querySelector('pre').textContent = msg(err);
}

// ---------------------------------------------------------------- state

function spawn(index, total) {
  return {
    x: (index - (total - 1) / 2) * SPAWN_GAP,
    y: 0.15,
    z: 10,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    rpm: 0,
    battery: 1,
    crashed: false,
  };
}

function copy(dst, src) {
  for (const key in src) dst[key] = src[key];
  return dst;
}

function clone(src) {
  return copy({}, src);
}

// flight/lessons are free to hang extra fields off a state object, so a reset has
// to wipe it instead of overwriting the known keys on top of the leftovers.
function hardReset(st, src) {
  for (const key of Object.keys(st)) delete st[key];
  return copy(st, src || spawn(0, 1));
}

function local() {
  return (connected && players.get(netId)) || solo;
}

function onResize() {
  if (scn && typeof scn.resize === 'function') {
    try {
      scn.resize(innerWidth, innerHeight);
    } catch (err) {
      console.warn('scene/resize', err);
    }
  }
}

// ---------------------------------------------------------------- lessons / actions

function setLesson(n, broadcast) {
  i = Math.max(0, Math.min(LESSON_COUNT - 1, n | 0));
  // UI lessons are 1-based: 4 = Inspección, 5 = Puertas FPV, both fly first person.
  fpv = i === 3 || i === 4;
  resetPractice();
  if (broadcast && connected && net) net.configure(i, count);
}

function freshGame() {
  const g = makeGame(i);
  if (!g || typeof g.update !== 'function') throw new Error('game/makeGame debe devolver { targets, title, update }');
  g.update = g.update.bind(g);
  game = g;
  targets = g.targets || [];
  title = g.title || '';
  k = 0;
  goal = '';
  message = '';
  done = false;
}

function resetPractice() {
  stopReplay();
  freshGame();
  rec.length = 0;
  recStart = null;
  prevU = null;
  lastInput = ZERO;
  acc = 0;
  // While online the room owns the drones, the tick and the clock: never reset them here.
  if (!connected) {
    hardReset(solo);
    solo.id = '';
    simT = 0;
    players.clear();
    remoteU.clear();
    netTick = -1;
  }
  lastUi = 0;
  pushUi();
}

function pushUi() {
  if (!uiFn) return;
  uiFn({
    s: local(),
    i: i,
    k: k,
    targets: targets,
    t: simT,
    fpv: fpv,
    paused: paused,
    title: title,
    goal: goal,
    message: message,
    peers: connected ? peerArr.length : 0,
    count: count,
    connected: connected,
    fps: Math.round(fps),
    u: lastInput,
    done: done,
  });
}

function action(name, value) {
  switch (name) {
    case 'lesson':
      paused = false;
      setLesson(Number(value), true);
      break;
    case 'next':
      paused = false;
      setLesson((i + 1) % LESSON_COUNT, true);
      break;
    case 'pause':
      paused = typeof value === 'boolean' ? value : !paused;
      clearKeys();
      prevU = null;
      lastInput = ZERO;
      break;
    case 'reset':
      // Online a local reset would desync us from the room, so ask the room to restart.
      if (connected) {
        if (net) net.configure(i, count);
        flash('reinicio pedido a la sala');
        break;
      }
      resetPractice();
      flash('listo');
      break;
    case 'camera':
      fpv = !fpv;
      break;
    case 'room':
      if (PUBLIC_SOLO) {
        flash('el prototipo público es en solitario');
        break;
      }
      joinRoom(value);
      break;
    case 'count':
      count = Math.max(32, Math.min(1000000, Number(value) | 0));
      if (connected && net) net.configure(i, count);
      break;
    case 'touch':
      touch = value && typeof value === 'object' ? value : null;
      break;
  }
}

function onKeyDown(e) {
  unlockAudio();
  const typed = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (typed) {
    if (e.code === 'Escape') e.target.blur();
    return;
  }
  if (BLOCK.has(e.code)) e.preventDefault();
  if (SPECIAL.has(e.code)) {
    if (e.repeat) return;
    if (e.code === 'Escape') action('pause');
    else if (e.code === 'KeyR') action('reset');
    else if (e.code === 'KeyC') action('camera');
    else if (e.code === 'KeyP') startReplay();
    else flash(paused ? 'esc cierra el menu' : 'esc menu · r reinicio · c camara · p repeticion');
    return;
  }
  keys.add(e.code);
}

function onKeyUp(e) {
  keys.delete(e.code);
}

function clearKeys() {
  keys.clear();
  touch = null;
}

// ---------------------------------------------------------------- input

function readInput() {
  let u = controls(keys, touch, prevU) || lastInput;
  prevU = u;
  const pad = padAxes();
  if (pad) u = { gas: pad.gas || u.gas, yaw: pad.yaw || u.yaw, pitch: pad.pitch || u.pitch, roll: pad.roll || u.roll };
  lastInput = u;
  return u;
}

function padAxes() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : null;
  if (!pads) return null;
  for (const g of pads) {
    if (!g || !g.axes) continue;
    const gas = trig(g, 7) - trig(g, 6);
    const yaw = dz(g.axes[0]);
    const pitch = -dz(g.axes[1]);
    const roll = dz(g.axes[2]);
    if (gas || yaw || pitch || roll) return { gas: clamp1(gas), yaw, pitch, roll };
  }
  return null;
}

function trig(g, n) {
  const b = g.buttons && g.buttons[n];
  if (!b) return 0;
  return b.value ? clamp1(b.value) : b.pressed ? 1 : 0;
}

function dz(v) {
  v = v || 0;
  return Math.abs(v) > DEAD ? clamp1(v) : 0;
}

function clamp1(v) {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

const padPrev = [];

function pollPadButtons() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : null;
  if (!pads) return;
  for (const g of pads) {
    if (!g || !g.buttons) continue;
    edge(g, 9, 'pause');
    edge(g, 2, 'camera');
    edge(g, 3, 'reset');
    edge(g, 0, 'next');
    return;
  }
}

function edge(g, n, name) {
  const b = g.buttons[n];
  const down = !!(b && b.pressed);
  if (down && !padPrev[n]) action(name);
  padPrev[n] = down;
}

function unlockAudio() {
  if (audioFn || !soundFactory) return;
  try {
    const a = soundFactory();
    audioFn = typeof a === 'function' ? a : a && typeof a.update === 'function' ? a.update.bind(a) : null;
  } catch (err) {
    console.warn('audio no disponible', err);
    soundFactory = null;
  }
}

// ---------------------------------------------------------------- replay

function record(u) {
  if (rec.length >= REC_CAP) return;
  if (!recStart) recStart = clone(local());
  rec.push({ gas: u.gas, yaw: u.yaw, pitch: u.pitch, roll: u.roll });
}

function startReplay() {
  if (connected) {
    flash('repeticion no disponible en linea');
    return;
  }
  if (rep) {
    stopReplay();
    flash('grabacion nueva');
    return;
  }
  if (rec.length < 15 || !recStart) {
    flash('nada que repetir · vuela y pulsa p');
    return;
  }
  rep = { snap: clone(local()), idx: 0, t: simT };
  hardReset(local(), recStart);
  paused = false;
  prevU = null;
  acc = 0;
}

function stopReplay() {
  if (!rep) return;
  const snap = rep.snap;
  const t = rep.t;
  rep = null;
  hardReset(local(), snap);
  simT = t;
  recStart = null;
  rec.length = 0;
  prevU = null;
  acc = 0;
  lastInput = ZERO;
}

// ---------------------------------------------------------------- loop

function frame(now) {
  requestAnimationFrame(frame);
  if (!last) last = now;
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.1;

  pollPadButtons();

  if (connected) {
    // The menu stays usable online: the room keeps simulating, we just hold the sticks neutral.
    const u = paused ? ZERO : readInput();
    if (paused) lastInput = ZERO;
    if (net && now / 1000 - lastSend >= SEND_S) {
      lastSend = now / 1000;
      try {
        net.send(u);
      } catch (err) {
        console.warn('envio fallido', err);
      }
    }
  } else if (!paused) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < MAX_STEPS) {
      tickSolo();
      acc -= DT;
      n++;
    }
    if (acc > DT * MAX_STEPS) acc = 0;
  }

  render(now);
}

function tickSolo() {
  const s = local();
  if (rep) {
    const u = rec[rep.idx];
    if (!u || s.crashed) {
      stopReplay();
      flash('fin de la repeticion');
      return;
    }
    rep.idx++;
    flightStep(s, u, i, simT);
    simT += DT;
    return;
  }
  const u = readInput();
  if (!s.crashed) {
    record(u);
    flightStep(s, u, i, simT);
  }
  evaluate(s, u);
  simT += DT;
}

function evaluate(s, u) {
  const r = game.update(s, u, simT);
  targets = game.targets || targets;
  if (!r) return;
  if (typeof r.k === 'number') k = r.k | 0;
  goal = r.goal || '';
  message = r.message || '';
  done = !!r.done;
  if (r.title) title = r.title;
}

function render(now) {
  const s = local();
  peerArr.length = 0;
  if (connected) {
    for (const [id, st] of players) if (id !== netId) peerArr.push(st);
  }
  if (showFn) showFn(i, simT, count);
  scn.draw(s, i, targets, k, simT, fpv, peerArr);
  if (audioFn && !paused) audioFn(s);
  if (now - lastUi >= UI_MS) {
    lastUi = now;
    drawBanner(now);
    pushUi();
  }
}

function drawBanner(now) {
  let text = rep ? 'repeticion' : connected ? 'en linea · ' + (peerArr.length + 1) + ' drones' : '';
  if (!text && now < bannerUntil) text = bannerText;
  if (bannerEl.textContent !== text) bannerEl.textContent = text;
}

function flash(text, ms) {
  bannerText = text;
  bannerUntil = performance.now() + (ms || 2600);
}

// ---------------------------------------------------------------- net

let netSeq = 0;

function joinRoom(name) {
  name = sanitize(name);
  // Bump the room generation first: a late callback from the socket we are about to
  // close must not flip us back online.
  const mine = ++netSeq;
  paused = false;
  if (net) {
    try {
      net.close();
    } catch (err) {
      console.warn('cierre de sala', err);
    }
    net = null;
  }
  const was = connected;
  connected = false;
  netId = '';
  resetPractice();
  if (!name) {
    flash(was ? 'saliste de la sala · practica' : 'modo practica');
    return;
  }
  let conn = null;
  try {
    conn = connect(
      name,
      (f) => {
        if (mine === netSeq) onFrame(f);
      },
      (ok) => {
        if (mine === netSeq) onStatus(ok);
      }
    );
  } catch (err) {
    conn = null;
    flash('la sala no respondio');
    console.warn('connect fallo', err);
    return;
  }
  net = conn;
  netId = (conn && conn.id) || '';
  if (conn) conn.configure(i, count);
  flash('entrando en ' + name);
}

function sanitize(name) {
  return String(name == null ? '' : name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .slice(0, 32);
}

function onStatus(ok) {
  const live = netId ? players.get(netId) : null;
  connected = !!ok;
  if (connected) {
    if (net && net.id) netId = net.id;
    netTick = -1;
    flash('conectado · el servidor marca el ritmo');
  } else {
    // Dropping to solo hands the drone we were flying back to the local sim, no teleport.
    hardReset(solo, live ? clone(live) : spawn(0, 1));
    solo.id = '';
    players.clear();
    remoteU.clear();
    netTick = -1;
    simT = 0;
    lastInput = ZERO;
    lastUi = 0;
    pushUi();
    flash('sin conexion · modo practica');
  }
}

function onFrame(f) {
  if (!f || !Array.isArray(f.players)) return;
  if (net && net.id && net.id !== netId) netId = net.id;
  const tick = f.tick | 0;
  if (typeof f.lesson === 'number' && (f.lesson | 0) !== i) setLesson(f.lesson, false);
  if (typeof f.count === 'number' && f.count >= 1) count = f.count | 0;

  const list = f.players;
  if (tick === 0 || tick < netTick) syncReset(list);
  for (let n = 0; n < list.length; n++) {
    const p = list[n];
    if (!p || !p.id) continue;
    if (!players.has(p.id)) players.set(p.id, copy(spawn(n, list.length), { id: p.id }));
    remoteU.set(p.id, normU(p.u));
  }
  let steps = tick - netTick;
  if (steps < 1) steps = 1;
  if (steps > MAX_CATCHUP) steps = MAX_CATCHUP;
  for (let n = 0; n < steps; n++) stepNet(list);
  netTick = tick;

  for (const id of players.keys()) {
    if (!listed(list, id)) {
      players.delete(id);
      remoteU.delete(id);
    }
  }
}

function listed(list, id) {
  for (let n = 0; n < list.length; n++) if (list[n] && list[n].id === id) return true;
  return false;
}

function normU(u) {
  if (!u) return null;
  return { gas: clamp1(u.gas || 0), yaw: clamp1(u.yaw || 0), pitch: clamp1(u.pitch || 0), roll: clamp1(u.roll || 0) };
}

function syncReset(list) {
  // The room restarted: lesson progress, targets and HUD start over with it.
  freshGame();
  rec.length = 0;
  recStart = null;
  prevU = null;
  acc = 0;
  lastInput = ZERO;
  for (let n = 0; n < list.length; n++) {
    const p = list[n];
    if (!p || !p.id) continue;
    let st = players.get(p.id);
    if (!st) {
      st = {};
      players.set(p.id, st);
    }
    hardReset(st, spawn(n, list.length));
    st.id = p.id;
  }
  simT = 0;
  netTick = 0;
  lastUi = 0;
  pushUi();
}

function stepNet(list) {
  for (let n = 0; n < list.length; n++) {
    const p = list[n];
    if (!p || !p.id) continue;
    const st = players.get(p.id);
    if (!st) continue;
    const u = remoteU.get(p.id) || ZERO;
    if (!st.crashed) flightStep(st, u, i, simT);
    if (p.id === netId) {
      lastInput = u;
      evaluate(st, u);
    }
  }
  simT += DT;
}
