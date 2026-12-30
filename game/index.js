const DT = 0.02;
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const len3 = (a, b, c) => Math.sqrt(a * a + b * b + c * c);

// yaw del objetivo: +yaw gira a la derecha, 0 mira a -Z.
const yawTo = (s, x, z) => Math.atan2(x - s.x, s.z - z);

// Sugerencia en el marco del drone (no del mundo): +yaw gira a la derecha, yaw 0 mira a -Z.
function axisHint(s, x, y, z) {
  const dx = x - s.x, dy = y - s.y, dz = z - s.z;
  const sy = Math.sin(s.yaw || 0), cy = Math.cos(s.yaw || 0);
  const fwd = dx * sy - dz * cy;
  const side = dx * cy + dz * sy;
  if (Math.abs(dy) >= Math.abs(fwd) && Math.abs(dy) >= Math.abs(side)) return dy > 0 ? 'sube' : 'baja';
  if (Math.abs(fwd) >= Math.abs(side)) return fwd > 0 ? 'adelante' : 'atrás';
  return side > 0 ? 'derecha' : 'izquierda';
}

function status(s) {
  if (s.crashed) return { fatal: true, message: 'Drone caído: reinicia la lección' };
  if (Math.abs(s.x) > 75 || Math.abs(s.z) > 75) return { warn: 'Vuelves al aeródromo' };
  if (s.battery != null && s.battery < 0.2) return { warn: 'Batería ' + Math.round(clamp(s.battery, 0, 1) * 100) + '%' };
  return null;
}

// Ruta de waypoints. stop: x,y,z,r, hold(s), tol(rad), aimTo(idx), vmax, goal, msg, turn
function makeCourse(title, mode, stops, wind) {
  const targets = stops.map(st => ({ x: st.x, y: st.y, z: st.z, r: st.r }));
  const last = stops.length - 1;
  let k = 0, held = 0;

  return {
    title,
    mode,
    wind: wind || null,
    targets,
    update(s) {
      const sp = stops[Math.min(k, last)];
      const st = status(s);
      if (st && st.fatal) return { k: Math.min(k, last), goal: sp.goal, message: st.message, done: false };
      if (k > last) return { k: last, goal: 'Completado', message: '¡Lección superada, sigue a la siguiente!', done: true };

      const pos = sp;
      const pr = sp.r;
      const inside = len3(s.x - pos.x, s.y - pos.y, s.z - pos.z) <= pr;
      let msg = sp.msg;
      // Un target de suelo no se cumple solo por estar cerca en XZ; exige estar posado.
      let ok = inside && !(sp.y < 0.2 && s.y > 0.17);

      if (ok && sp.vmax && len3(s.vx, s.vy, s.vz) > sp.vmax) {
        ok = false;
        msg = 'Frena: entra al aro despacio';
      } else if (ok && sp.tol) {
        const a = sp.aimTo != null ? stops[sp.aimTo] : sp;
        const err = wrap(s.yaw - yawTo(s, a.x, a.z));
        if (Math.abs(err) > sp.tol) {
          ok = false;
          // err > 0 = morro pasado a la derecha del objetivo: hay que girar a la IZQUIERDA.
          msg = (sp.turn || 'Apunta el dron') + ' (' + (err > 0 ? 'gira izquierda' : 'gira derecha') + ')';
        }
      } else if (!ok) {
        msg = msg + ' · ' + axisHint(s, pos.x, pos.y, pos.z);
      }

      if (ok) {
        held += DT;
        if (held >= (sp.hold || 0)) {
          k++;
          held = 0;
          msg = k > last ? '¡Ruta completa!' : '¡Listo! ' + stops[k].msg;
        } else {
          msg = 'Sostén ' + (sp.hold - held).toFixed(1) + ' s';
        }
      } else {
        held = 0;
      }

      const cur = stops[Math.min(k, last)];
      if (st && st.warn) msg = st.warn + ' · ' + msg;
      return { k: Math.min(k, last), goal: cur.goal, message: msg, done: k > last };
    }
  };
}

// Show cronometrado. phase: dur = peso relativo, x,y,z,r, goal, msg, act('wave'|'return')
// El show avanza solo por reloj y se cierra a los 40 s aunque el piloto falle las figuras.
const SHOW_SECONDS = 40;

function makeShow(title, phases) {
  const targets = phases.map(p => ({ x: p.x, y: p.y, z: p.z, r: p.r }));
  const nom = phases.reduce((a, p) => a + p.dur, 0) || 1;
  const rate = nom / SHOW_SECONDS;
  const total = SHOW_SECONDS;
  const hits = new Array(phases.length).fill(0);
  let clock = 0, cur = 0, swings = 0, prevRoll = 0, count = 0, prevPhase = -1;

  return {
    title,
    mode: 'show',
    wind: null,
    duration: total,
    targets,
    update(s) {
      clock += DT;
      const st = status(s);
      // El show corre por reloj: un fallo del piloto no lo detiene ni evita que se cierre a los 40 s.
      if (st && st.fatal && clock < total) return { k: cur, goal: phases[cur].goal, message: st.message, done: false };

      const tn = clock * rate;
      let acc = 0;
      for (let n = 0; n < phases.length; n++) {
        acc += phases[n].dur;
        if (tn < acc) { cur = n; break; }
        cur = n;
      }

      if (cur !== prevPhase) { prevPhase = cur; swings = 0; }

      const ph = phases[cur];
      const on = len3(s.x - ph.x, s.y - ph.y, s.z - ph.z) <= ph.r;
      if (ph.act === 'wave' && Math.abs(s.roll) > 0.2 && s.roll * prevRoll < 0) swings++;
      prevRoll = s.roll;
      if (on && !hits[cur]) { hits[cur] = 1; count++; }

      let msg;
      if (clock >= total) {
        return { k: targets.length - 1, goal: 'Show terminado', message: 'Show cerrado · ' + count + '/' + phases.length + ' figuras', done: true };
      }
      if (ph.act === 'wave') {
        msg = swings >= 4 ? '¡Saludo perfecto!' : on ? 'Saluda: inclínate de lado a lado' : 'Vuelve al foco y saluda';
      } else if (on) {
        msg = '¡Figura dentro! ' + ph.msg;
      } else {
        msg = ph.msg + ' · ' + axisHint(s, ph.x, ph.y, ph.z);
      }
      msg = msg + ' · quedan ' + Math.ceil(total - clock) + ' s';
      if (st && st.warn) msg = st.warn + ' · ' + msg;
      return { k: cur, goal: ph.goal, message: msg, done: false };
    }
  };
}

const PETAL = (cx, cz, r, y, i, n) => {
  const a = -Math.PI / 2 + (TAU * i) / n;
  return { x: +(cx + Math.cos(a) * r).toFixed(2), y, z: +(cz + Math.sin(a) * r).toFixed(2) };
};

function flower(cx, cz, cy, r, n, dur, radius) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = PETAL(cx, cz, r, cy, i, n);
    out.push({ dur, ...p, r: radius, goal: 'Flor ' + (i + 1) + '/' + n, msg: 'Rodea la flor: pétalo ' + (i + 1) });
  }
  return out;
}

function lesson0() {
  return makeCourse('Lección 1 · Despegue y hover', 'pos', [
    { x: 0, y: 1.5, z: 10, r: 0.60, hold: 2, vmax: 0.65, goal: 'Hover a 1.5 m', msg: 'Sube con W y sostén el hover' },
    { x: 0, y: 0.15, z: 10, r: 1, hold: .5, vmax: 1.6, goal: 'Aterrizaje suave', msg: 'Baja con S y aterriza despacio' }
  ]);
}

function lesson1() {
  const sq = [
    { x: -5, y: 2, z: 4, r: 1.6 },
    { x: 5, y: 2, z: 4, r: 1.6 },
    { x: 5, y: 2, z: -6, r: 1.6 },
    { x: -5, y: 2, z: -6, r: 1.6 }
  ];
  const stops = [{ x: 0, y: 2, z: 8, r: 1.6, hold: 1, goal: 'Sube a 2 m', msg: 'Despega hasta el aro de salida' }];
  for (let i = 0; i < sq.length; i++) {
    stops.push({
      ...sq[i],
      hold: 0.8,
      tol: 0.5,
      aimTo: 1 + ((i + 1) % sq.length),
      turn: 'Apunta a la esquina siguiente',
      goal: 'Cuadrado ' + (i + 1) + '/4',
      msg: 'Llega a la esquina ' + (i + 1) + ' y mira la siguiente'
    });
  }
  return makeCourse('Lección 2 · Orientación: el cuadrado', 'pos', stops);
}

function lesson2() {
  return makeCourse('Lección 3 · Deriva lateral con viento', 'alt', [
    { x: 0, y: 2.5, z: 0, r: 1.9, hold: 1.5, goal: 'Aguanta 2.5 m', msg: 'Sube a 2.5 m y frena la deriva' },
    { x: -7, y: 2.5, z: 0, r: 2.0, hold: 1.5, goal: 'Lado izquierdo', msg: 'Deriva a la izquierda contra el viento' },
    { x: 7, y: 2.5, z: 0, r: 2.0, hold: 1.5, goal: 'Lado derecho', msg: 'Cruza hasta la derecha' },
    { x: 0, y: 2.5, z: 0, r: 2.0, hold: 2, goal: 'Centro de nuevo', msg: 'Vuelve al centro y sostén' }
  ], { x: 0.9, z: 0.15, label: 'viento lateral' });
}

function lesson3() {
  const ring = 6;
  const orbit = [
    { x: 0, y: 2, z: -6 - ring },
    { x: ring, y: 2, z: -6 },
    { x: 0, y: 2, z: -6 + ring },
    { x: -ring, y: 2, z: -6 }
  ];
  const stops = [
    // Sin tol aqui: aimTo 0 se apuntaria a si mismo (yawTo = atan2(0,0)) y forzaria un yaw 0 arbitrario.
    { x: 0, y: 2, z: -6, r: 2.2, hold: 1, goal: 'Llegar al sujeto', msg: 'Entra al aro del sujeto y sostén' }
  ];
  for (let i = 0; i < orbit.length; i++) {
    stops.push({
      ...orbit[i],
      r: 1.9,
      hold: 1.2,
      tol: 0.4,
      aimTo: 0,
      turn: 'Encara el sujeto del centro',
      goal: 'Órbita ' + (i + 1) + '/4',
      msg: 'Hover en la posición ' + (i + 1) + ' y encaja la cámara en el centro'
    });
  }
  return makeCourse('Lección 4 · Inspección: alinea la cámara', 'pos', stops);
}

function lesson4() {
  const gates = [
    { x: 0, y: 2.2, z: 2 },
    { x: 4, y: 2.2, z: -4 },
    { x: -4, y: 2.2, z: -10 },
    { x: 4, y: 2.2, z: -16 },
    { x: 0, y: 2.2, z: -22 }
  ];
  return makeCourse('Lección 5 · Puertas FPV', 'alt', gates.map((g, i) => ({
    ...g,
    r: 2.1,
    hold: 0,
    goal: 'Puerta ' + (i + 1) + '/5',
    msg: 'Cruza la puerta ' + (i + 1)
  })));
}

function lesson5() {
  const gates = [
    { x: 0, y: 1.6, z: 4 },
    { x: 5, y: 3.2, z: -2 },
    { x: -5, y: 1.4, z: -8 },
    { x: 3, y: 4.2, z: -14 },
    { x: 0, y: 2.4, z: -20 }
  ];
  return makeCourse('Lección 6 · Puertas Acro', 'acro', gates.map((g, i) => ({
    ...g,
    r: 2.2,
    hold: 0,
    goal: 'Puerta ' + (i + 1) + '/5',
    msg: (i === 0 ? 'Acro: sin asistente, sube a 1.6 m' : 'Puerta ' + (i + 1) + ' (' + g.y.toFixed(1) + ' m, solo altura)')
  })));
}

function lesson6() {
  return makeShow('Lección 7 · Ensayo del show', [
    { dur: 6, x: 0, y: 3, z: -6, r: 3.5, goal: 'Salida al centro', msg: 'Sube a 3 m y ve al centro' },
    { dur: 4, x: 0, y: 3, z: -6, r: 3.5, goal: 'Saludo', msg: 'Saluda al público', act: 'wave' },
    ...flower(0, -9, 3.4, 5.5, 6, 3.5, 2.8),
    { dur: 9, x: 0, y: 1.4, z: 9, r: 3.5, goal: 'Regreso a la pista', msg: 'Regresa a la pista y aterriza', act: 'return' }
  ]);
}

function lesson7() {
  return makeShow('Lección 8 · Festival', [
    { dur: 4, x: 0, y: 2.5, z: 4, r: 3.5, goal: 'Desfile de entrada', msg: 'Entra al escenario volando bajo' },
    { dur: 6, x: 0, y: 4.5, z: -8, r: 3.5, goal: 'Ascenso al foco', msg: 'Sube a 4.5 m al foco central' },
    { dur: 5, x: 0, y: 4.5, z: -8, r: 3.5, goal: 'Saludo final', msg: 'Saluda a las gradas', act: 'wave' },
    ...flower(0, -8, 4, 6, 6, 3, 2.8),
    { dur: 7, x: 0, y: 0.6, z: 9, r: 4, goal: 'Regreso y aterrizaje', msg: 'Vuelve a la pista y aterriza', act: 'return' }
  ]);
}

const LESSONS = [lesson0, lesson1, lesson2, lesson3, lesson4, lesson5, lesson6, lesson7];

export function makeGame(i) {
  return LESSONS[clamp(i | 0, 0, 7)]();
}

const DEAD = 0.12;
const R_UP = 0.28;
const R_DOWN = 0.34;

const dz = v => (Math.abs(v) < DEAD ? 0 : v);

function gamepad() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  const pads = navigator.getGamepads();
  for (const g of pads) {
    if (!g || !g.axes) continue;
    const ax = i => dz(clamp(g.axes[i] || 0, -1, 1));
    const btn = i => (g.buttons && g.buttons[i] ? clamp(g.buttons[i].value || 0, 0, 1) : 0);
    const u = {
      gas: clamp(-ax(1) + btn(7) - btn(6), -1, 1),
      yaw: ax(0),
      pitch: -ax(3),
      roll: ax(2)
    };
    if (u.gas || u.yaw || u.pitch || u.roll) return u;
  }
  return null;
}

export function controls(keys, touch, previous) {
  const p = previous || { gas: 0, yaw: 0, pitch: 0, roll: 0 };
  const k = typeof keys !== 'undefined' && typeof keys.has === 'function' ? keys : new Set();

  const has = c => (k.has(c) ? 1 : 0);
  let t = {
    gas: has('KeyW') - has('KeyS'),
    yaw: has('KeyD') - has('KeyA'),
    pitch: has('ArrowUp') - has('ArrowDown'),
    roll: has('ArrowRight') - has('ArrowLeft')
  };

  const gp = gamepad();
  if (gp) t = gp;

  if (touch) {
    for (const a in t) {
      const v = touch[a];
      if (typeof v === 'number' && v !== 0) t[a] = clamp(v, -1, 1);
    }
  }

  const out = { gas: 0, yaw: 0, pitch: 0, roll: 0 };
  for (const a in out) {
    const prev = typeof p[a] === 'number' ? p[a] : 0;
    const target = t[a];
    let v = prev + (target - prev) * (target === 0 ? R_DOWN : R_UP);
    if (Math.abs(v) < 0.01) v = 0;
    out[a] = clamp(v, -1, 1);
  }
  return out;
}

export function sound() {
  let ac = null, out = null, motor = null, cut = null, s1 = null, s2 = null, sub = null;
  let airGain = null, airBp = null, buf = null, wobble = null, nextBeep = 0, wasCrashed = false, dead = false;

  function noiseBuffer() {
    const n = Math.floor(ac.sampleRate * 0.6);
    const b = ac.createBuffer(1, n, ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  function start() {
    const Ctor = typeof AudioContext !== 'undefined' ? AudioContext : (typeof window !== 'undefined' && window.webkitAudioContext);
    if (!Ctor) { dead = true; return false; }
    try {
      ac = new Ctor();
    } catch (e) {
      dead = true;
      return false;
    }
    out = ac.createGain();
    out.gain.value = 0.9;
    out.connect(ac.destination);

    motor = ac.createGain();
    motor.gain.value = 0.0;
    motor.connect(out);

    cut = ac.createBiquadFilter();
    cut.type = 'lowpass';
    cut.frequency.value = 900;
    cut.Q.value = 4;
    cut.connect(motor);

    s1 = ac.createOscillator();
    s1.type = 'sawtooth';
    s1.frequency.value = 40;
    s1.connect(cut);
    s1.start();

    s2 = ac.createOscillator();
    s2.type = 'square';
    s2.frequency.value = 60;
    s2.detune.value = 12;
    const s2g = ac.createGain();
    s2g.gain.value = 0.35;
    s2.connect(s2g);
    s2g.connect(cut);
    s2.start();

    sub = ac.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 20;
    const subg = ac.createGain();
    subg.gain.value = 0.5;
    sub.connect(subg);
    subg.connect(motor);
    sub.start();

    wobble = ac.createOscillator();
    wobble.type = 'sine';
    wobble.frequency.value = 7.3;
    const wob = ac.createGain();
    wob.gain.value = 6;
    wobble.connect(wob);
    wob.connect(s1.frequency);
    wobble.start();

    buf = noiseBuffer();
    airBp = ac.createBiquadFilter();
    airBp.type = 'bandpass';
    airBp.frequency.value = 950;
    airBp.Q.value = 0.8;
    airGain = ac.createGain();
    airGain.gain.value = 0;
    airBp.connect(airGain);
    airGain.connect(out);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(airBp);
    src.start();
    return true;
  }

  function beep(freq, vol) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.value = 0;
    o.connect(g);
    g.connect(out);
    const t = ac.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.linearRampToValueAtTime(0, t + 0.11);
    o.start(t);
    o.stop(t + 0.13);
  }

  function crash() {
    const src = ac.createBufferSource();
    const g = ac.createGain();
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    src.buffer = buf;
    src.connect(lp);
    lp.connect(g);
    g.connect(out);
    const t = ac.currentTime;
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.start(t);
    src.stop(t + 0.6);
  }

  return function (s) {
    if (dead) return;
    if (!ac && !start()) return;
    if (ac.state === 'suspended') ac.resume();

    const rpm = clamp(s.rpm || 0, 0, 1);
    const now = ac.currentTime;
    const f = (36 + rpm * 150) * (1 + 0.02 * Math.sin(now * 6.1));
    const spd = len3(s.vx || 0, s.vy || 0, s.vz || 0);

    s1.frequency.setTargetAtTime(f, now, 0.06);
    s2.frequency.setTargetAtTime(f * 1.51, now, 0.06);
    sub.frequency.setTargetAtTime(f * 0.5, now, 0.06);
    cut.frequency.setTargetAtTime(500 + rpm * 2400, now, 0.08);
    motor.gain.setTargetAtTime(s.crashed ? 0 : 0.02 + rpm * 0.24, now, 0.08);
    airBp.frequency.setTargetAtTime(700 + Math.min(spd, 16) * 90, now, 0.1);
    airGain.gain.setTargetAtTime(0.006 + rpm * 0.02 + Math.min(spd, 16) * 0.0035, now, 0.1);

    if (s.crashed && !wasCrashed) crash();
    wasCrashed = !!s.crashed;

    const bat = s.battery;
    if (bat != null && bat < 0.25 && !s.crashed && rpm > 0.02 && now > nextBeep) {
      const critical = bat < 0.1;
      beep(critical ? 1560 : 1120, critical ? 0.14 : 0.09);
      nextBeep = now + (critical ? 0.55 : 1.2);
    }
  };
}
