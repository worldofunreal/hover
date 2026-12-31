// Hover flight core: fixed 0.02s tick, 4 substeps, scalar WASM dynamics.
// All state lives in `s` — no module-level accumulators. Dynamics come only
// from flight.wasm; there is no JS twin to desync against.
import bytes from './flight.wasm';

const G = 9.81;
const TMAX = 19.62;            // thrust(1) -> 2 G at 1 kg
const H = 0.005;               // substep (0.02 / 4)
const PAD = 0.15;              // start height / ground plane
const LAND = 1.9;              // max safe descent speed, m/s
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => (a + Math.PI) % TAU - Math.PI;

// Craft feel per lesson. Units: vstick m/s at full stick, tilt/k in radians and
// radians-per-second, yaw/roll/pitch rates rad/s, max = hard attitude clamp.
// 0/1: original arcade quad. 2/3: survey — heavier, slower, less tilt.
// 4: micro whoop — nimble tilt and yaw. 5: acro — rate mode, full flips.
const FEEL = [
  { vstick: 5, tilt: 0.45, k: 0.23, gain: 3.5, rate: 2.4, yaw: 1.5, max: 1.4 },
  { vstick: 5, tilt: 0.45, k: 0.23, gain: 3.5, rate: 2.4, yaw: 1.5, max: 1.4 },
  { vstick: 3.5, tilt: 0.28, k: 0.17, gain: 2.1, rate: 1.5, yaw: 0.9, max: 0.8 },
  { vstick: 3.5, tilt: 0.28, k: 0.17, gain: 2.1, rate: 1.5, yaw: 0.9, max: 0.8 },
  { vstick: 0, tilt: 0.75, k: 0.23, gain: 5, rate: 3.4, yaw: 2.4, max: 1.2 },
  { acro: 1, roll: 3.6, pitch: 2.8, yaw: 2.8 },
];
const NEED = ['motor', 'rate', 'thrust', 'drag', 'control'];
let X = null;

function sub(s, u, i, t) {
  const f = FEEL[i] || FEEL[0];
  const gas = clamp(u.gas || 0, -1, 1);

  // Parked: rests only when gas is off and it is sitting still on the pad.
  if (gas <= 0 && s.y <= PAD + 1e-3 && Math.abs(s.vy) < 0.3) {
    s.y = PAD;
    s.vx = s.vy = s.vz = 0;
    s.pw = s.rw = s.yw = 0;
    s.pitch = X.rate(s.pitch, 0, H);
    s.roll = X.rate(s.roll, 0, H);
    s.rpm = X.motor(s.rpm, 0, H);
    return;
  }

  const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw);
  const vf = sy * s.vx - cy * s.vz;  // speed along the nose (forward = -Z at yaw 0)
  const vr = cy * s.vx + sy * s.vz;  // speed to the right

  // --- attitude targets
  s.yw = X.rate(s.yw, clamp(u.yaw || 0, -1, 1) * f.yaw, H);
  if (f.acro) {
    s.rw = X.rate(s.rw, clamp(u.roll || 0, -1, 1) * f.roll, H);
    s.pw = X.rate(s.pw, clamp(u.pitch || 0, -1, 1) * f.pitch, H);
  } else if (f.vstick > 0) {
    // assisted: stick commands lateral speed, damped by the current velocity
    const pT = X.control((u.pitch || 0) * f.vstick - vf, f.k, f.tilt);
    const rT = X.control((u.roll || 0) * f.vstick - vr, f.k, f.tilt);
    s.pw = X.rate(s.pw, X.control(pT - s.pitch, f.gain, f.rate), H);
    s.rw = X.rate(s.rw, X.control(rT - s.roll, f.gain, f.rate), H);
  } else {
    // direct tilt: stick is the attitude target
    s.pw = X.rate(s.pw, X.control((u.pitch || 0) * f.tilt - s.pitch, f.gain, f.rate), H);
    s.rw = X.rate(s.rw, X.control((u.roll || 0) * f.tilt - s.roll, f.gain, f.rate), H);
  }
  s.yaw = wrap(s.yaw + s.yw * H);
  if (f.acro) {
    s.pitch = wrap(s.pitch + s.pw * H);
    s.roll = wrap(s.roll + s.rw * H);
  } else {
    s.pitch = clamp(s.pitch + s.pw * H, -f.max, f.max);
    s.roll = clamp(s.roll + s.rw * H, -f.max, f.max);
  }

  // --- throttle: hover + vertical-speed feedforward, de-rated by tilt
  const sp = Math.sin(s.pitch), cp = Math.cos(s.pitch);
  const sr = Math.sin(s.roll), cr = Math.cos(s.roll);
  const up = cp * cr;                       // thrust vector up component
  const hover = (G + 4 * (gas * 1.65 - s.vy)) / (TMAX * Math.max(up, 0.4));
  const rpmT = s.battery > 0
    ? clamp(f.acro ? Math.sqrt((1 + gas) / 2) : Math.sqrt(Math.max(0, hover)), 0, 1)
    : 0;
  s.rpm = clamp(X.motor(s.rpm, rpmT, H), 0, 1);

  // --- forces: body tilt rotated by yaw
  const T = X.thrust(s.rpm);
  const fwd = sp * cr, right = sr;
  const wx = i === 2 ? 0.8 + 1.4 * Math.sin(t * 0.4) : 0;
  const wz = i === 2 ? 1.1 * Math.cos(t * 0.31) : 0;
  s.vx += (cy * right + sy * fwd) * T * H + X.drag(s.vx, wx) * H;
  s.vy += (up * T - G) * H + X.drag(s.vy, 0) * H;
  s.vz += (sy * right - cy * fwd) * T * H + X.drag(s.vz, wz) * H;
  s.x += s.vx * H; s.y += s.vy * H; s.z += s.vz * H;

  // soft airfield bounds
  if (s.x > 75) { s.x = 75; s.vx = Math.min(0, s.vx); }
  if (s.x < -75) { s.x = -75; s.vx = Math.max(0, s.vx); }
  if (s.z > 75) { s.z = 75; s.vz = Math.min(0, s.vz); }
  if (s.z < -75) { s.z = -75; s.vz = Math.max(0, s.vz); }

  // --- ground contact
  if (s.y <= PAD) {
    s.y = PAD;
    const lat = Math.hypot(s.vx, s.vz);
    if (s.vy < -LAND || lat > 2.2 || Math.abs(s.roll) > 0.5 || Math.abs(s.pitch) > 0.5) {
      s.crashed = true;
      s.vx = s.vy = s.vz = 0;
      s.pw = s.rw = s.yw = 0;
    } else {
      if (s.vy < 0) s.vy = 0;
      s.vx *= 0.9; s.vz *= 0.9;
      s.pw = s.rw = 0;
      s.pitch = X.rate(s.pitch, 0, H * 3);
      s.roll = X.rate(s.roll, 0, H * 3);
    }
  }
}

function step(s, u, i, t) {
  if (!X) throw new Error('flight: await initFlight() before step()');
  s.pw = s.pw || 0; s.rw = s.rw || 0; s.yw = s.yw || 0;
  if (s.crashed) {
    s.rpm = X.motor(s.rpm, 0, 0.02);
    s.vx = s.vy = s.vz = 0;
    if (s.y < PAD) s.y = PAD;
    return s;
  }
  for (let n = 0; n < 4; n++) sub(s, u, i, t);
  s.battery = Math.max(0, s.battery - 0.02 * (0.001 + 0.005 * s.rpm * s.rpm));
  return s;
}

export async function initFlight() {
  const mod = await WebAssembly.instantiate(
    decodeWasm(bytes),
    {},
  );
  const e = mod.instance.exports;
  const missing = NEED.filter((k) => typeof e[k] !== 'function');
  if (missing.length) throw new Error('flight.wasm missing export(s): ' + missing.join(', '));
  X = { motor: e.motor, rate: e.rate, thrust: e.thrust, drag: e.drag, control: e.control };
  return step;
}

function decodeWasm(source) {
  if (source instanceof Uint8Array) return source;
  if (typeof source !== 'string') return new Uint8Array(source);
  const comma = source.indexOf(',');
  const base64 = comma >= 0 ? source.slice(comma + 1) : source;
  const binary = atob(base64);
  const result = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
  return result;
}

export { step };
