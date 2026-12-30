/**
 * Hover — procedural stylised alpine aerodrome.
 * Exports makeScene(canvas) -> { scene, camera, draw(s,i,targets,k,t,fpv,peers), show(...) }
 */
import * as THREE from 'three';

/* ------------------------------------------------------------------ math */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const fade = (t) => t * t * (3 - 2 * t);
const ss = (a, b, x) => clamp((x - a) / (b - a || 1e-6), 0, 1) ** 2 * (3 - 2 * clamp((x - a) / (b - a || 1e-6), 0, 1));

function h2i(i, j, s) {
  let n = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = fade(x - xi), v = fade(y - yi);
  return lerp(
    lerp(h2i(xi, yi, s), h2i(xi + 1, yi, s), u),
    lerp(h2i(xi, yi + 1, s), h2i(xi + 1, yi + 1, s), u), v
  );
}
function fbm(x, y, oct, s) {
  let t = 0, a = 0.5, f = 1, n = 0;
  for (let k = 0; k < oct; k++) { t += a * vnoise(x * f, y * f, s + k * 37); n += a; a *= 0.5; f *= 2; }
  return t / n;
}
function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------- bake mesh */
/** Accumulates transformed geometry into one vertex-coloured BufferGeometry. */
class Bake {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  add(geo, m, color) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const col = color instanceof THREE.Color ? color : new THREE.Color(color);
    const v = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      if (na) { q.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); this.n.push(q.x, q.y, q.z); }
      else this.n.push(0, 1, 0);
      if (ua) this.u.push(ua.getX(i), ua.getY(i)); else this.u.push(0, 0);
      this.c.push(col.r, col.g, col.b);
    }
    if (g !== geo) g.dispose();
    return this;
  }
  tri(a, b, c, ca, cb, cc) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const A = [ca, cb, cc], P = [a, b, c];
    for (let i = 0; i < 3; i++) {
      this.p.push(P[i].x, P[i].y, P[i].z); this.n.push(nx, ny, nz); this.u.push(0, 0);
      const col = A[i] instanceof THREE.Color ? A[i] : new THREE.Color(A[i] || 0xffffff);
      this.c.push(col.r, col.g, col.b);
    }
    return this;
  }
  get count() { return this.p.length / 3; }
  geometry() {
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    G.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    G.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    G.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    G.computeBoundingSphere();
    return G;
  }
  mesh(material, cast, receive) {
    const m = new THREE.Mesh(this.geometry(), material);
    m.castShadow = !!cast; m.receiveShadow = !!receive;
    return m;
  }
}

const _v3 = (x, y, z) => new THREE.Vector3(x, y, z);
function place(x, y, z, rx, ry, rz, s) {
  const e = new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ');
  const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : (s || new THREE.Vector3(1, 1, 1));
  return new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(e), sc);
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, seg, open) => new THREE.CylinderGeometry(rt, rb, h, seg || 10, 1, !!open);
const sph = (r, a, b) => new THREE.SphereGeometry(r, a || 12, b || 8);
const cone = (r, h, seg) => new THREE.ConeGeometry(r, h, seg || 8);
const tor = (r, t, rs, ts) => new THREE.TorusGeometry(r, t, rs || 8, ts || 24);
const disc = (r, seg) => new THREE.CircleGeometry(r, seg || 24);
const ring = (ri, ro, seg) => new THREE.RingGeometry(ri, ro, seg || 32);
const plane = (w, h) => new THREE.PlaneGeometry(w, h);

/* ---------------------------------------------- 7-segment ground numbers */
const SEG = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fbgc',
  '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
  H: 'efgbc', S: 'afgcd', E: 'afged', L: 'def', P: 'abefg', P2: 'abefg', A: 'abcefg', C: 'adef', D: 'abced',
};
/** Paints a string flat on the ground, centred on (x,z), rotated ry, scaled by h. */
function paintText(B, str, x, z, ry, h, thick, color) {
  const cw = h * 0.62, gap = h * 0.30;
  const total = str.length * cw + (str.length - 1) * gap;
  const m0 = place(x, 0, z, 0, ry, 0);
  const inv = new THREE.Matrix4().copy(m0).invert();
  const th = thick * h;
  const segGeo = {};
  segGeo.a = [box(cw, 0.01, th), 0, h * 0.94];
  segGeo.g = [box(cw, 0.01, th), 0, h * 0.52];
  segGeo.d = [box(cw, 0.01, th), 0, h * 0.10];
  segGeo.f = [box(th, 0.01, h * 0.56), cw * 0.12, h * 1.24];
  segGeo.b = [box(th, 0.01, h * 0.56), cw * 0.88, h * 1.24];
  segGeo.e = [box(th, 0.01, h * 0.56), cw * 0.12, h * 0.40];
  segGeo.c = [box(th, 0.01, h * 0.56), cw * 0.88, h * 0.40];
  for (let ci = 0; ci < str.length; ci++) {
    const ch = str[ci];
    if (ch === ' ') continue;
    const code = SEG[ch] || SEG[ch.toUpperCase()];
    if (!code) continue;
    const ox = -total / 2 + ci * (cw + gap) + cw / 2;
    for (const key of code) {
      const def = segGeo[key]; if (!def) continue;
      const m = new THREE.Matrix4().multiplyMatrices(m0,
        place(def[1] - cw / 2 + ox, 0, def[2] - h / 2, 0, 0, 0));
      B.add(def[0], m, color);
    }
  }
  m0.dispose && m0; void inv;
}

/* ------------------------------------------------------------- textures */
function radialTexture(inner, outer, power) {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = Math.pow(1 - t, power);
    const c = i === 0 ? inner : outer;
    g.addColorStop(t, c.replace('%A', a.toFixed(3)));
  }
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(cv);
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
function stripeTexture(w, h, bands) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i][0];
    ctx.fillRect(0, Math.floor(h * bands[i][1]), w, Math.ceil(h * (bands[i][2] - bands[i][1])));
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ------------------------------------------------------------- palettes */
const DAY = {
  top: 0x2b6fb4, mid: 0x8dc4e6, low: 0xdceef8, deep: 0x9ab6c4,
  sun: 0xfff4dc, fog: 0xa9cde4, dir: 3.1, hemi: 1.15, amb: 0.35,
  sunDir: _v3(0.42, 0.52, 0.74), exposure: 1.02,
};
const NIGHT = {
  top: 0x02060f, mid: 0x0a1730, low: 0x1d3563, deep: 0x0a1224,
  sun: 0xcfe0ff, fog: 0x0e1b34, dir: 0.42, hemi: 0.42, amb: 0.20,
  sunDir: _v3(-0.55, 0.38, -0.62), exposure: 1.22,
};

/* ---------------------------------------------------------- glow points */
const GLOW_VERT = `
attribute float aSize;
uniform float uScale;
attribute vec3 aGlow;
varying vec3 vC;
void main(){
  vC = aGlow;
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.08), 1.0, 400.0);
}`;
const GLOW_FRAG = `
varying vec3 vC; uniform float uOpacity;
void main(){
  float d = length(gl_PointCoord - vec2(0.5));
  float a = exp(-d*d*9.0) * smoothstep(0.5, 0.24, d);
  if(a < 0.004) discard;
  gl_FragColor = vec4(vC, a*uOpacity);
}`;

/* ============================================================ makeScene */
export function makeScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x0b1526, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(DAY.fog, 150, 1250);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.12, 2600);
  camera.position.set(0, 3.4, 26);

  const std = (opts) => new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.92, metalness: 0.0 }, opts));
  const staticMat = std({ flatShading: true });
  const paintMat = std({ flatShading: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const asphaltMat = std({ flatShading: false, roughness: 0.85 });
  const groundMat = std({ flatShading: false, roughness: 1.0 });

  /* ------------------------------------------------------------ lights */
  const sun = new THREE.DirectionalLight(DAY.sun, DAY.dir);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20; sun.shadow.camera.far = 260;
  sun.shadow.camera.left = -34; sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
  const sunTarget = new THREE.Object3D();
  sun.target = sunTarget;
  scene.add(sun, sunTarget);

  const hemi = new THREE.HemisphereLight(DAY.mid, 0x53663f, DAY.hemi);
  const amb = new THREE.AmbientLight(0xdfeeff, DAY.amb);
  const fill = new THREE.DirectionalLight(0xbcd6f2, 0.5);
  fill.position.set(-60, 40, -70);
  scene.add(hemi, amb, fill);

  const spots = [];
  for (let n = 0; n < 3; n++) {
    const sp = new THREE.SpotLight(0xbfd8ff, 0, 170, 0.62, 0.55, 1.6);
    const px = [-26, 26, 0][n], pz = [-34, -34, 26][n];
    sp.position.set(px, 15, pz);
    sp.target.position.set(px * 0.45, 0, pz * 0.2);
    scene.add(sp, sp.target);
    spots.push(sp);
  }

  /* --------------------------------------------------------------- sky */
  const skyUni = {
    uTop: { value: new THREE.Color(DAY.top) }, uMid: { value: new THREE.Color(DAY.mid) },
    uLow: { value: new THREE.Color(DAY.low) }, uDeep: { value: new THREE.Color(DAY.deep) },
    uSunC: { value: new THREE.Color(DAY.sun) }, uSunD: { value: DAY.sunDir.clone().normalize() },
    uSunI: { value: 1 }, uNight: { value: 0 }, uTime: { value: 0 }, uMoon: { value: 0 },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1700, 40, 26), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUni,
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vP;
      uniform vec3 uTop,uMid,uLow,uDeep,uSunC,uSunD;
      uniform float uSunI,uNight,uTime,uMoon;
      float hs(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.512)))*43758.545); }
      void main(){
        vec3 d = normalize(vP);
        vec3 col = mix(uLow, uMid, smoothstep(0.0, 0.16, d.y));
        col = mix(col, uTop, smoothstep(0.09, 0.72, d.y));
        col = mix(uDeep, col, smoothstep(-0.30, 0.015, d.y));
        col = mix(col, uLow, pow(1.0 - abs(d.y), 10.0) * 0.55);
        vec3 sd = normalize(uSunD);
        float dotd = dot(d, sd);
        float ang = acos(clamp(dotd, -1.0, 1.0));
        float disc = 1.0 - smoothstep(0.009, 0.0145, ang);
        float glow = pow(max(dotd,0.0), 180.0)*0.55 + pow(max(dotd,0.0), 8.0)*0.16;
        vec3 body = mix(uSunC, vec3(0.93,0.96,1.0), uMoon);
        col += body * disc * (2.6 - uMoon*1.2) * uSunI;
        col += body * glow * (1.0 - uMoon*0.55) * uSunI;
        if(uNight > 0.01){
          vec3 sc = floor(d * 260.0);
          float r = hs(sc);
          float st = smoothstep(0.9972, 1.0, r) * (0.55 + 0.45*sin(uTime*1.7 + r*60.0));
          col += vec3(0.86,0.92,1.0) * st * uNight * 2.4 * smoothstep(-0.02, 0.30, d.y);
          vec3 sc2 = floor(d * 130.0 + 7.3);
          float r2 = hs(sc2);
          col += vec3(0.75,0.85,1.0) * smoothstep(0.994, 1.0, r2) * uNight * 3.4 * smoothstep(0.0, 0.4, d.y);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);

  /* --------------------------------------------------- aurora curtain */
  const aurora = new THREE.Mesh(new THREE.PlaneGeometry(1300, 300, 60, 10), new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: `varying vec2 vU; varying vec3 vP2; uniform float uTime;
      void main(){ vU = uv; vec3 p = position;
        p.y += sin(p.x*0.02 + uTime*0.4)*16.0 + cos(p.x*0.011 - uTime*0.25)*9.0;
        p.z += sin(p.x*0.017 + uTime*0.3)*24.0;
        vP2 = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }`,
    fragmentShader: `varying vec2 vU; uniform float uTime, uOpacity;
      void main(){
        float bands = 0.5 + 0.5*sin(vU.x*24.0 + uTime*0.8) * sin(vU.x*7.0 - uTime*0.35);
        float curtain = pow(bands, 1.6);
        float v = pow(sin(vU.y*3.14159), 1.4);
        float shaft = 0.5 + 0.5*sin(vU.x*70.0 + sin(vU.x*13.0)*2.0 + uTime*0.6);
        vec3 col = mix(vec3(0.10,0.75,0.55), vec3(0.35,0.25,0.95), smoothstep(0.25,0.9,vU.y + shaft*0.15));
        float a = curtain * v * (0.35 + 0.65*shaft) * uOpacity;
        gl_FragColor = vec4(col, a);
      }`,
  }));
  aurora.position.set(0, 210, -820); aurora.frustumCulled = false; aurora.visible = false;
  scene.add(aurora);

  /* --------------------------------------------------------------- sun */
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture('rgba(255,244,214,%A)', 'rgba(255,214,150,%A)', 1.6),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.85,
  }));
  sunGlow.scale.set(240, 240, 1);
  scene.add(sunGlow);

  /* ------------------------------------------------------------- clouds */
  function cloudCluster(seed) {
    const B = new Bake(), rng = makeRng(seed);
    const n = 4 + ((rng() * 4) | 0);
    for (let i = 0; i < n; i++) {
      const r = 10 + rng() * 20;
      const g = new THREE.IcosahedronGeometry(r, 1);
      const p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        p.setXYZ(v, p.getX(v) * (0.8 + vnoise(v * 0.7, i, seed) * 0.5),
          p.getY(v) * (0.45 + rng() * 0.4), p.getZ(v) * (0.8 + rng() * 0.5));
      }
      g.computeVertexNormals();
      const shade = 0.88 + rng() * 0.12;
      B.add(g, place(rng() * 46 - 23, rng() * 7 - 3, rng() * 26 - 13, 0, rng() * TAU, 0, 1),
        new THREE.Color(shade, shade + 0.02, shade + 0.06));
      g.dispose();
    }
    return B.mesh(std({ flatShading: true, roughness: 1, transparent: true, opacity: 0.94 }));
  }
  const cloudLayers = [];
  for (let L = 0; L < 2; L++) {
    const g = new THREE.Group();
    const rng = makeRng(1234 + L * 77);
    for (let n = 0; n < 9 + L * 3; n++) {
      const c = cloudCluster(500 + n * 13 + L * 300);
      const a = rng() * TAU, rad = 380 + L * 300 + rng() * 160;
      c.position.set(Math.cos(a) * rad, 150 + L * 90 + rng() * 55, Math.sin(a) * rad);
      c.rotation.y = rng() * TAU;
      const sc = 0.8 + rng() * 1.1; c.scale.set(sc, sc * (0.7 + rng() * 0.3), sc);
      g.add(c);
    }
    g.userData.spin = 0.0018 + L * 0.0011;
    scene.add(g); cloudLayers.push(g);
  }

  /* ===================================================== terrain layout */
  const RWY = { x0: -7.5, x1: 7.5, z0: -50, z1: 0 };   // runway strip
  const LAKE = { x: -150, z: 112, rx: 56, rz: 40, y: 0.1 };
  const PADS = [{ x: -26, z: 16, n: '1' }, { x: 26, z: 16, n: '2' }, { x: 0, z: 30, n: '3' }];

  function groundH(x, z) {
    const r = Math.hypot(x, z);
    if (r < 92) return 0;
    const ramp = ss(92, 320, r);
    let h = (fbm(x * 0.0075 + 11, z * 0.0075 - 7, 4, 71) - 0.5) * 12 * ramp
      + ramp * ramp * 30 * (0.55 + fbm(x * 0.0032, z * 0.0032, 2, 91) * 1.0);
    const ld = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
    if (ld < 1.4) h = lerp(h, -2.6, ss(1.4, 0.5, ld));
    return h;
  }
  const inAirfield = (x, z, m) => {
    m = m || 0;
    return Math.abs(x) < 18 + m && z > RWY.z0 - 6 - m && z < RWY.z1 + 40 + m;
  };

  /* ------------------------------------------------------- ground mesh */
  const _c1 = new THREE.Color(), _c2 = new THREE.Color(), _c3 = new THREE.Color();
  const G_IN1 = new THREE.Color(0x74a04f), G_IN2 = new THREE.Color(0x82b05c);
  const G_TUND = new THREE.Color(0x5e7b47), G_ROCK = new THREE.Color(0x7c7f7d), G_SCREE = new THREE.Color(0x949aa1);
  function groundColor(x, z, r, out) {
    const n = fbm(x * 0.07, z * 0.07, 3, 17);
    if (r < 90) {
      const band = (Math.floor((z + 200) / 9) & 1) === 0;
      out.copy(band ? G_IN1 : G_IN2);
      out.offsetHSL((n - 0.5) * 0.045, (n - 0.5) * 0.10, (n - 0.5) * 0.10 - 0.01);
      const dirt = ss(52, 66, Math.abs(x)) * (1 - ss(60, 78, Math.abs(x)));
      out.lerp(_c1.set(0x8b7f5c), dirt * 0.35 * n);
    } else {
      const h = groundH(x, z);
      out.copy(G_TUND).lerp(G_ROCK, ss(3, 26, h)).lerp(G_SCREE, ss(24, 58, h));
      out.offsetHSL((n - 0.5) * 0.06, (n - 0.5) * 0.16, (n - 0.5) * 0.16);
      out.lerp(_c2.set(0xe8eef4), ss(52, 84, h) * (0.4 + n * 0.5));
      if (r < 112) out.lerp(G_IN1, ss(112, 92, r) * 0.7);
    }
    return out;
  }
  const Bground = new Bake();
  {
    const radii = [1.5];
    for (let i = 1; i <= 13; i++) radii.push(92 * i / 13);
    for (let i = 1; i <= 13; i++) radii.push(92 + 112 * Math.pow(i / 13, 1.12));
    for (let i = 1; i <= 9; i++) radii.push(204 + 150 * Math.pow(i / 9, 1.3));
    const SEG = 108;
    const rings = [];
    for (let ri = 0; ri < radii.length; ri++) {
      const r = radii[ri], row = [];
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * TAU + ri * 0.002;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        row.push({ p: _v3(x, groundH(x, z), z), c: groundColor(x, z, r, new THREE.Color()).clone() });
      }
      rings.push(row);
    }
    for (let ri = 0; ri < rings.length - 1; ri++) {
      const A = rings[ri], Bv = rings[ri + 1];
      for (let s = 0; s < SEG; s++) {
        const s2 = (s + 1) % SEG;
        Bground.tri(A[s].p, Bv[s].p, Bv[s2].p, A[s].c, Bv[s].c, Bv[s2].c);
        Bground.tri(A[s].p, Bv[s2].p, A[s2].p, A[s].c, Bv[s2].c, A[s2].c);
      }
    }
  }
  const ground = Bground.mesh(groundMat, false, true);
  ground.frustumCulled = false;
  scene.add(ground);

  // far valley floor so there is never a gap at the horizon
  const far = new THREE.Mesh(new THREE.CircleGeometry(1500, 64), std({ color: 0x3f4a52, roughness: 1, vertexColors: false }));
  far.rotation.x = -Math.PI / 2; far.position.y = -1.2; far.receiveShadow = false;
  scene.add(far);

  /* -------------------------------------------------------- alpine peaks */
  const Brock = new Bake();
  function addPeak(cx, cz, r, h, sides, seed, snowFrom, tint) {
    const rng = makeRng(seed);
    const prof = [1.3, 0.86, 0.66, 0.47, 0.29, 0.12];
    const ringPts = [];
    for (let i = 0; i < prof.length; i++) {
      const t = i / (prof.length - 1), row = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * TAU + t * 0.42;
        const na = fbm(Math.cos(a) * 2.6 + cx * 0.01, Math.sin(a) * 2.6 + cz * 0.01, 2, seed) - 0.5;
        const nh = fbm(Math.cos(a) * 1.7 - cz * 0.01, Math.sin(a) * 1.7 + cx * 0.01, 2, seed + 5) - 0.5;
        const rr = r * prof[i] * (1 + na * 0.75);
        const yy = h * t * (1 + nh * 0.30) + groundH(cx, cz) - 0.6;
        row.push(_v3(cx + Math.cos(a) * rr + na * r * 0.18, yy, cz + Math.sin(a) * rr + nh * r * 0.18));
      }
      ringPts.push(row);
    }
    const cLow = _c3.copy(new THREE.Color(0x5f7048)).lerp(new THREE.Color(tint), 0.55);
    for (let i = 0; i < ringPts.length - 1; i++) {
      const A = ringPts[i], Bv = ringPts[i + 1];
      const t0 = i / (ringPts.length - 1), t1 = (i + 1) / (ringPts.length - 1);
      for (let s = 0; s < sides; s++) {
        const s2 = (s + 1) % sides;
        const shade = 0.82 + h2i(s, i, seed) * 0.3;
        const colAt = (t, sIdx) => {
          const k = lerp(t0, t1, 0.5);
          const c = new THREE.Color().copy(cLow).lerp(new THREE.Color(0x7d8489), ss(0.10, 0.42, k))
            .lerp(new THREE.Color(0x6d747c), ss(0.42, 0.7, k))
            .lerp(new THREE.Color(0xf2f7fb), ss(snowFrom, snowFrom + 0.16, k));
          const v = 1 - Math.abs(Math.sin((sIdx / sides) * TAU * 3 + seed)) * 0.06;
          return c.multiplyScalar(shade * v);
        };
        Brock.tri(A[s], Bv[s], Bv[s2], colAt(0, s), colAt(1, s), colAt(1, s2));
        Brock.tri(A[s], Bv[s2], A[s2], colAt(0, s), colAt(1, s2), colAt(0, s2));
      }
    }
    void rng;
  }
  {
    const rng = makeRng(4242);
    const bands = [
      { n: 16, r0: 215, r1: 320, h0: 55, h1: 115, snow: 0.72 },
      { n: 22, r0: 320, r1: 560, h0: 95, h1: 200, snow: 0.58 },
      { n: 24, r0: 560, r1: 1080, h0: 170, h1: 360, snow: 0.46 },
    ];
    bands.forEach((bd, bi) => {
      for (let n = 0; n < bd.n; n++) {
        const a = (n / bd.n) * TAU + rng() * 0.35 + bi * 0.2;
        const rad = lerp(bd.r0, bd.r1, rng());
        const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad;
        const h = lerp(bd.h0, bd.h1, rng() ** 1.3);
        addPeak(cx, cz, h * (0.7 + rng() * 0.7), h, 7 + ((rng() * 5) | 0), 1000 + n * 17 + bi * 500,
          bd.snow + rng() * 0.1, new THREE.Color().setHSL(0.09 + rng() * 0.06, 0.12, 0.42).getHex());
        if (rng() < 0.7) {
          const sa = a + (rng() - 0.5) * 0.5, sr = rad + (rng() - 0.5) * 90;
          const sh = h * (0.35 + rng() * 0.4);
          addPeak(Math.cos(sa) * sr, Math.sin(sa) * sr, sh * (0.8 + rng() * 0.6), sh,
            6 + ((rng() * 3) | 0), 2000 + n * 23 + bi * 300, bd.snow - 0.05, 0x6b6f66);
        }
      }
    });
  }
  const rocks = Brock.mesh(std({ flatShading: true }), false, false);
  rocks.frustumCulled = false;
  scene.add(rocks);

  /* --------------------------------------------------------------- lake */
  const lake = new THREE.Mesh(disc(1, 48), new THREE.MeshStandardMaterial({
    color: 0x1d4a63, roughness: 0.12, metalness: 0.55, transparent: true, opacity: 0.94,
  }));
  lake.geometry.rotateX(-Math.PI / 2);
  lake.scale.set(LAKE.rx, 1, LAKE.rz); lake.position.set(LAKE.x, LAKE.y, LAKE.z);
  scene.add(lake);
  const shore = new THREE.Mesh(ring(LAKE.rx * 0.985, LAKE.rx * 1.1, 60), std({ color: 0x8f8770, vertexColors: false, roughness: 1 }));
  shore.geometry.rotateX(-Math.PI / 2);
  shore.scale.set(1, 1, LAKE.rz / LAKE.rx);
  shore.position.set(LAKE.x, LAKE.y + 0.05, LAKE.z);
  scene.add(shore);

  /* --------------------------------------------------------- vegetation */
  function treeGeometry() {
    const B = new Bake();
    B.add(cyl(0.13, 0.2, 1.2, 5), place(0, 0.6, 0), 0x5a4130);
    const greens = [0x2f5b3a, 0x38683f, 0x2a5038];
    for (let i = 0; i < 3; i++) {
      const r = 1.25 - i * 0.32, hh = 1.75 - i * 0.3, y = 1.25 + i * 0.95;
      B.add(cone(r, hh, 7), place(0, y, 0, 0, i * 0.5, 0), greens[i]);
    }
    return B.geometry();
  }
  const TREE = treeGeometry();
  const bushGeo = (() => {
    const B = new Bake();
    B.add(new THREE.IcosahedronGeometry(1, 0), place(0, 0.7, 0, 0, 0.4, 0), 0x4d7a45);
    B.add(new THREE.IcosahedronGeometry(0.7, 0), place(0.6, 0.5, 0.3, 0, 0.9, 0), 0x5c8a4c);
    return B.geometry();
  })();
  const rockGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 1.3, p.getY(i) * 0.7, p.getZ(i) * 1.1);
    g.computeVertexNormals();
    const B = new Bake(); B.add(g, place(0, 0, 0), 0x8a8f92);
    return B.geometry();
  })();
  const tuftGeo = (() => {
    const B = new Bake();
    for (let i = 0; i < 3; i++) {
      const a = i * 1.05;
      const g = plane(0.5, 0.8);
      g.translate(0, 0.4, 0); g.rotateY(a);
      B.add(g, place(0, 0, 0), 0x6a8f4a);
    }
    return B.geometry();
  })();

  const placed = [];
  function trySpot(minR, maxR, avoid) {
    for (let a = 0; a < 24; a++) {
      const ang = Math.random() * TAU, rad = minR + Math.random() * (maxR - minR);
      const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
      if (avoid && inAirfield(x, z, 4)) continue;
      const ld = Math.hypot((x - LAKE.x) / (LAKE.rx + 8), (z - LAKE.z) / (LAKE.rz + 8));
      if (ld < 1) continue;
      placed.push(x, z);
      return [x, z];
    }
    return null;
  }
  Math.seedrandom && void Math.seedrandom;
  const rngV = makeRng(9090);
  function scatter(count, minR, maxR, avoid) {
    const out = [];
    let guard = 0;
    while (out.length < count && guard++ < count * 12) {
      const ang = rngV() * TAU, rad = lerp(minR, maxR, Math.pow(rngV(), 0.7));
      const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
      if (avoid && inAirfield(x, z, 5)) continue;
      if (Math.hypot((x - LAKE.x) / (LAKE.rx + 10), (z - LAKE.z) / (LAKE.rz + 10)) < 1) continue;
      if (x * x + z * z < minR * minR) continue;
      out.push([x, z]);
    }
    return out;
  }
  function instance(geo, list, cb, tintBase) {
    const im = new THREE.InstancedMesh(geo, std({ flatShading: true, roughness: 1 }), Math.max(1, list.length));
    im.castShadow = true; im.receiveShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
    const col = new THREE.Color();
    list.forEach((it, n) => {
      cb(it, n, pv, e, sc, col);
      q.setFromEuler(e);
      m.compose(pv, q, sc);
      im.setMatrixAt(n, m);
      if (tintBase) { col.lerp(new THREE.Color(tintBase), 0.35); im.setColorAt(n, col); }
      else if (col) im.setColorAt(n, col);
    });
    im.count = list.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.frustumCulled = false;
    return im;
  }
  const trees = scatter(820, 96, 330, true);
  scene.add(instance(TREE, trees, (it, n, pv, e, sc, col) => {
    const [x, z] = it, s = 0.7 + h2i(n, 3, 71) * 1.9;
    pv.set(x, groundH(x, z) - 0.2, z);
    e.set(0, h2i(n, 9, 13) * TAU, 0);
    sc.set(s * (0.75 + h2i(n, 21, 3) * 0.4), s * (0.8 + h2i(n, 33, 5) * 0.7), s * (0.75 + h2i(n, 41, 7) * 0.4));
    const alt = clamp((pv.y - 2) / 60, 0, 1);
    col.setHSL(0.30 - alt * 0.06, 0.34 - alt * 0.12, 0.30 - alt * 0.06 + (h2i(n, 7, 9) - 0.5) * 0.08);
  }));
  const bushes = scatter(300, 84, 240, true);
  scene.add(instance(bushGeo, bushes, (it, n, pv, e, sc, col) => {
    const [x, z] = it, s = 0.6 + h2i(n, 5, 11) * 1.5;
    pv.set(x, groundH(x, z), z); e.set(0, h2i(n, 17, 23) * TAU, 0); sc.set(s, s * 0.8, s);
    col.setHSL(0.26 + h2i(n, 3, 31) * 0.06, 0.35, 0.32 + h2i(n, 8, 41) * 0.1);
  }));
  const boulders = scatter(150, 90, 320, true);
  scene.add(instance(rockGeo, boulders, (it, n, pv, e, sc, col) => {
    const [x, z] = it, s = 0.7 + h2i(n, 11, 53) * 2.6;
    pv.set(x, groundH(x, z) - s * 0.2, z);
    e.set(h2i(n, 2, 61) * 0.5, h2i(n, 4, 71) * TAU, h2i(n, 6, 81) * 0.5);
    sc.set(s, s * 0.8, s); col.setHSL(0.08, 0.05, 0.45 + h2i(n, 9, 91) * 0.2);
  }));
  const tufts = scatter(700, 20, 88, false);
  scene.add(instance(tuftGeo, tufts, (it, n, pv, e, sc, col) => {
    const [x, z] = it;
    if (Math.abs(x) < 9.5 && z > RWY.z0 - 2 && z < RWY.z1 + 2) { sc.set(0, 0, 0); }
    pv.set(x, 0, z); e.set(0, h2i(n, 3, 101) * TAU, 0);
    const s = 0.5 + h2i(n, 5, 111) * 0.8; sc.multiplyScalar(s);
    col.setHSL(0.25, 0.4, 0.32 + h2i(n, 7, 121) * 0.14);
  }));
  // dark treeline band hugging the airfield
  const lineTrees = [];
  for (let i = 0; i < 200; i++) {
    const a = (i / 200) * TAU;
    const rad = 94 + h2i(i, 1, 7) * 14;
    lineTrees.push([Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  scene.add(instance(TREE, lineTrees, (it, n, pv, e, sc, col) => {
    const [x, z] = it, s = 1.5 + h2i(n, 13, 131) * 2.4;
    pv.set(x, groundH(x, z) - 0.3, z); e.set(0, h2i(n, 15, 151) * TAU, 0);
    sc.set(s * 0.9, s, s * 0.9); col.setHSL(0.31, 0.32, 0.24 + h2i(n, 17, 171) * 0.08);
  }));

  /* -------------------------------------------------- asphalt + markings */
  const groove = stripeTexture(64, 64, [
    ['rgba(255,255,255,1)', 0, 0.5], ['rgba(232,232,236,1)', 0.5, 1],
  ]);
  groove.repeat.set(2, 34);
  const asphalt = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.86, metalness: 0.02, map: groove, flatShading: false,
  });
  const Basph = new Bake();
  function addPaved(x0, x1, z0, z1, y, colA, colB, sx, sz) {
    const nx = Math.max(2, Math.round((x1 - x0) / (sx || 4))), nz = Math.max(2, Math.round((z1 - z0) / (sz || 4)));
    const cells = [];
    for (let i = 0; i <= nx; i++) {
      const row = [];
      const x = lerp(x0, x1, i / nx);
      for (let j = 0; j <= nz; j++) {
        const z = lerp(z0, z1, j / nz);
        const n = fbm(x * 0.25, z * 0.25, 3, 303);
        const c = new THREE.Color(colA).lerp(new THREE.Color(colB), n);
        const wear = 1 - ss(2.4, 6, Math.abs(x)) * 0.16;
        c.multiplyScalar(wear + (h2i(i, j, 55) - 0.5) * 0.05);
        row.push({ p: _v3(x, y, z), c });
      }
      cells.push(row);
    }
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const a = cells[i][j], b = cells[i + 1][j], c = cells[i + 1][j + 1], d = cells[i][j + 1];
      Basph.tri(a.p, c.p, b.p, a.c, c.c, b.c);
      Basph.tri(a.p, d.p, c.p, a.c, d.c, c.c);
    }
  }
  addPaved(RWY.x0, RWY.x1, RWY.z0, RWY.z1, 0.02, 0x3a3f47, 0x54595f);
  addPaved(-36, 36, 2, 24, 0.018, 0x40454c, 0x565b62, 5, 5);         // apron
  addPaved(-34, -18, 24, 44, 0.016, 0x43484f, 0x585d64, 5, 5);       // pad 1 apron
  addPaved(18, 34, 24, 44, 0.016, 0x43484f, 0x585d64, 5, 5);         // pad 2 apron
  const paved = Basph.mesh(asphalt, false, true);
  scene.add(paved);

  const Bpaint = new Bake();
  const W = 0xf3f6f7, Y = 0xf0c749;
  function bar(x, z, w, d, y, col) { Bpaint.add(box(w, 0.02, d), place(x, y, z), col); }
  {
    const y = 0.05;
    // edge lines
    bar(RWY.x0 + 0.35, (RWY.z0 + RWY.z1) / 2, 0.35, RWY.z1 - RWY.z0 - 2, y, W);
    bar(RWY.x1 - 0.35, (RWY.z0 + RWY.z1) / 2, 0.35, RWY.z1 - RWY.z0 - 2, y, W);
    // centreline dashes
    for (let z = RWY.z0 + 8; z < RWY.z1 - 6; z += 8) bar(0, z, 0.45, 4, y, W);
    // threshold piano keys + aiming point + touchdown zone, both ends
    for (const end of [{ s: 1, z: RWY.z1 - 3, num: '26' }, { s: -1, z: RWY.z0 + 3, num: '08' }]) {
      for (let i = 0; i < 6; i++) {
        const x = -5.6 + i * 2.24;
        bar(x, end.z - end.s * 3.0, 1.1, 4.6, y, W);
      }
      for (const sgn of [-1, 1]) {
        for (let i = 0; i < 3; i++) bar(sgn * 2.0, end.z - end.s * (11 + i * 1.6), 0.9, 1.2, y, W);
      }
      for (let i = 0; i < 4; i++) {
        const x = -4.2 + i * 2.8;
        bar(x, end.z - end.s * 20, 0.6, 2.2, y, W);
      }
      paintText(Bpaint, end.num, 0, end.z - end.s * 6.6, end.s > 0 ? 0 : Math.PI, 4.6, 0.75, W);
    }
    // holding position at the apron junction
    for (let i = 0; i < 2; i++) bar(-3.4 - i * 1.1, 0.6, 1.4, 8.2, y, Y);
    for (let i = 0; i < 2; i++) bar(3.4 + i * 1.1, 0.6, 1.4, 8.2, y, Y);
    // taxiway centreline
    for (let x = -32; x <= 32; x += 5) bar(x, 12.5, 3.4, 0.45, y, Y);
    bar(0, 6.5, 0.45, 12, y, Y);
    for (let z = 12.5; z <= 30; z += 5) bar(26, z, 0.45, 3.4, y, Y);
    for (let z = 12.5; z <= 30; z += 5) bar(-26, z, 0.45, 3.4, y, Y);
    // numbered helipads
    for (const p of PADS) {
      const g = ring(3.0, 3.5, 40); g.rotateX(-Math.PI / 2);
      Bpaint.add(g, place(p.x, y, p.z), W);
      const g2 = ring(4.1, 4.35, 40); g2.rotateX(-Math.PI / 2);
      Bpaint.add(g2, place(p.x, y, p.z), 0xbfc6cc);
      paintText(Bpaint, 'H', p.x, p.z, 0, 3.2, 0.62, W);
      paintText(Bpaint, p.n, p.x + 6.4, p.z, 0, 2.2, 0.5, 0x9fb3bd);
    }
    // launch pad at the spawn point
    const sp = ring(2.0, 2.4, 36); sp.rotateX(-Math.PI / 2);
    Bpaint.add(sp, place(0, y, 8), 0x8ce0ff);
    const sp2 = disc(0.5, 20); sp2.rotateX(-Math.PI / 2);
    Bpaint.add(sp2, place(0, y, 8), 0x8ce0ff);
    paintText(Bpaint, 'S', 2.9, 8, 0, 1.9, 0.42, 0x8ce0ff);
    for (let i = 0; i < 3; i++) {
      const ch = new THREE.Shape();
      ch.moveTo(-0.9, 0); ch.lineTo(0, -1.1); ch.lineTo(0.9, 0); ch.lineTo(0, -0.35);
      const geo = new THREE.ShapeGeometry(ch); geo.rotateX(Math.PI / 2);
      Bpaint.add(geo, place(0, y, 11.2 + i * 1.5), 0x8ce0ff);
    }
    // runway distance pads
    for (let i = 0; i < 5; i++) bar(RWY.x1 + 1.6, RWY.z0 + 6 + i * 9, 1.0, 3.0, y, 0xd8dfe4);
  }
  const paint = Bpaint.mesh(paintMat, false, false);
  scene.add(paint);

  /* -------------------------------------------------------- structures */
  const Bprop = new Bake();
  {
    // main hangar, well clear of the training path
    const hx = -56, hz = 34, hw = 13, hl = 20, wall = 4.2, arch = 5.6;
    Bprop.add(box(0.7, wall, hl), place(hx - hw, wall / 2, hz), 0xbfc7cd);
    Bprop.add(box(0.7, wall, hl), place(hx + hw, wall / 2, hz), 0xbfc7cd);
    Bprop.add(box(hw * 2 + 0.7, wall + arch * 0.55, 0.7), place(hx, (wall + arch * 0.55) / 2, hz - hl / 2), 0xb7bfc6);
    Bprop.add(box(hw * 2 + 1.6, 0.5, hl + 1.6), place(hx, 0.25, hz), 0x7b848b);
    const segs = 12;
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI * (i / segs), a1 = Math.PI * ((i + 1) / segs);
      const r0 = hw + 0.4, y0 = Math.sin(a0) * arch + wall, y1 = Math.sin(a1) * arch + wall;
      const x0 = Math.cos(a0) * r0, x1 = Math.cos(a1) * r0;
      for (const zz of [hz - hl / 2, hz + hl / 2]) {
        Bprop.tri(_v3(x0 + hx, y0, zz), _v3(x1 + hx, y1, zz), _v3(x1 + hx, y1 + 0.4, zz), 0x8d959c, 0x8d959c, 0x9aa2a9);
      }
      const q = (x, y, z) => _v3(x + hx, y, z);
      Bprop.tri(q(x0, y0, hz - hl / 2), q(x1, y1, hz - hl / 2), q(x1, y1, hz + hl / 2), 0x9aa2a9, 0x9aa2a9, 0x8f979e);
      Bprop.tri(q(x0, y0, hz - hl / 2), q(x1, y1, hz + hl / 2), q(x0, y0, hz + hl / 2), 0x9aa2a9, 0x8f979e, 0x8f979e);
    }
    Bprop.add(box(hw * 2 - 1, wall - 0.4, 0.3), place(hx, (wall - 0.4) / 2, hz + hl / 2 - 0.2), 0x1c2228);
    Bprop.add(box(hw * 2 - 3, wall - 1.6, 0.2), place(hx, (wall - 1.6) / 2 + 0.1, hz + hl / 2 + 0.05), 0x39424c);
    for (let i = 0; i < 5; i++) Bprop.add(box(0.18, wall - 0.6, 0.18), place(hx - hw + 2 + i * 5, (wall - 0.6) / 2, hz + hl / 2 + 0.15), 0x6e7780);
    // hangar stripe + sign board
    Bprop.add(box(hw * 2 + 0.9, 0.5, 0.35), place(hx, wall + 0.2, hz + hl / 2 + 0.1), 0xe4572e);
    // secondary hangar / workshop
    Bprop.add(box(9, 3.4, 11), place(-34, 1.7, 46), 0xcdd4d9);
    Bprop.add(box(9.8, 0.4, 11.8), place(-34, 3.6, 46), 0x78838c);
    Bprop.add(box(9.9, 0.5, 0.4), place(-34, 1.4, 51.6), 0x2b323a);
    // fuel farm
    for (let i = 0; i < 3; i++) {
      Bprop.add(cyl(2.1, 2.1, 5.2, 12), place(-64 + i * 5.4, 2.7, 8), i === 1 ? 0xd9dde1 : 0xbec6cc);
      Bprop.add(sph(2.1, 10, 6), place(-64 + i * 5.4, 5.3, 8), 0xd9dde1);
    }
    Bprop.add(box(19, 0.3, 9), place(-58.5, 0.15, 8), 0x8c8f86);
    // tie-down markers
    for (let i = 0; i < 4; i++) Bprop.add(box(1.2, 0.12, 1.2), place(38 + (i % 2) * 4, 0.06, 40 + ((i / 2) | 0) * 5), 0x9fb3bd);
    // vehicles
    const van = (x, z, ry, c) => {
      Bprop.add(box(2.2, 1.4, 4.6), place(x, 1.0, z, 0, ry, 0), c);
      Bprop.add(box(2.0, 0.9, 2.0), place(x, 2.05, z - 0.5, 0, ry, 0), 0x24303a);
      for (const dx of [-0.95, 0.95]) for (const dz of [-1.5, 1.5])
        Bprop.add(cyl(0.45, 0.45, 0.3, 10), place(x + dx, 0.45, z + dz, 0, ry, Math.PI / 2), 0x1b1f24);
    };
    van(-48, 44, 0.2, 0xdedfda); van(-41, 50, -0.5, 0x2e6b8f); van(30, 40, 1.4, 0xc94f3d);
    // crates & pallets near the apron
    for (let i = 0; i < 10; i++) {
      const s = 0.8 + (i % 3) * 0.4;
      Bprop.add(box(s, s, s), place(20 + (i % 4) * 2.2, s / 2, 34 + ((i / 4) | 0) * 2.4, 0, i * 0.4, 0), i % 2 ? 0xa9855b : 0x8d7050);
    }
    // benches + picnic tables at the viewing area
    for (let i = 0; i < 3; i++) {
      const x = 44 + i * 4, z = 52;
      Bprop.add(box(2.4, 0.14, 0.7), place(x, 0.75, z), 0xb99267);
      Bprop.add(box(0.16, 0.75, 0.6), place(x - 1, 0.38, z), 0x7a7f84);
      Bprop.add(box(0.16, 0.75, 0.6), place(x + 1, 0.38, z), 0x7a7f84);
    }
    // perimeter poles, radio mast base
    for (let i = 0; i < 6; i++) Bprop.add(cyl(0.12, 0.16, 7, 6), place(-70 + i * 28, 3.5, -64), 0x9aa1a6);
    Bprop.add(cyl(1.6, 2.4, 22, 10), place(64, 11, 48), 0xd3d8dc);
    Bprop.add(box(6.2, 3.2, 6.2), place(64, 24.5, 48), 0x2b3a48);
    Bprop.add(box(6.6, 0.4, 6.6), place(64, 26.3, 48), 0xb9c1c7);
    Bprop.add(box(5.4, 0.2, 5.4), place(64, 22.8, 48), 0x1d2a36);
    for (let i = 0; i < 4; i++) Bprop.add(box(0.3, 3.0, 0.3), place(64 + Math.cos(i * 1.57) * 2.8, 20.5, 48 + Math.sin(i * 1.57) * 2.8), 0x9aa1a6);
    Bprop.add(cyl(0.1, 0.14, 9, 6), place(64, 31, 48), 0xb0b7bc);
    // hangar-side shelter
    Bprop.add(box(7, 0.25, 5), place(-20, 3.1, 30), 0x8e5a3c);
    for (const dx of [-3, 3]) for (const dz of [-2, 2]) Bprop.add(box(0.22, 3, 0.22), place(-20 + dx, 1.5, 30 + dz), 0x6d4a32);
  }
  const props = Bprop.mesh(std({ flatShading: true }), true, true);
  scene.add(props);

  /* ------------------------------------------------------------- fence */
  {
    const rect = [[-74, -60], [74, -60], [74, 56], [-74, 56]];
    const posts = [], rails = [];
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = rect[i], [x1, z1] = rect[(i + 1) % 4];
      const len = Math.hypot(x1 - x0, z1 - z0), steps = Math.round(len / 3.2);
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps, t1 = (s + 1) / steps;
        const x = lerp(x0, x1, t0), z = lerp(z0, z1, t0);
        if (Math.abs(x) < 6 && z > 50) continue;
        posts.push([x, z]);
        rails.push([x, z, lerp(x0, x1, t1), lerp(z0, z1, t1)]);
      }
    }
    const postGeo = new Bake().add(box(0.12, 2.4, 0.12), place(0, 1.2, 0), 0xa8afb4).geometry();
    scene.add(instance(postGeo, posts, (it, n, pv, e, sc, col) => {
      pv.set(it[0], 0, it[1]); e.set(0, 0, 0); sc.set(1, 1, 1); col.setHSL(0, 0, 0.85 + h2i(n, 1, 3) * 0.2);
    }));
    const railGeo = new Bake().add(box(1, 0.06, 0.06), place(0.5, 0, 0), 0x9aa2a7).geometry();
    const rm = new THREE.Matrix4(), rq = new THREE.Quaternion(), re = new THREE.Euler(), rv = new THREE.Vector3();
    const railMesh = new THREE.InstancedMesh(railGeo, std({ flatShading: true }), rails.length * 2);
    rails.forEach((r, n) => {
      const len = Math.hypot(r[2] - r[0], r[3] - r[1]);
      const ang = Math.atan2(r[3] - r[1], r[2] - r[0]);
      for (const hy of [0.9, 1.9]) {
        re.set(0, -ang, 0); rq.setFromEuler(re);
        rv.set(len, 1, 1);
        rm.compose(new THREE.Vector3(r[0], hy, r[1]), rq, rv);
        railMesh.setMatrixAt(n * 2 + (hy === 0.9 ? 0 : 1), rm);
      }
    });
    railMesh.castShadow = true; railMesh.frustumCulled = false;
    scene.add(railMesh);
  }

  /* --------------------------------------------- animated field fixtures */
  const fixtures = new THREE.Group(); scene.add(fixtures);
  // wind socks
  const socks = [];
  for (const wp of [{ x: 11, z: -22 }, { x: -30, z: 26 }]) {
    const g = new THREE.Group(); g.position.set(wp.x, 0, wp.z);
    const B = new Bake();
    B.add(cyl(0.09, 0.13, 7.5, 8), place(0, 3.75, 0), 0xdfe4e8);
    B.add(box(0.5, 0.1, 0.5), place(0, 0.05, 0), 0x7c848a);
    g.add(B.mesh(std({ flatShading: true }), true, false));
    const pivot = new THREE.Group(); pivot.position.y = 7.3;
    const SB = new Bake();
    for (let i = 0; i < 4; i++) {
      const r0 = 0.34 - i * 0.06, r1 = 0.34 - (i + 1) * 0.06;
      SB.add(cyl(Math.max(0.06, r1), r0, 0.62, 10, true), place(0.62 * i + 0.31, 0, 0, 0, 0, Math.PI / 2), i & 1 ? 0xf7f9fa : 0xf26b1d);
    }
    const sock = new THREE.Mesh(SB.geometry(), std({ flatShading: true, side: THREE.DoubleSide }));
    sock.castShadow = true;
    pivot.add(sock); g.add(pivot);
    fixtures.add(g); socks.push({ pivot, sock });
  }
  // flood masts
  const floodMat = new THREE.MeshStandardMaterial({ color: 0x101519, emissive: 0xbfd8ff, emissiveIntensity: 0, roughness: 0.4 });
  for (const fp of [{ x: -26, z: -34 }, { x: 26, z: -34 }, { x: -26, z: 26 }, { x: 26, z: 26 }]) {
    const B = new Bake();
    B.add(cyl(0.16, 0.34, 15, 8), place(0, 7.5, 0), 0x9aa2a8);
    B.add(box(1.9, 0.5, 0.7), place(0, 15.1, 0), 0x59616a);
    B.add(box(0.5, 1.0, 0.5), place(0, 0.5, 0), 0x757d84);
    const g = B.mesh(std({ flatShading: true }), true, false);
    g.position.set(fp.x, 0, fp.z); fixtures.add(g);
    const head = new THREE.Mesh(box(1.7, 0.4, 0.55), floodMat);
    head.position.set(fp.x, 15.1, fp.z); fixtures.add(head);
  }
  // rotating beacons
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b30, fog: false });
  const beacons = [];
  for (const bp of [{ x: -56, z: 44.2, y: 10.2 }, { x: 64, z: 48, y: 36 }, { x: 0, z: RWY.z0, y: 1.2 }]) {
    const m = new THREE.Mesh(sph(0.28, 10, 8), beaconMat);
    m.position.set(bp.x, bp.y, bp.z); fixtures.add(m); beacons.push(m);
    const dome = new THREE.Mesh(cyl(0.5, 0.6, 0.5, 8), std({ color: 0x444b52, vertexColors: false }));
    dome.position.set(bp.x, bp.y - 0.45, bp.z); fixtures.add(dome);
  }
  // tower radar bar
  const radar = new THREE.Mesh(box(4.6, 0.22, 0.5), std({ color: 0xc8ced3, vertexColors: false, flatShading: true }));
  radar.position.set(64, 27.2, 48); radar.castShadow = true; fixtures.add(radar);
  // hangar door glow
  const doorGlow = new THREE.Mesh(plane(9, 3.2), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, fog: false, blending: THREE.AdditiveBlending, depthWrite: false }));
  doorGlow.position.set(-56, 1.9, 44.3); fixtures.add(doorGlow);

  /* ------------------------------------------------------ glow points */
  const GLOW_CAP = 360;
  const gPos = new Float32Array(GLOW_CAP * 3), gCol = new Float32Array(GLOW_CAP * 3), gSize = new Float32Array(GLOW_CAP);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3).setUsage(THREE.DynamicDrawUsage));
  glowGeo.setAttribute('aGlow', new THREE.BufferAttribute(gCol, 3).setUsage(THREE.DynamicDrawUsage));
  glowGeo.setAttribute('aSize', new THREE.BufferAttribute(gSize, 1).setUsage(THREE.DynamicDrawUsage));
  const glowUni = { uOpacity: { value: 1 }, uScale: { value: 500 } };
  const glow = new THREE.Points(glowGeo, new THREE.ShaderMaterial({
    uniforms: glowUni, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  glow.frustumCulled = false;
  scene.add(glow);
  let gStatic = 0, gCur = 0;
  {
    const pts = [];
    for (let z = RWY.z0; z <= RWY.z1; z += 5) { pts.push([RWY.x0 - 0.9, 0.28, z, 0xe8f2ff, 1.1]); pts.push([RWY.x1 + 0.9, 0.28, z, 0xe8f2ff, 1.1]); }
    for (let x = RWY.x0; x <= RWY.x1; x += 2.5) { pts.push([x, 0.28, RWY.z0 - 0.6, 0xffd9a0, 1.2]); pts.push([x, 0.28, RWY.z1 + 0.6, 0xffd9a0, 1.2]); }
    for (const p of PADS) pts.push([p.x, 0.3, p.z + 4.6, 0x8ce0ff, 1.4]);
    for (const f of [{ x: -26, z: -34 }, { x: 26, z: -34 }, { x: -26, z: 26 }, { x: 26, z: 26 }]) pts.push([f.x, 15.1, f.z, 0xdfeeff, 3.2]);
    pts.push([64, 36, 48, 0xff5544, 2.2]);
    gStatic = Math.min(GLOW_CAP - 120, pts.length);
    for (let i = 0; i < gStatic; i++) {
      const p = pts[i];
      gPos[i * 3] = p[0]; gPos[i * 3 + 1] = p[1]; gPos[i * 3 + 2] = p[2];
      const c = new THREE.Color(p[3]); gCol[i * 3] = c.r; gCol[i * 3 + 1] = c.g; gCol[i * 3 + 2] = c.b;
      gSize[i] = p[4];
    }
    glowGeo.setDrawRange(0, gStatic);
  }
  const _gc = new THREE.Color();
  function glowAdd(x, y, z, color, size, mul) {
    if (gCur >= GLOW_CAP) return;
    const i = gCur++;
    _gc.set(color);
    gPos[i * 3] = x; gPos[i * 3 + 1] = y; gPos[i * 3 + 2] = z;
    gCol[i * 3] = _gc.r * (mul || 1); gCol[i * 3 + 1] = _gc.g * (mul || 1); gCol[i * 3 + 2] = _gc.b * (mul || 1);
    gSize[i] = size;
  }

  /* --------------------------------------------------------- the drones */
  const shadowTex = radialTexture('rgba(0,0,0,%A)', 'rgba(0,0,0,%A)', 2.1);
  const shadowGeo = plane(1, 1); shadowGeo.rotateX(-Math.PI / 2);
  const bladeGeoCache = {};
  function propeller(propR, n, color, key) {
    if (!bladeGeoCache[key]) {
      const B = new Bake();
      B.add(cyl(propR * 0.16, propR * 0.18, 0.05, 8), place(0, 0, 0), 0x21262c);
      for (let i = 0; i < n; i++) {
        const bg = box(propR * 1.95, 0.012, propR * 0.17);
        B.add(bg, place(0, 0.01, 0, 0, (i * TAU) / n, i % 2 ? 0.16 : -0.16), color);
      }
      bladeGeoCache[key] = B.geometry();
    }
    const grp = new THREE.Group();
    const bladeMat = new THREE.MeshStandardMaterial({ color: color, roughness: 0.55, metalness: 0.05, flatShading: true, transparent: true, opacity: 1 });
    const blades = new THREE.Mesh(bladeGeoCache[key], bladeMat);
    blades.castShadow = true; grp.add(blades);
    const discMat = new THREE.MeshBasicMaterial({ color: 0xd6e4ef, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false });
    const dg = ring(propR * 0.2, propR, 28); dg.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(dg, discMat); disc.position.y = 0.012; grp.add(disc);
    return { grp, blades, bladeMat, disc, discMat };
  }

  const DRONE_TYPES = [
    { key: 'hero', span: 0.28, propR: 0.205, blades: 3, body: 0x232a33, plate: 0x2f3844, accent: 0xff7a18, propCol: 0x1b1f25, guards: true, skid: 0.1, cam: true, puck: false, glow: 0x7fdcff },
    { key: 'whoop', span: 0.15, propR: 0.115, blades: 3, body: 0x1d5b6e, plate: 0x26c6da, accent: 0xfff3b0, propCol: 0x10222a, guards: true, duct: true, skid: 0.05, cam: false, puck: false, glow: 0x66fff0 },
    { key: 'race', span: 0.30, propR: 0.24, blades: 2, body: 0x2b1130, plate: 0xe0e4e8, accent: 0xff2d95, propCol: 0x0d0d12, guards: false, skid: 0.07, cam: true, puck: false, glow: 0xff59b8 },
    { key: 'survey', span: 0.36, propR: 0.27, blades: 3, body: 0x2c3a2e, plate: 0xdfe6e4, accent: 0xf4d35e, propCol: 0x171c18, guards: true, skid: 0.2, cam: true, puck: true, glow: 0xa8ff8c },
  ];

  function makeDrone(cfg) {
    const g = new THREE.Group();
    const B = new Bake();
    const sp = cfg.span, pr = cfg.propR;
    const bw = sp * 0.62, bd = sp * 0.86;
    // plates / body
    B.add(box(bw, 0.022, bd), place(0, 0.028, 0), cfg.plate);
    B.add(box(bw * 0.92, 0.022, bd * 0.92), place(0, -0.028, 0), cfg.body);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      B.add(box(0.026, 0.06, 0.026), place(sx * bw * 0.34, 0, sz * bd * 0.36), 0x14181d);
    // canopy
    B.add(box(bw * 0.78, 0.075, bd * 0.55), place(0, 0.082, bd * 0.06, 0, 0, 0), cfg.accent);
    B.add(box(bw * 0.6, 0.05, bd * 0.4), place(0, 0.122, bd * 0.02), new THREE.Color(cfg.accent).offsetHSL(0, -0.1, -0.12));
    // battery
    B.add(box(bw * 0.66, 0.06, bd * 0.62), place(0, -0.075, -bd * 0.02, 0, 0, 0), 0x1b2027);
    B.add(box(bw * 0.7, 0.02, bd * 0.66), place(0, -0.075, -bd * 0.02), 0x2f7fd6);
    // camera / gimbal
    if (cfg.cam) {
      B.add(box(bw * 0.42, 0.09, 0.07), place(0, 0.03, -bd * 0.55, -0.32, 0, 0), 0x15191e);
      B.add(cyl(0.042, 0.042, 0.04, 12), place(0, 0.035, -bd * 0.6, -0.32 + Math.PI / 2, 0, 0), 0x0b0e12);
    } else {
      B.add(box(bw * 0.34, 0.05, 0.05), place(0, 0.05, -bd * 0.48), 0x101418);
    }
    if (cfg.puck) { B.add(cyl(0.075, 0.085, 0.045, 12), place(0, 0.155, bd * 0.18), 0xe8ecf0); B.add(box(0.012, 0.16, 0.012), place(bw * 0.4, 0.2, bd * 0.5), 0xb9c1c7); }
    // arms + motors
    const motorPos = [], leds = [];
    for (let i = 0; i < 4; i++) {
      const sx = i === 0 || i === 2 ? -1 : 1;
      const sz = i < 2 ? -1 : 1;
      const mx = sx * sp, mz = sz * sp * 0.86;
      const ang = Math.atan2(mx, mz);
      const alen = Math.hypot(sp, sp * 0.86) - bw * 0.3;
      B.add(box(0.05, 0.028, alen), place(sx * (sp * 0.5 + bw * 0.1), 0, sz * (sp * 0.43 + bd * 0.12), 0, ang, 0), cfg.body);
      B.add(cyl(0.045, 0.05, 0.055, 10), place(mx, 0.045, mz), 0x9aa3ab);
      B.add(cyl(0.02, 0.02, 0.03, 8), place(mx, 0.08, mz), 0xd9dee2);
      if (cfg.duct) {
        const dg = tor(pr * 1.02, 0.028, 6, 18); dg.rotateX(Math.PI / 2);
        B.add(dg, place(mx, 0.05, mz), cfg.plate);
        B.add(cyl(pr * 1.02, pr * 1.02, 0.09, 16, true), place(mx, 0.05, mz), new THREE.Color(cfg.plate).offsetHSL(0, 0, -0.08));
      } else if (cfg.guards) {
        const tg = tor(pr * 0.98, 0.014, 5, 16); tg.rotateX(Math.PI / 2);
        B.add(tg, place(mx, 0.062, mz), 0x191d22);
        for (const s2 of [0, 2.1]) B.add(box(0.016, 0.05, pr * 0.9), place(mx, 0.045, mz, 0, s2, 0), 0x191d22);
        const fg = tor(pr * 0.5, 0.012, 5, 12); fg.rotateX(Math.PI / 2);
        B.add(fg, place(mx, 0.062, mz), 0x191d22);
      }
      // skids
      B.add(box(0.022, cfg.skid + 0.03, 0.022), place(mx, -(cfg.skid + 0.03) / 2 - 0.04, mz), 0x20252b);
      motorPos.push([mx, 0.075, mz]);
      leds.push([mx, -0.02, mz]);
    }
    // landing rails
    for (const sx of [-1, 1]) {
      B.add(box(0.03, 0.025, bd * 1.15), place(sx * bw * 0.5, -cfg.skid - 0.06, 0), 0x262c33);
      B.add(box(0.055, 0.02, 0.055), place(sx * bw * 0.5, -cfg.skid - 0.06, -bd * 0.4), 0x3a434c);
    }
    // rear LED bar + antenna
    B.add(box(bw * 0.5, 0.018, 0.03), place(0, 0.045, bd * 0.48), 0x14181c);
    B.add(cyl(0.006, 0.009, 0.19, 5), place(bw * 0.3, 0.02, bd * 0.55, 0.4, 0, -0.2), 0xe8eef2);
    const body = B.mesh(std({ flatShading: true }), true, false);
    g.add(body);

    const props = [];
    for (let i = 0; i < 4; i++) {
      const p = propeller(pr, cfg.blades, cfg.propCol, cfg.key + cfg.blades);
      p.grp.position.set(motorPos[i][0], motorPos[i][1], motorPos[i][2]);
      g.add(p.grp); props.push(p);
    }

    const matF = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    const matR = new THREE.MeshBasicMaterial({ color: 0x27ff8f, fog: false });
    const matS = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, fog: false });
    const ledMeshes = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(box(0.036, 0.016, 0.028), i < 2 ? matF : matR);
      m.position.set(leds[i][0], leds[i][1], leds[i][2]); g.add(m); ledMeshes.push(m);
    }
    const strip = new THREE.Mesh(box(bw * 0.42, 0.012, 0.014), matS);
    strip.position.set(0, 0.045, bd * 0.48); g.add(strip);
    const under = new THREE.Mesh(box(bw * 0.5, 0.008, bd * 0.3), matS);
    under.position.set(0, -0.1 - cfg.skid * 0.2, 0); g.add(under);

    const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({
      map: shadowTex, transparent: true, opacity: 0.4, depthWrite: false, color: 0x0a1a24,
    }));
    scene.add(shadow);

    const anchors = [
      { x: leds[0][0], y: 0.01, z: leds[0][2], c: 0xffffff, s: 0.1 },
      { x: leds[1][0], y: 0.01, z: leds[1][2], c: 0xffffff, s: 0.1 },
      { x: leds[2][0], y: 0.01, z: leds[2][2], c: 0x2dff9a, s: 0.1 },
      { x: leds[3][0], y: 0.01, z: leds[3][2], c: 0x2dff9a, s: 0.1 },
      { x: 0, y: -0.09, z: 0, c: cfg.glow, s: 0.12 },
      { x: 0, y: 0.14, z: -bd * 0.6, c: 0xffe6b0, s: 0.07 },
    ];
    return { group: g, cfg, props, matF, matR, matS, strip, under, ledMeshes, shadow, anchors, size: pr * 2 + sp * 2 };
  }

  const HERO_LESSON_MODEL = [0, 0, 3, 3, 1, 2, 0, 0];
  const heroes = [];
  for (let n = 0; n < DRONE_TYPES.length; n++) {
    const d = makeDrone(DRONE_TYPES[n]);
    d.group.visible = false;
    scene.add(d.group); heroes.push(d);
  }
  let hero = heroes[0];
  function selectHero(lesson) {
    const raw = HERO_LESSON_MODEL[lesson];
    hero = (raw === undefined || raw === null) ? heroes[0] : (heroes[raw] || heroes[0]);
    for (let n = 0; n < heroes.length; n++) {
      if (heroes[n] === hero) continue;
      heroes[n].group.visible = false;
      heroes[n].shadow.visible = false;
    }
  }
  const peers = [];
  for (let n = 0; n < 10; n++) {
    const cfg = DRONE_TYPES[(n % 3) + 1];
    const d = makeDrone(cfg);
    d.group.visible = false;
    scene.add(d.group); peers.push(d);
  }

  const _wp = new THREE.Vector3();
  function applyDrone(d, st, dt, t, isHero) {
    if (!st) { d.group.visible = false; d.shadow.visible = false; return; }
    d.group.visible = true;
    const crashed = !!st.crashed;
    const y = st.y === undefined ? 0.15 : st.y;
    d.group.position.set(st.x || 0, Math.max(crashed ? 0.03 : 0.02, y), st.z || 0);
    d.group.rotation.order = 'YXZ';
    d.group.rotation.set(
      -(st.pitch || 0) + (crashed ? -0.45 : 0),
      -(st.yaw || 0),
      -(st.roll || 0) + (crashed ? 1.05 : 0)
    );
    const rpm = clamp(st.rpm === undefined ? 0.55 : st.rpm, 0, 1);
    if (!crashed) {
      for (let i = 0; i < 4; i++) d.props[i].grp.rotation.y += (i % 2 ? -1 : 1) * (2.5 + rpm * 42) * dt;
      const shake = rpm * rpm * 0.004;
      d.group.position.y += Math.sin(t * 47 + (isHero ? 0 : 2)) * shake;
      d.group.rotation.z += Math.sin(t * 31) * shake * 1.4;
    } else if (t % 1 < 0.5) { /* props stopped */ }
    const blur = clamp((rpm - 0.12) * 1.7, 0, 1);
    for (const p of d.props) {
      p.bladeMat.opacity = lerp(1, 0.2, blur);
      p.discMat.opacity = blur * 0.4;
      p.disc.scale.setScalar(lerp(0.9, 1, blur));
    }
    // batteries / lights
    const bat = st.battery === undefined ? 1 : clamp(st.battery, 0, 1);
    const batCol = bat > 0.5 ? 0x2dff9a : bat > 0.22 ? 0xffc63d : 0xff3b30;
    const flash = crashed ? (Math.sin(t * 14) > 0 ? 0.25 : 0.02) : 1;
    d.matR.color.setHex(batCol).multiplyScalar(flash);
    const strobe = crashed ? 0.2 : (rpm > 0.05 ? 0.55 + 0.45 * Math.pow(Math.max(0, Math.sin(t * 5.2)), 12) : 0.3);
    d.matF.color.setScalar(strobe);
    d.matS.color.setHex(d.cfg.glow).multiplyScalar(0.35 + 0.65 * (crashed ? 0.15 : rpm));
    d.under.visible = !crashed;
    // contact shadow
    const alt = clamp(y, 0, 60);
    d.shadow.position.set(st.x || 0, 0.022, st.z || 0);
    const sc = d.size * (1.5 + alt * 0.10);
    d.shadow.scale.set(sc, sc * 0.9, 1);
    d.shadow.material.opacity = clamp(0.42 - alt * 0.011, 0, 0.42);
    d.shadow.visible = alt < 42;
    d.group.updateMatrixWorld(true);
    const mul = isHero ? 1 : 0.7;
    for (const a of d.anchors) {
      _wp.set(a.x, a.y, a.z).applyMatrix4(d.group.matrixWorld);
      glowAdd(_wp.x, _wp.y, _wp.z, a.c, a.s * (crashed ? 0.3 : 1) * (isHero ? 1.2 : 1), mul * flash);
    }
    if (crashed) smokePuff(st.x || 0, y || 0, st.z || 0, dt);
  }

  /* ---------------------------------------------------------- the gates */
  const gateGeo = tor(1, 0.032, 8, 44);
  const gateTrim = (() => { const B = new Bake(); for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + Math.PI / 4; B.add(box(0.14, 0.14, 0.07), place(Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0, 0, 0, a), 0xffffff); } return B.geometry(); })();
  const beamGeo = new THREE.CylinderGeometry(0.09, 0.4, 1, 8, 1, true);
  beamGeo.translate(0, -0.5, 0);
  const padRingGeo = ring(0.84, 1, 44); padRingGeo.rotateX(-Math.PI / 2);
  const padInGeo = ring(0.16, 0.24, 32); padInGeo.rotateX(-Math.PI / 2);
  const padTickGeo = (() => { const B = new Bake(); for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + Math.PI / 4; B.add(box(0.16, 0.02, 0.05), place(Math.cos(a) * 0.93, 0, Math.sin(a) * 0.93, 0, -a, 0), 0xffffff); } return B.geometry(); })();
  const softGeo = disc(1, 32); softGeo.rotateX(-Math.PI / 2);

  const gates = [];
  for (let n = 0; n < 26; n++) {
    const grp = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x0b141d, emissive: 0x25e0ff, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.2, flatShading: true });
    const trim = new THREE.MeshStandardMaterial({ color: 0x0b141d, emissive: 0x25e0ff, emissiveIntensity: 1.1, roughness: 0.4 });
    const ringM = new THREE.Mesh(gateGeo, mat); grp.add(ringM);
    const trimM = new THREE.Mesh(gateTrim, trim); grp.add(trimM);
    const bMat = new THREE.MeshBasicMaterial({ color: 0x25e0ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const beam = new THREE.Mesh(beamGeo, bMat); beam.scale.set(1, 1, 1); grp.add(beam);
    const pMat = new THREE.MeshBasicMaterial({ color: 0x25e0ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const pRing = new THREE.Mesh(padRingGeo, pMat); pRing.position.y = 0.04; grp.add(pRing);
    const pIn = new THREE.Mesh(padInGeo, pMat); pIn.position.y = 0.045; grp.add(pIn);
    const pTick = new THREE.Mesh(padTickGeo, pMat); pTick.position.y = 0.05; grp.add(pTick);
    const halo = new THREE.Mesh(softGeo, new THREE.MeshBasicMaterial({ color: 0x25e0ff, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    halo.position.y = 0.05; grp.add(halo);
    grp.visible = false;
    scene.add(grp);
    gates.push({ grp, mat, trim, beam, bMat, pad: pMat, halo, ringM, trimM, pRing, pIn, pTick });
  }
  const _dir = new THREE.Vector3(), _prev = new THREE.Vector3(), _nx = new THREE.Vector3();
  function applyTargets(list, k, t) {
    const arr = list || [];
    for (let n = 0; n < gates.length; n++) {
      const G = gates[n], tg = arr[n];
      if (!tg) { G.grp.visible = false; continue; }
      const r = tg.r || 1.2;
      const isPad = (tg.y || 0) < 0.4;
      const active = n === k;
      const done = k !== undefined && k !== null && n < k;
      G.grp.visible = true;
      G.grp.position.set(tg.x, tg.y, tg.z);
      G.grp.scale.setScalar(r);
      // face the direction of travel
      const nxt = arr[n + 1] || (n === 0 ? { x: 0, y: 0.4, z: 10 } : arr[n - 1]);
      _dir.set(tg.x, tg.y, tg.z);
      if (n === 0) _prev.set(0, Math.max(0.4, tg.y), 10); else _prev.set(arr[n - 1].x, arr[n - 1].y, arr[n - 1].z);
      _nx.set(nxt.x, nxt.y === undefined ? tg.y : nxt.y, nxt.z).sub(_dir);
      if (_nx.lengthSq() < 0.001) _nx.set(0, 0, 1);
      if (isPad) {
        G.ringM.visible = G.trimM.visible = G.beam.visible = false;
        G.pRing.visible = G.pIn.visible = G.pTick.visible = G.halo.visible = true;
        G.grp.rotation.set(0, n * 0.4, 0);
      } else {
        G.ringM.visible = G.trimM.visible = G.beam.visible = true;
        G.pRing.visible = G.pIn.visible = G.pTick.visible = G.halo.visible = false;
        G.grp.lookAt(_dir.x + _nx.x, _dir.y + _nx.y, _dir.z + _nx.z);
        const hgt = clamp(tg.y, 0.5, 90);
        G.beam.scale.set(0.6, hgt / Math.max(r, 0.2), 0.6);
        G.trimM.rotation.z = t * (active ? 0.9 : 0.25);
      }
      const pulse = 0.6 + 0.4 * Math.sin(t * (active ? 4.4 : 2.0) + n);
      let col = 0x25e0ff, emi = 0.6;
      if (active) { col = 0x54ffd0; emi = 1.1 + pulse * 0.7; }
      else if (done) { col = 0x5c7f96; emi = 0.3; }
      else { col = 0x48b7ff; emi = 0.55 + pulse * 0.2; }
      G.mat.emissive.setHex(col); G.mat.emissiveIntensity = emi * (active ? 1 : 0.75);
      G.trim.emissive.setHex(col); G.trim.emissiveIntensity = emi * 0.8;
      G.bMat.color.setHex(col); G.bMat.opacity = (active ? 0.2 : 0.09) + pulse * 0.05;
      G.pad.color.setHex(col); G.pad.opacity = (active ? 0.62 : 0.26) + pulse * 0.16;
      G.halo.material.color.setHex(col);
      G.halo.material.opacity = (active ? 0.24 : 0.07) + pulse * 0.06;
      G.halo.scale.setScalar(isPad ? 1.5 + pulse * 0.12 : 1);
      if (active) G.halo.scale.setScalar(1 + pulse * 0.16);
      if (active) G.grp.scale.setScalar(r * (1 + pulse * 0.02));
      glowAdd(tg.x, tg.y, tg.z, col, (r * (active ? 1.5 : 0.9)) * (active ? 1 + pulse * 0.25 : 1), active ? 1 : 0.5);
      if (isPad) glowAdd(tg.x, 0.06, tg.z, col, r * 1.4, active ? 0.9 : 0.4);
    }
  }

  /* --------------------------------------------------- show choreography */
  const showGroup = new THREE.Group(); showGroup.visible = false; scene.add(showGroup);
  const orbGeo = sph(1, 14, 10);
  const pillarGeo = new THREE.CylinderGeometry(0.16, 0.62, 1, 10, 1, true);
  pillarGeo.translate(0, 0.5, 0);
  const showPool = [];
  for (let n = 0; n < 64; n++) {
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.95 });
    const orb = new THREE.Mesh(orbGeo, mat); grp.add(orb);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const pil = new THREE.Mesh(pillarGeo, pMat); pil.visible = false; grp.add(pil);
    const rMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const rg = new THREE.Mesh(gateGeo, rMat); rg.visible = false; grp.add(rg);
    grp.visible = false; showGroup.add(grp);
    showPool.push({ grp, orb, mat, pil, pMat, rg, rMat });
  }
  let showList = null, showFrom = 'api';
  function setShow(list) {
    showList = Array.isArray(list) ? list.slice(0, 64) : null;
    showGroup.visible = !!showList && showList.length > 0;
    showPool.forEach((s, n) => { s.grp.visible = !!showList && n < showList.length; });
  }
  const SHOW_PALETTE = [0x54ffd0, 0xff4f9d, 0xffc63d, 0x4fb8ff, 0xb46bff, 0x7cff5c, 0xff7a2f];
  function applyShow(t) {
    if (!showList || !showGroup.visible) return;
    for (let n = 0; n < showList.length; n++) {
      const p = showList[n], S = showPool[n];
      if (!S || !p) continue;
      const col = p.color === undefined ? SHOW_PALETTE[n % SHOW_PALETTE.length] : p.color;
      const r = p.r || 1.4;
      const ph = t * 1.6 + n * 0.7;
      const pulse = 0.5 + 0.5 * Math.sin(ph);
      S.grp.position.set(p.x, p.y, p.z);
      const type = p.type || ['orb', 'pillar', 'ring'][n % 3];
      S.orb.visible = type === 'orb';
      S.pil.visible = type === 'pillar' || type === 'orb';
      S.rg.visible = type === 'ring';
      const sc = r * (0.55 + pulse * 0.5);
      S.orb.scale.setScalar(sc);
      S.mat.color.setHex(col); S.mat.opacity = 0.55 + pulse * 0.45;
      S.pMat.color.setHex(col); S.pMat.opacity = 0.06 + pulse * 0.16;
      S.rMat.color.setHex(col); S.rMat.opacity = 0.35 + pulse * 0.4;
      S.pil.scale.set(r * 0.9, 14 + pulse * 10, r * 0.9);
      S.rg.scale.setScalar(r);
      S.rg.rotation.z = t * 0.8 + n;
      S.rg.rotation.x = Math.PI / 2 + Math.sin(t * 0.6 + n) * 0.5;
      glowAdd(p.x, p.y, p.z, col, r * (1.2 + pulse * 1.4), 1);
      if (type === 'pillar' || p.y < 1) glowAdd(p.x, 0.2, p.z, col, r * 1.6, 0.7);
    }
  }

  /* fireworks */
  const FW = 900;
  const fwPos = new Float32Array(FW * 3), fwCol = new Float32Array(FW * 3), fwSize = new Float32Array(FW);
  const fwVel = new Float32Array(FW * 3), fwLife = new Float32Array(FW);
  const fwGeo = new THREE.BufferGeometry();
  fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3).setUsage(THREE.DynamicDrawUsage));
  fwGeo.setAttribute('aGlow', new THREE.BufferAttribute(fwCol, 3).setUsage(THREE.DynamicDrawUsage));
  fwGeo.setAttribute('aSize', new THREE.BufferAttribute(fwSize, 1).setUsage(THREE.DynamicDrawUsage));
  const fw = new THREE.Points(fwGeo, new THREE.ShaderMaterial({
    uniforms: glowUni, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  fw.frustumCulled = false; fw.visible = false; scene.add(fw);
  let fwHead = 0, fwTimer = 0, fwCount = 0;
  function burst(x, y, z, color, n) {
    const c = new THREE.Color(color);
    for (let i = 0; i < (n || 44); i++) {
      const idx = fwHead % FW; fwHead++;
      const a = Math.random() * TAU, b = Math.acos(2 * Math.random() - 1), sp = 4 + Math.random() * 9;
      fwPos[idx * 3] = x; fwPos[idx * 3 + 1] = y; fwPos[idx * 3 + 2] = z;
      fwVel[idx * 3] = Math.sin(b) * Math.cos(a) * sp;
      fwVel[idx * 3 + 1] = Math.cos(b) * sp;
      fwVel[idx * 3 + 2] = Math.sin(b) * Math.sin(a) * sp;
      const j = 0.7 + Math.random() * 0.5;
      fwCol[idx * 3] = c.r * j; fwCol[idx * 3 + 1] = c.g * j; fwCol[idx * 3 + 2] = c.b * j;
      fwSize[idx] = 0.16 + Math.random() * 0.2;
      fwLife[idx] = 1.2 + Math.random() * 1.4;
      fwCount = Math.max(fwCount, (idx + 1) % FW + 1);
    }
  }
  function updateFw(dt, n) {
    let alive = 0;
    for (let i = 0; i < FW; i++) {
      if (fwLife[i] <= 0) continue;
      alive++;
      fwLife[i] -= dt;
      const f = clamp(fwLife[i] / 1.6, 0, 1);
      fwVel[i * 3 + 1] -= 7.5 * dt;
      fwPos[i * 3] += fwVel[i * 3] * dt;
      fwPos[i * 3 + 1] += fwVel[i * 3 + 1] * dt;
      fwPos[i * 3 + 2] += fwVel[i * 3 + 2] * dt;
      fwVel[i * 3] *= 1 - 1.2 * dt; fwVel[i * 3 + 2] *= 1 - 1.2 * dt;
      fwSize[i] = Math.max(0, fwSize[i] * (1 - 0.15 * dt)) * f;
      fwCol[i * 3] *= 1 - (1 - f) * 0.02;
      if (fwLife[i] <= 0) { fwPos[i * 3 + 1] = -9999; }
    }
    fw.visible = alive > 0;
    if (alive > 0) {
      fwGeo.attributes.position.needsUpdate = true;
      fwGeo.attributes.aGlow.needsUpdate = true;
      fwGeo.attributes.aSize.needsUpdate = true;
    }
    void n;
  }

  /* searchlights */
  const beams = [];
  for (let n = 0; n < 3; n++) {
    const cg = new THREE.ConeGeometry(6, 90, 14, 1, true);
    cg.translate(0, 45, 0); cg.rotateX(Math.PI);
    const m = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({
      color: 0xaad4ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    }));
    m.position.set([-40, 40, 0][n], 0.5, [-40, -40, 30][n]);
    m.visible = false; scene.add(m); beams.push(m);
  }

  /* crash smoke */
  const SM = 70;
  const smPos = new Float32Array(SM * 3), smCol = new Float32Array(SM * 3), smSize = new Float32Array(SM);
  const smVel = new Float32Array(SM * 3), smLife = new Float32Array(SM);
  const smGeo = new THREE.BufferGeometry();
  smGeo.setAttribute('position', new THREE.BufferAttribute(smPos, 3).setUsage(THREE.DynamicDrawUsage));
  smGeo.setAttribute('aGlow', new THREE.BufferAttribute(smCol, 3).setUsage(THREE.DynamicDrawUsage));
  smGeo.setAttribute('aSize', new THREE.BufferAttribute(smSize, 1).setUsage(THREE.DynamicDrawUsage));
  const smoke = new THREE.Points(smGeo, new THREE.ShaderMaterial({
    uniforms: glowUni, vertexShader: GLOW_VERT,
    fragmentShader: `varying vec3 vC; uniform float uOpacity;
      void main(){ float d=length(gl_PointCoord-vec2(0.5)); float a=exp(-d*d*7.0)*smoothstep(0.5,0.2,d);
        if(a<0.01) discard; gl_FragColor = vec4(vC, a*uOpacity*0.55); }`,
    transparent: true, depthWrite: false, fog: true,
  }));
  smoke.frustumCulled = false; scene.add(smoke);
  let smHead = 0, smCool = 0;
  function smokePuff(x, y, z, dt) {
    smCool -= dt;
    if (smCool > 0) return;
    smCool = 0.06;
    const i = smHead % SM; smHead++;
    smPos[i * 3] = x; smPos[i * 3 + 1] = y + 0.05; smPos[i * 3 + 2] = z;
    smVel[i * 3] = (Math.random() - 0.5) * 0.5; smVel[i * 3 + 1] = 1.1 + Math.random(); smVel[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
    smCol[i * 3] = 0.5; smCol[i * 3 + 1] = 0.53; smCol[i * 3 + 2] = 0.6;
    smSize[i] = 0.3; smLife[i] = 1.6;
  }
  function updateSmoke(dt) {
    let alive = 0;
    for (let i = 0; i < SM; i++) {
      if (smLife[i] <= 0) continue;
      alive++;
      smLife[i] -= dt;
      const f = clamp(smLife[i] / 1.6, 0, 1);
      smPos[i * 3] += smVel[i * 3] * dt; smPos[i * 3 + 1] += smVel[i * 3 + 1] * dt; smPos[i * 3 + 2] += smVel[i * 3 + 2] * dt;
      smVel[i * 3 + 1] *= 1 - 0.4 * dt;
      smSize[i] = lerp(1.4, 0.3, f);
      for (let c = 0; c < 3; c++) smCol[i * 3 + c] *= 1 - (1 - f) * 0.01;
      if (smLife[i] <= 0) smPos[i * 3 + 1] = -9999;
    }
    smoke.visible = alive > 0;
    if (alive > 0) {
      smGeo.attributes.position.needsUpdate = true;
      smGeo.attributes.aGlow.needsUpdate = true;
      smGeo.attributes.aSize.needsUpdate = true;
    }
  }

  /* ---------------------------------------------------------- colouring */
  const CD = {}, CN = {};
  for (const key of ['top', 'mid', 'low', 'deep', 'sun', 'fog']) { CD[key] = new THREE.Color(DAY[key]); CN[key] = new THREE.Color(NIGHT[key]); }
  const _sd = new THREE.Vector3();
  const lakeDay = new THREE.Color(0x1d4a63), lakeNight = new THREE.Color(0x0a1f33);
  function applyLighting(n, t, focus) {
    skyUni.uTop.value.copy(CD.top).lerp(CN.top, n);
    skyUni.uMid.value.copy(CD.mid).lerp(CN.mid, n);
    skyUni.uLow.value.copy(CD.low).lerp(CN.low, n);
    skyUni.uDeep.value.copy(CD.deep).lerp(CN.deep, n);
    skyUni.uSunC.value.copy(CD.sun).lerp(CN.sun, n);
    skyUni.uSunI.value = lerp(1, 0.5, n);
    skyUni.uNight.value = n;
    skyUni.uMoon.value = n;
    skyUni.uTime.value = t;
    _sd.copy(DAY.sunDir).lerp(NIGHT.sunDir, n).normalize();
    skyUni.uSunD.value.copy(_sd);
    sun.intensity = lerp(DAY.dir, NIGHT.dir, n);
    sun.color.copy(CD.sun).lerp(CN.sun, n);
    sunTarget.position.set(Math.round(focus.x / 2) * 2, 0, Math.round(focus.z / 2) * 2);
    sun.position.copy(sunTarget.position).addScaledVector(_sd, 130);
    hemi.intensity = lerp(DAY.hemi, NIGHT.hemi, n);
    hemi.color.copy(CD.mid).lerp(new THREE.Color(0x1e3160), n);
    hemi.groundColor.set(0x53663f).lerp(new THREE.Color(0x0a1020), n);
    amb.intensity = lerp(DAY.amb, NIGHT.amb, n);
    amb.color.set(0xdfeeff).lerp(new THREE.Color(0x35508c), n);
    fill.intensity = lerp(0.5, 0.16, n);
    for (const sp of spots) sp.intensity = n * 950;
    scene.fog.color.copy(CD.fog).lerp(CN.fog, n);
    scene.fog.near = lerp(150, 90, n); scene.fog.far = lerp(1250, 900, n);
    renderer.toneMappingExposure = lerp(DAY.exposure, NIGHT.exposure, n);
    sunGlow.position.copy(camera.position).addScaledVector(_sd, 1200);
    sunGlow.material.opacity = lerp(0.85, 0.35, n);
    sunGlow.scale.setScalar(lerp(240, 150, n));
    sky.position.copy(camera.position);
    aurora.visible = n > 0.08;
    aurora.material.uniforms.uOpacity.value = n * 0.6;
    aurora.material.uniforms.uTime.value = t;
    aurora.position.set(camera.position.x * 0.2, 210, camera.position.z - 820);
    floodMat.emissiveIntensity = n * 3.2;
    doorGlow.material.opacity = n * 0.55;
    lake.material.color.copy(lakeDay).lerp(lakeNight, n);
    lake.material.roughness = lerp(0.14, 0.06, n);
    for (const b of beacons) b.visible = n > 0.1 ? Math.sin(t * 3.4) > -0.2 : false;
  }

  /* ------------------------------------------------------------- camera */
  const camState = { pos: new THREE.Vector3(0, 3.4, 26), look: new THREE.Vector3(0, 1, 0), fov: 62, mode: '' };
  const LOOK_SHOW = new THREE.Vector3(0, 23, -25);
  const SHOW_DIST = 55;
  let showCamSet = false;
  const _tgt = new THREE.Vector3(), _cp = new THREE.Vector3();
  function updateCamera(s, i, t, fpv, dt) {
    const show = i >= 6;
    const speed = Math.hypot(s.vx || 0, s.vz || 0);
    const yaw = s.yaw || 0;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    if (!show) showCamSet = false;
    if (show && !fpv) {
      camState.mode = 'show';
      const a = t * 0.05;
      // framed on the show centre from SHOW_DIST, front-only (no side-on pass)
      const turn = Math.sin(a) * 0.34;
      const tilt = 0.3 + Math.sin(t * 0.09) * 0.05;
      const hd = Math.cos(tilt) * SHOW_DIST;
      _cp.set(LOOK_SHOW.x + Math.sin(turn) * hd, LOOK_SHOW.y - Math.sin(tilt) * SHOW_DIST, LOOK_SHOW.z + Math.cos(turn) * hd);
      if (showCamSet) {
        camState.pos.lerp(_cp, clamp(dt * 1.1, 0, 1));
        camState.look.lerp(LOOK_SHOW, clamp(dt * 2.5, 0, 1));
      } else {
        showCamSet = true;
        camState.pos.copy(_cp);
        camState.look.copy(LOOK_SHOW);
      }
      setFov(66, dt);
      camera.position.copy(camState.pos);
      camera.up.set(0, 1, 0);
      camera.lookAt(camState.look);
      return;
    }
    if (fpv) {
      camState.mode = 'fpv';
      const e = new THREE.Euler(-(s.pitch || 0), -(yaw), -(s.roll || 0), 'YXZ');
      camera.quaternion.setFromEuler(e);
      _tgt.set(0, 0.055, -0.14).applyEuler(e);
      camera.position.set(s.x + _tgt.x, s.y + _tgt.y, s.z + _tgt.z);
      const shake = (s.rpm || 0) * 0.0025;
      camera.position.x += Math.sin(t * 51) * shake; camera.position.y += Math.sin(t * 37) * shake;
      setFov(94, dt);
      camState.pos.copy(camera.position);
      return;
    }
    camState.mode = 'chase';
    const D = clamp(1.75 + speed * 0.11, 1.75, 7.5), H = clamp(0.58 + speed * 0.03, 0.58, 2.6);
    _cp.set(s.x - fx * D, Math.max(0.42, s.y + H), s.z - fz * D);
    const k = clamp(dt * (7.5 + speed * 0.5), 0, 1);
    camState.pos.lerp(_cp, k);
    _tgt.set(s.x + fx * 5, Math.max(0.2, s.y - 0.5), s.z + fz * 5);
    camState.look.lerp(_tgt, clamp(dt * 6, 0, 1));
    setFov(60 + clamp(speed, 0, 22) * 0.9, dt);
    camera.position.copy(camState.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(camState.look);
    if (s.crashed) { camera.position.y = Math.max(0.6, camera.position.y); }
  }
  function setFov(f, dt) {
    camState.fov = lerp(camState.fov, f, clamp(dt * 4, 0, 1));
    if (Math.abs(camState.fov - camera.fov) > 0.01) { camera.fov = camState.fov; camera.updateProjectionMatrix(); }
  }

  /* ------------------------------------------------------------- resize */
  let lastW = 0, lastH = 0;
  function resize() {
    const w = Math.max(1, canvas.clientWidth | 0), h = Math.max(1, canvas.clientHeight | 0);
    if (!w || !h) return;
    if (w !== lastW || h !== lastH) {
      lastW = w; lastH = h;
      renderer.setPixelRatio(Math.min((typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), 1.85));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  /* --------------------------------------------------------------- draw */
  const clock = new THREE.Clock();
  const _fallback = { x: 0, y: 0.15, z: 10, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, rpm: 0.35, battery: 1, crashed: false };
  let prevUserDataShow = null;

  function draw(s, i, targets, k, t, fpv, peersIn) {
    const dt = Math.min(0.05, clock.getDelta());
    const time = (typeof t === 'number' ? t : clock.elapsedTime);
    const lesson = i === undefined ? 0 : i | 0;
    const st = s || _fallback;
    resize();

    const nightWant = lesson >= 6 ? 1 : 0;
    nightBlend = nightWant ? 1 : lerp(nightBlend, 0, clamp(dt * 1.4, 0, 1));

    /* static animation */
    for (const cl of cloudLayers) { cl.rotation.y += cl.userData.spin * dt * (1 + nightBlend * 0.4); }
    const windA = 0.42 + Math.sin(time * 0.31) * 0.22 + Math.sin(time * 1.7) * 0.05;
    const windB = 0.34 + Math.sin(time * 0.23 + 1.4) * 0.16;
    socks.forEach((so, n) => {
      so.pivot.rotation.y = (n ? windB : windA);
      so.pivot.rotation.z = 0.16 + Math.sin(time * 2.1 + n) * 0.1 - (1 - nightBlend) * 0.02;
      so.sock.rotation.x = Math.sin(time * 5.5 + n * 1.7) * 0.13;
      so.sock.rotation.y = Math.sin(time * 3.9 + n) * 0.1;
    });
    radar.rotation.y = time * 1.1;
    radar.position.y = 27.2;
    beacons[2].position.y = 1.2 + Math.sin(time * 2) * 0.02;
    lake.material.metalness = 0.5;

    /* gather dynamic glows */
    gCur = gStatic;

    applyLighting(nightBlend, time, _v3(st.x || 0, 0, st.z || 0));
    applyTargets(lesson >= 6 ? null : targets, k, time);
    if (lesson >= 6) {
      if (scene.userData.show && scene.userData.show !== prevUserDataShow) { prevUserDataShow = scene.userData.show; setShow(scene.userData.show); }
      applyShow(time);
      fwTimer -= dt;
      if (fwTimer <= 0 && showList && showList.length) {
        const p = showList[(Math.random() * showList.length) | 0];
        burst(p.x, p.y, p.z, SHOW_PALETTE[(Math.random() * SHOW_PALETTE.length) | 0], 34 + ((Math.random() * 26) | 0));
        fwTimer = 0.55 + Math.random() * 0.75;
      }
      beams.forEach((b, n) => {
        b.visible = true;
        b.material.opacity = 0.05 + 0.03 * Math.sin(time * 0.9 + n);
        b.rotation.z = Math.sin(time * 0.21 + n * 2.1) * 0.55;
        b.rotation.x = 0.35 + Math.cos(time * 0.17 + n) * 0.2;
        b.position.y = 0.5;
      });
    } else {
      showGroup.visible = false;
      beams.forEach((b) => { b.visible = false; b.material.opacity = 0; });
    }
    void showFrom;

    selectHero(lesson);
    applyDrone(hero, st, dt, time, true);
    hero.group.visible = !fpv && lesson < 6 ? true : !fpv;
    for (let n = 0; n < peers.length; n++) applyDrone(peers[n], peersIn && peersIn[n] ? peersIn[n] : null, dt, time, false);

    updateFw(dt, nightBlend);
    updateSmoke(dt);

    /* commit glow buffer */
    glowGeo.setDrawRange(0, Math.max(gCur, gStatic));
    glowGeo.attributes.position.needsUpdate = true;
    glowGeo.attributes.aGlow.needsUpdate = true;
    glowGeo.attributes.aSize.needsUpdate = true;
    const dbh = renderer.getDrawingBufferSize(_tmpSize).y;
    glowUni.uScale.value = (dbh * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    glowUni.uOpacity.value = 0.09 + 0.47 * nightBlend;

    updateCamera(st, lesson, time, fpv, dt);
    if (lesson >= 6) hero.shadow.visible = !fpv;
    renderer.render(scene, camera);
  }
  let nightBlend = 0;
  const _tmpSize = new THREE.Vector2();

  const api = {
    renderer, scene, camera, draw,
    show(list) { showFrom = 'api'; setShow(list); },
    setShow, setShowPoints: setShow,
    clearShow() { setShow(null); },
    burstAt(x, y, z, color, n) { burst(x, y, z, color, n); },
    resize,
    dispose() {
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
      });
      renderer.dispose();
    },
  };
  return api;

}
export default makeScene;
