const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const built = esbuild.buildSync({
  entryPoints: [path.join(root, 'flight/index.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  loader: { '.wasm': 'dataurl' },
  write: false,
});
const mod = { exports: {} };
new Function('module', built.outputFiles[0].text)(mod);

const dt = 0.02;
const blank = () => ({ gas: 0, yaw: 0, pitch: 0, roll: 0 });
const craft = () => ({ x: 0, y: 0.15, z: 10, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, rpm: 0, battery: 1, crashed: false });

test('takeoff, hover, and gentle landing', async () => {
  const step = await mod.exports.initFlight();
  const s = craft();
  const run = (n, input) => { for (let t = 0; t < n; t++) step(s, { ...blank(), ...input }, 0, t * dt); };
  run(50, { gas: 1 });
  const takeoff = s.y;
  run(150, {});
  const hover = s.y;
  run(60, { gas: -1 });
  assert.ok(takeoff > 0.8, `takeoff altitude ${takeoff}`);
  assert.ok(Math.abs(hover - takeoff) < 0.6, `hover drift ${hover - takeoff}`);
  assert.ok(s.y <= 0.17 && !s.crashed, `landing altitude ${s.y}, crashed ${s.crashed}`);
});

test('pitch input advances the aircraft', async () => {
  const step = await mod.exports.initFlight();
  const s = craft();
  for (let t = 0; t < 50; t++) step(s, { ...blank(), gas: 1 }, 0, t * dt);
  const z = s.z;
  for (let t = 50; t < 100; t++) step(s, { ...blank(), pitch: 1 }, 0, t * dt);
  assert.ok(s.z < z, `forward input should move toward -Z, from ${z} to ${s.z}`);
});

test('sessions 1 through 6 remain deterministic and finite', async () => {
  const step = await mod.exports.initFlight();
  const run = (lesson) => {
    const s = craft();
    const phases = [[50, { gas: 1 }], [100, { yaw: 1 }], [100, {}], [60, { gas: -1, roll: 1 }]];
    let t = 0;
    for (const [n, input] of phases) for (let k = 0; k < n; k++, t++) step(s, { ...blank(), ...input }, lesson, t * dt);
    return s;
  };
  for (let lesson = 0; lesson < 6; lesson++) {
    const first = run(lesson);
    assert.deepEqual(run(lesson), first, `lesson ${lesson} should replay deterministically`);
    for (const [key, value] of Object.entries(first)) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value), `lesson ${lesson} ${key} is finite`);
    }
  }
});
