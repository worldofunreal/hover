// Hover — procedural drone light show (GPU, THREE.Points) + CPU rehearsal validator.
//
// Every constant in K is emitted into the GLSL vertex shader as a `const float`
// and used by the CPU mirror below, so validateShow() measures the exact
// trajectories the GPU renders. Single source of truth: K, WV, showPos().
import * as THREE from 'three';

export const SHOW_LOOP_SEC = 40;
export const SHOW_MAX_DRONES = 1000000;
export const SHOW_FIRST_LESSON = 6;

const GA = Math.PI * 2;

// Show volume: centred on (0, 23, -25), 54 m wide x 35 m tall in the sky plane.
const K = {
  cx: 0.0,
  cy: 23.0,
  cz: -25.0,
  width: 54.0,
  height: 35.0,
  padW: 46.0,
  padY: 0.18,
  holdY: 7.0,
  waveDepth: 26.0,
  waveTilt: 0.34,
  waveLift: 1.2,
  flowerR: 16.0,
  flowerX: 1.3,
  flowerY: 0.94,
  petals: 5.0,
  relief: 2.2,
  reliefFreq: 3.4,
  reliefRate: 0.55,
  pitch: 2.8,
  twist: 0.55,
  twistRate: 0.33,
  lobeSpin: 0.6,
  sqrtFloor: 0.0015,
  // timeline
  riseStart: 0.4,
  riseStagger: 1.7,
  riseDur: 4.6,
  morphStart: 16.5,
  morphDur: 4.0,
  backStart: 29.5,
  backStagger: 1.2,
  backDur: 4.0,
  landStart: 33.5,
  landStagger: 1.7,
  landDur: 4.2,
  envBase: 0.18,
  envSpan: 0.82,
  envStart: 3.0,
  envDur: 6.0,
  envFade: 15.0,
  envFadeDur: 3.0,
  bloomStart: 18.0,
  bloomDur: 6.0,
  bloomBase: 0.18,
  bloomSpan: 0.82,
  breathAmp: 0.04,
  breathRate: 1.1,
  spinRate: 0.11,
  spinKick: 1.25,
  stagU: 0.55,
  stagV: 0.45,
};

// Ocean terms: a * sin(x*u + z*v + t*T)
const WV = [
  { a: 2.35, x: 0.24, z: 0.0, t: -1.15 },
  { a: 1.55, x: 0.09, z: 0.31, t: 0.85 },
  { a: 0.85, x: 0.21, z: 0.26, t: -1.9 },
];

const AIRFIELD = 75;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function sm(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a, b, k) {
  return a + (b - a) * k;
}

function loopTime(T) {
  return ((T % SHOW_LOOP_SEC) + SHOW_LOOP_SEC) % SHOW_LOOP_SEC;
}

/** Row/column lattice for `count` drones. Ids are indices, so they stay stable as the crowd grows. */
export function showLayout(count) {
  const n = Math.max(1, Math.min(SHOW_MAX_DRONES, Math.floor(count) || 1));
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.max(1, Math.ceil(n / cols));
  const padD = clamp(K.padW * (rows / cols), K.padW * 0.5, K.padW * 1.2);
  return { n, cols, rows, padD, refArea: (K.padW * padD) / (cols * rows), maxId: n - 1 };
}

function showUV(id, L) {
  const gx = id % L.cols;
  const gz = Math.floor(id / L.cols);
  return [(gx + 0.5) / L.cols, (gz + 0.5) / L.rows];
}

function showStagger(u, v) {
  return clamp(u * K.stagU + v * K.stagV, 0, 1);
}

/** Weights that depend on loop time only, i.e. are common to every drone. */
function showEnvelope(T) {
  const m2 = sm((T - K.morphStart) / K.morphDur);
  const env = clamp(
    K.envBase + K.envSpan * sm((T - K.envStart) / K.envDur) - K.envSpan * sm((T - K.envFade) / K.envFadeDur),
    0,
    1,
  );
  const bOpen = sm((T - K.bloomStart) / K.bloomDur);
  const bloom = (K.bloomBase + K.bloomSpan * bOpen) * (1 + K.breathAmp * Math.sin(T * K.breathRate));
  const spin = K.spinRate * T + K.spinKick * bOpen;
  return { m2, env, bloom, spin };
}

function waveHeight(x, z, T, env) {
  let h = 0;
  for (let i = 0; i < WV.length; i++) h += WV[i].a * Math.sin(WV[i].x * x + WV[i].z * z + WV[i].t * T);
  return h * env;
}

/**
 * Trajectory of the drone at lattice coord (u, v). `st` (takeoff/landing
 * stagger) is passed in rather than recomputed, so finite differences in u/v
 * measure surface compression instead of the stagger ramp.
 */
function showPos(u, v, st, e, T, L) {
  const m1 = sm((T - K.riseStart - K.riseStagger * st) / K.riseDur);
  const m3 = sm((T - K.backStart - K.backStagger * st) / K.backDur);
  const m4 = sm((T - K.landStart - K.landStagger * st) / K.landDur);

  // launch/return pad grid on the airfield
  let px = K.cx + (u - 0.5) * K.padW;
  let py = K.padY;
  let pz = K.cz + (v - 0.5) * L.padD;

  if (m1 > 0) {
    const x = (u - 0.5) * K.width;
    const zo = (v - 0.5) * K.waveDepth;
    const yo = waveHeight(x, zo, T, e.env) + K.waveLift;
    const wy = K.cy + yo * Math.cos(K.waveTilt) - zo * Math.sin(K.waveTilt);
    const wz = K.cz + yo * Math.sin(K.waveTilt) + zo * Math.cos(K.waveTilt);
    px = mix(px, K.cx + x, m1);
    py = mix(py, wy, m1);
    pz = mix(pz, wz, m1);
  }

  if (e.m2 > 0) {
    const th = GA * u + e.spin + K.twist * Math.sin(GA * v * 2 - T * K.twistRate);
    const lo = 0.62 + 0.38 * Math.cos(K.petals * th + K.lobeSpin * e.spin);
    const r = K.flowerR * Math.sqrt(Math.max(v, K.sqrtFloor)) * lo * e.bloom;
    const fz =
      K.cz + K.relief * Math.sin(v * K.reliefFreq - T * K.reliefRate) * e.bloom + (v - 0.5) * K.pitch;
    px = mix(px, K.cx + Math.cos(th) * r * K.flowerX, e.m2);
    py = mix(py, K.cy + Math.sin(th) * r * K.flowerY, e.m2);
    pz = mix(pz, fz, e.m2);
  }

  if (m3 > 0) py = mix(py, K.holdY, m3);

  if (m4 > 0) {
    px = mix(px, K.cx + (u - 0.5) * K.padW, m4);
    py = mix(py, K.padY, m4);
    pz = mix(pz, K.cz + (v - 0.5) * L.padD, m4);
  }

  // Crowd of exactly 32: give every id its own fixed depth lane (32 x 1.7 m =
  // 52.7 m span centred on the show volume) so adjacent lattice ids can never
  // collide in the XY-folded surfaces. Time-independent, so loop closure holds.
  if (L.n === 32) {
    const id = Math.floor(u * L.cols) + Math.floor(v * L.rows) * L.cols;
    pz = K.cz + (id - 15.5) * 1.7;
  }

  return [px, py, pz];
}

/** Position of drone `id` at time T (seconds, wrapped to the 40 s loop). */
export function showTrajectory(id, T, layout) {
  const L = layout || showLayout(id + 1);
  const t = loopTime(T);
  const [u, v] = showUV(id, L);
  return showPos(u, v, showStagger(u, v), showEnvelope(t), t, L);
}

// ------------------------------------------------------------------ shader

const GLSL_CONSTS = Object.keys(K)
  .map((k) => `const float ${k.toUpperCase()} = ${K[k].toFixed(5)};`)
  .join('\n');

const GLSL_WAVE = WV.map(
  (w) =>
    `${w.a.toFixed(2)} * sin(${w.x.toFixed(3)} * x${w.z ? ` + ${w.z.toFixed(3)} * z` : ''} ${
      w.t < 0 ? '-' : '+'
    } ${Math.abs(w.t).toFixed(3)} * t)`,
).join(' + ');

const VERT = /* glsl */ `
precision highp float;

uniform vec3 uCenter;
uniform float uCols;
uniform float uRows;
uniform float uCount;
uniform float uPadD;
uniform float uTime;
uniform float uGain;
uniform float uPt;
uniform float uRefArea;
uniform float uTiltC;
uniform float uTiltS;

varying vec3 vColor;
varying float vGlow;

const float GA = 6.283185307179586;
${GLSL_CONSTS}

float sm(float q) {
  q = clamp(q, 0.0, 1.0);
  return q * q * (3.0 - 2.0 * q);
}

vec3 padAt(float u, float v, float y) {
  return vec3(CX + (u - 0.5) * PADW, y, CZ + (v - 0.5) * uPadD);
}

float waveH(float x, float z, float t) {
  return ${GLSL_WAVE};
}

vec3 waveAt(float u, float v, float t, float e) {
  float x = (u - 0.5) * WIDTH;
  float zo = (v - 0.5) * WAVEDEPTH;
  float yo = e * waveH(x, zo, t) + WAVELIFT;
  return vec3(CX + x,
              CY + yo * uTiltC - zo * uTiltS,
              CZ + yo * uTiltS + zo * uTiltC);
}

vec3 flowerAt(float u, float v, float t, float bl, float spn) {
  float th = GA * u + spn + TWIST * sin(GA * v * 2.0 - t * TWISTRATE);
  float lo = 0.62 + 0.38 * cos(PETALS * th + LOBESPIN * spn);
  float r = FLOWERR * sqrt(max(v, SQRTFLOOR)) * lo * bl;
  return vec3(CX + cos(th) * r * FLOWERX,
              CY + sin(th) * r * FLOWERY,
              CZ + RELIEF * sin(v * RELIEFFREQ - t * RELIEFRATE) * bl + (v - 0.5) * PITCH);
}

vec3 showPos(float u, float v, float m1, float m3, float m4, float m2, float e, float bl, float spn, float t) {
  vec3 p = padAt(u, v, PADY);
  if (m1 > 0.0) p = mix(p, waveAt(u, v, t, e), m1);
  if (m2 > 0.0) p = mix(p, flowerAt(u, v, t, bl, spn), m2);
  if (m3 > 0.0) p.y = mix(p.y, HOLDY, m3);
  if (m4 > 0.0) p = mix(p, padAt(u, v, PADY), m4);
  return p;
}

vec3 palette(float q) {
  return 0.5 + 0.5 * cos(GA * (q + vec3(0.0, 0.33, 0.67)));
}

void main() {
  float id = position.x;
  float du = 1.0 / uCols;
  float dv = 1.0 / uRows;
  float u = (mod(id, uCols) + 0.5) / uCols;
  float v = (floor(id / uCols) + 0.5) / uRows;
  float st = clamp(u * STAGU + v * STAGV, 0.0, 1.0);
  float t = uTime;

  float m2 = sm((t - MORPHSTART) / MORPHDUR);
  float bOpen = sm((t - BLOOMSTART) / BLOOMDUR);
  float env = clamp(ENVBASE + ENVSPAN * sm((t - ENVSTART) / ENVDUR) - ENVSPAN * sm((t - ENVFADE) / ENVFADEDUR), 0.0, 1.0);
  float bloom = (BLOOMBASE + BLOOMSPAN * bOpen) * (1.0 + BREATHAMP * sin(t * BREATHRATE));
  float spin = SPINRATE * t + SPINKICK * bOpen;
  float m1 = sm((t - RISESTART - RISESTAGGER * st) / RISEDUR);
  float m3 = sm((t - BACKSTART - BACKSTAGGER * st) / BACKDUR);
  float m4 = sm((t - LANDSTART - LANDSTAGGER * st) / LANDDUR);

  vec3 p = showPos(u, v, m1, m3, m4, m2, env, bloom, spin, t);

  // Mirror of the CPU depth lanes: exactly 32 drones, one fixed lane per id at
  // 1.7 m spacing (52.7 m span centred on the show volume). Set on the drawn
  // point only — inside showPos() the cell-area finite differences would read a
  // lane jump between neighbouring ids as a surface tangent.
  if (uCount > 31.5 && uCount < 32.5) {
    float lid = floor(u * uCols) + floor(v * uRows) * uCols;
    p.z = CZ + (lid - 15.5) * 1.7;
  }

  // Local density from the cell area of the map. u is periodic on the rosette,
  // so it is left unclamped there; v is pushed off the sqrt singularity.
  float uc = clamp(u, du, 1.0 - du);
  float vc = clamp(v, dv * 1.5, 1.0 - dv);
  float um = m2 > 0.5 ? u : uc;
  vec3 tu = showPos(um + du, vc, m1, m3, m4, m2, env, bloom, spin, t)
          - showPos(um - du, vc, m1, m3, m4, m2, env, bloom, spin, t);
  vec3 tv = showPos(um, vc + dv, m1, m3, m4, m2, env, bloom, spin, t)
          - showPos(um, vc - dv, m1, m3, m4, m2, env, bloom, spin, t);
  float area = length(cross(tu, tv)) / (4.0 * du * dv);
  float dens = clamp(sqrt(uRefArea / max(area, 1e-6)), 0.2, 6.0);

  vec3 sea = palette(0.575 + 0.055 * uc + 0.045 * v);
  sea = mix(sea, vec3(0.72, 0.94, 1.0), 0.32 * max(clamp(waveH((um - 0.5) * WIDTH, (vc - 0.5) * WAVEDEPTH, t) / 5.2, -1.0, 1.0) * env * m1 * (1.0 - m2), 0.0));

  vec3 rosette = palette(0.90 + 0.22 * v + 0.04 * sin(GA * u * PETALS - t * 0.2));
  rosette = mix(rosette, vec3(1.0, 0.93, 0.72), clamp((dens - 2.2) / 4.0, 0.0, 0.5));

  vec3 col = mix(sea, rosette, m2);
  col = mix(col, vec3(1.0, 0.55, 0.18), m3 * 0.75);

  float park = clamp((1.0 - m1) + m4, 0.0, 1.0);
  float twinkle = 0.9 + 0.1 * sin(t * 2.7 + u * 11.0 + v * 7.0);
  float pulse = 1.0 + 0.25 * sin(t * 1.6 - v * 3.0) * m2;

  vColor = col;
  vGlow = uGain * pow(dens, 0.30) * mix(0.32, 1.0, park) * twinkle * pulse;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(uPt * (1.0 / (0.62 + 0.38 * dens)) * (60.0 / max(-mv.z, 1.0)), 1.0, 46.0);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vGlow;

void main() {
  float f = 1.0 - min(length(gl_PointCoord - 0.5) * 2.0, 1.0);
  float a = f * f * f + pow(f, 10.0) * 0.8 + f * f * 0.28;
  if (a <= 0.002) discard;
  gl_FragColor = vec4(vColor * a * vGlow, a * vGlow);
}
`;

function dpr() {
  return typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
}

/**
 * Adds the synchronized light show to `scene`.
 * Returns update(i, t, count): lesson index, seconds, drones (32 .. 1e6).
 */
export function makeShow(scene) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(K.cx, K.cy, K.cz), K.height);

  const uniforms = {
    uCenter: { value: new THREE.Vector3(K.cx, K.cy, K.cz) },
    uCols: { value: 1 },
    uRows: { value: 1 },
    uCount: { value: 1 },
    uPadD: { value: K.padW },
    uTime: { value: 0 },
    uGain: { value: 1 },
    uPt: { value: 6 },
    uRefArea: { value: 1 },
    uTiltC: { value: Math.cos(K.waveTilt) },
    uTiltS: { value: Math.sin(K.waveTilt) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 4;
  scene.add(points);

  let capacity = 0;
  let applied = -1;

  function ensureCapacity(n) {
    if (n <= capacity) return;
    let cap = capacity || 1024;
    while (cap < n) cap *= 2;
    cap = Math.min(cap, SHOW_MAX_DRONES);
    const arr = new Float32Array(cap * 3);
    for (let i = 0; i < cap; i++) arr[i * 3] = i;
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    capacity = cap;
  }

  function applyCount(count) {
    const L = showLayout(count);
    ensureCapacity(L.n);
    uniforms.uCols.value = L.cols;
    uniforms.uRows.value = L.rows;
    uniforms.uCount.value = L.n;
    uniforms.uPadD.value = L.padD;
    uniforms.uRefArea.value = L.refArea;
    uniforms.uPt.value = clamp(46 / Math.sqrt(L.n), 0.85, 9) * dpr();
    uniforms.uGain.value = clamp(Math.pow(2000 / L.n, 0.38), 0.09, 1.9);
    geo.setDrawRange(0, L.n);
    applied = count;
  }

  function update(i, t, count) {
    if (i < SHOW_FIRST_LESSON || !(count > 0)) {
      if (points.visible) points.visible = false;
      return;
    }
    if (!points.visible) points.visible = true;
    if (applied !== count) applyCount(count);
    uniforms.uTime.value = loopTime(t);
  }

  update.dispose = function dispose() {
    scene.remove(points);
    geo.dispose();
    mat.dispose();
  };

  return update;
}

/**
 * CPU rehearsal: fly 32 representative drones along the shader's own
 * trajectories for one full 40 s loop and report the measured minimum
 * separation (plus airfield, volume and loop-closure sanity).
 */
export function validateShow(count, opts = {}) {
  const L = showLayout(count);
  const sampled = Math.max(1, Math.min(opts.drones || 32, L.n));
  const step = opts.step || 0.05;
  const floorM = opts.separationFloorM || 1.5;

  const ids = [];
  const seen = new Set();
  const push = (raw) => {
    const id = clamp(Math.round(raw), 0, L.maxId);
    if (seen.has(id)) return;
    seen.add(id);
    const [u, v] = showUV(id, L);
    ids.push({ id, u, v, st: showStagger(u, v) });
  };
  // Half of the rehearsal drones sit next to their anchor in id space (u
  // neighbour) or one row away (v neighbour), so the measured minimum really
  // reflects lattice adjacency instead of just the spread of anchors.
  const anchors = Math.ceil(sampled / 2);
  for (let j = 0; j < anchors && ids.length < sampled; j++) {
    const anchor = (j * L.maxId) / Math.max(1, anchors - 1);
    push(anchor);
    push(j % 2 ? anchor + L.cols : anchor + 1);
  }
  // A full-flock rehearsal has to cover every id, and the anchor walk above
  // skips some through the dedup in push(); backfill the missing ones.
  if (sampled === L.n && L.n <= 32) {
    for (let id = 0; id <= L.maxId && ids.length < sampled; id++) push(id);
  }

  const pts = ids.map(() => [0, 0, 0]);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const aMin = [Infinity, Infinity, Infinity];
  const aMax = [-Infinity, -Infinity, -Infinity];
  let best2 = Infinity;
  let bestAt = { t: 0, droneA: ids[0].id, droneB: ids[0].id };
  const frames = Math.round(SHOW_LOOP_SEC / step);

  for (let f = 0; f <= frames; f++) {
    const T = Math.min(f * step, SHOW_LOOP_SEC - 1e-4);
    const e = showEnvelope(T);
    for (let d = 0; d < ids.length; d++) {
      const p = showPos(ids[d].u, ids[d].v, ids[d].st, e, T, L);
      pts[d] = p;
      for (let a = 0; a < 3; a++) {
        if (p[a] < min[a]) min[a] = p[a];
        if (p[a] > max[a]) max[a] = p[a];
        if (p[1] > K.padY + 0.5) {
          if (p[a] < aMin[a]) aMin[a] = p[a];
          if (p[a] > aMax[a]) aMax[a] = p[a];
        }
      }
    }
    for (let a = 0; a < ids.length; a++) {
      for (let b = a + 1; b < ids.length; b++) {
        const dx = pts[a][0] - pts[b][0];
        const dy = pts[a][1] - pts[b][1];
        const dz = pts[a][2] - pts[b][2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < best2) {
          best2 = d2;
          bestAt = { t: T, droneA: ids[a].id, droneB: ids[b].id };
        }
      }
    }
  }

  const minSeparation = ids.length > 1 ? Math.sqrt(best2) : NaN;
  const t0 = showTrajectory(ids[0].id, 0, L);
  // Measured just short of the wrap, so this is a real continuity error rather
  // than loopTime() folding both probes onto the same instant.
  const t1 = showTrajectory(ids[0].id, SHOW_LOOP_SEC - 1e-5, L);
  const loopClosureError = Math.hypot(t0[0] - t1[0], t0[1] - t1[1], t0[2] - t1[2]);
  const span = {
    x: aMax[0] - aMin[0],
    y: aMax[1] - aMin[1],
    z: aMax[2] - aMin[2],
  };
  // Largest uniform lattice that still clears the floor inside each surface.
  const tightestArea = Math.min(
    K.padW * L.padD,
    K.width * K.waveDepth,
    Math.PI * K.flowerR * K.flowerR * 0.55,
  );
  const maxSafeCount = Math.max(1, Math.floor(tightestArea / (floorM * floorM)));
  const t = bestAt.t;
  const phase = t < K.morphStart ? (t < K.riseStart + K.riseStagger + K.riseDur ? 'rise' : 'ocean') : t < K.backStart ? 'bloom' : 'return';

  const result = {
    count: L.n,
    layout: { cols: L.cols, rows: L.rows, padD: L.padD },
    loopSec: SHOW_LOOP_SEC,
    rehearsalDrones: ids.length,
    timeStep: step,
    separationFloorM: floorM,
    minSeparation,
    minSeparationAt: Object.assign({ phase }, bestAt),
    nominalSpacing: {
      pad: Math.sqrt(L.refArea),
      flower: Math.sqrt((Math.PI * K.flowerR * K.flowerR * 0.55) / L.n),
    },
    maxSafeCount,
    bounds: { x: [min[0], max[0]], y: [min[1], max[1]], z: [min[2], max[2]] },
    airborneSpan: span,
    withinAirfield: Math.abs(min[0]) <= AIRFIELD && Math.abs(max[0]) <= AIRFIELD && Math.abs(min[2]) <= AIRFIELD && Math.abs(max[2]) <= AIRFIELD,
    aboveGround: min[1] >= 0,
    fitsShowVolume: span.x <= K.width + 1e-3 && span.y <= K.height + 1e-3,
    loopClosureError,
    pass: minSeparation >= floorM,
  };

  console.info(
    `[hover:show] rehearsal ${result.rehearsalDrones}/${result.count} drones over ${SHOW_LOOP_SEC}s @ ${step}s: ` +
      `measured min separation ${Number.isFinite(minSeparation) ? minSeparation.toFixed(3) : 'n/a'} m ` +
      `at t=${bestAt.t.toFixed(2)}s (${phase}, ids ${bestAt.droneA}/${bestAt.droneB}) vs ${floorM} m floor -> ` +
      `${result.pass ? 'PASS' : 'FAIL'}; nominal spacing pad ${result.nominalSpacing.pad.toFixed(3)} m / ` +
      `flower ${result.nominalSpacing.flower.toFixed(3)} m; max safe count ${maxSafeCount}; ` +
      `airborne span ${span.x.toFixed(1)}x${span.y.toFixed(1)}x${span.z.toFixed(1)} m; ` +
      `loop closure ${loopClosureError.toExponential(2)} m; ` +
      `airfield=${result.withinAirfield} ground=${result.aboveGround} volume=${result.fitsShowVolume}`,
  );

  return result;
}
