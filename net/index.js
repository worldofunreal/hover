// Browser client for the hover-net lockstep relay. No dependencies.
//
//   import { connect } from './net/index.js';
//   const net = connect('arena', onFrame, onStatus);
//   net.configure(0, 6);                 // lesson, target count -> resets tick for everyone
//   net.send({ gas: 1, yaw: 0, pitch: 0, roll: 0 });   // call every frame, latest wins
//   net.close();
//
// onFrame({ tick, players, lesson, count }) fires at 50 Hz. `players` is sorted
// by id and every `u` is {gas,yaw,pitch,roll} in -1..1. A join or a configure
// makes the server restart at tick 0, so watch for `tick <= lastTick` to reset
// interpolated state. onStatus(true|false) reports the socket, nothing else;
// reconnecting is the game's decision.

const PORT = 8787;
const SEND_MS = 20;
const KEYS = ['gas', 'yaw', 'pitch', 'roll'];
const OPEN = 1;

function stick(v) {
  v = +v;
  if (!Number.isFinite(v)) return 0;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function clampInt(v, lo, hi) {
  v = Math.round(+v);
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function decodeU(a) {
  const u = { gas: 0, yaw: 0, pitch: 0, roll: 0 };
  if (!Array.isArray(a)) return u;
  for (let i = 0; i < 4; i++) {
    const v = +a[i];
    u[KEYS[i]] = Number.isFinite(v) ? v / 100 : 0;
  }
  return u;
}

export function connect(room, onFrame, onStatus) {
  room = String(room || '').trim().toLowerCase();

  let ws = null;
  let timer = 0;
  let closed = false;
  let wire = null;
  let config = null;

  const client = {
    id: '',
    send,
    configure,
    close,
  };

  function send(u) {
    if (!u) return;
    wire = '{"t":"i","u":[' + stick(u.gas) + ',' + stick(u.yaw) + ',' + stick(u.pitch) + ',' + stick(u.roll) + ']}';
  }

  function configure(lesson, count) {
    config = '{"t":"c","lesson":' + clampInt(lesson, 0, 7) + ',"count":' + clampInt(count, 32, 1000000) + '}';
    if (ws && ws.readyState === OPEN) ws.send(config);
  }

  function flush() {
    if (ws && ws.readyState === OPEN && wire) ws.send(wire);
  }

  function report(ok) {
    if (onStatus) onStatus(ok);
  }

  function teardown() {
    if (closed) return;
    closed = true;
    if (timer) {
      clearInterval(timer);
      timer = 0;
    }
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch (e) {
        /* already gone */
      }
      ws = null;
    }
    client.id = '';
    report(false);
  }

  function close() {
    teardown();
  }

  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const host = location.hostname || 'localhost';

  try {
    ws = new WebSocket(scheme + '://' + host + ':' + PORT);
  } catch (e) {
    report(false);
    return client;
  }

  ws.onopen = function () {
    ws.send('{"t":"j","r":' + JSON.stringify(room) + '}');
    if (config) ws.send(config);
    timer = setInterval(flush, SEND_MS);
  };

  ws.onmessage = function (ev) {
    let m;
    try {
      m = JSON.parse(ev.data);
    } catch (e) {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'w') {
      client.id = String(m.id || '');
      report(true);
      return;
    }
    if (m.t === 'x') {
      console.warn('[hover-net] ' + (m.why || 'rejected'));
      return;
    }
    if (m.t !== 'f' || !onFrame) return;
    const src = Array.isArray(m.players) ? m.players : [];
    const players = new Array(src.length);
    for (let i = 0; i < src.length; i++) {
      players[i] = { id: String(src[i] && src[i].id), u: decodeU(src[i] && src[i].u) };
    }
    onFrame({
      tick: m.tick | 0,
      players: players,
      lesson: m.lesson | 0,
      count: m.count | 0,
    });
  };

  ws.onclose = teardown;
  ws.onerror = function () {
    if (ws) ws.close();
  };

  return client;
}
