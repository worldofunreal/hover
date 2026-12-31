// Hover — single-file build.
// Run from the repository root: node app/build.mjs -> dist/index.html
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.dirname(APP);
const OUT_DIR = path.join(GAME, 'dist');
const OUT = path.join(OUT_DIR, 'index.html');
const MODULES = ['flight', 'game', 'scene', 'show', 'ui', 'net'];
const THREE_LICENSE = path.join(GAME, 'node_modules', 'three', 'LICENSE');

const missing = MODULES.filter((m) => !existsSync(path.join(GAME, m, 'index.js')));
if (missing.length) {
  console.warn('[hover] faltan ' + missing.length + ' entry points: ' + missing.map((m) => m + '/index.js').join(', ') + '. Si esbuild falla abajo, es por eso.');
}

const result = await build({
  entryPoints: [path.join(APP, 'index.js')],
  absWorkingDir: GAME,
  bundle: true,
  write: false,
  outfile: path.join(OUT_DIR, 'hover.bundle.js'),
  format: 'esm',
  target: ['es2020', 'chrome105', 'firefox115', 'safari16'],
  minify: true,
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'info',
  logLimit: 20,
  metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: {
    '.wasm': 'dataurl',
    '.glb': 'binary',
    '.fbx': 'binary',
    '.hdr': 'binary',
    '.exr': 'binary',
    '.png': 'dataurl',
    '.jpg': 'dataurl',
    '.jpeg': 'dataurl',
    '.webp': 'dataurl',
    '.gif': 'dataurl',
    '.svg': 'dataurl',
    '.mp3': 'dataurl',
    '.ogg': 'dataurl',
    '.wav': 'dataurl',
    '.woff': 'dataurl',
    '.woff2': 'dataurl',
  },
}).catch((err) => {
  console.error('[hover] esbuild fallo: ' + (err && err.message ? err.message : err));
  process.exit(1);
});

const out = result.outputFiles || [];
const js = out.filter((f) => /\.js$/.test(f.path)).map((f) => f.text).join('\n');
const css = out.filter((f) => /\.css$/.test(f.path)).map((f) => f.text).join('\n');
if (!js) {
  console.error('[hover] esbuild no devolvio javascript');
  process.exit(1);
}

const inputs = Object.keys(result.metafile.inputs);
const deps = inputs.filter((p) => p.indexOf('node_modules') >= 0).length;
const kb = (text) => (Buffer.byteLength(text) / 1024).toFixed(1) + ' KB';

const PRELUDE = `window.HOVER_BOOTED=false;
function hoverFatal(t){if(window.HOVER_FATAL||window.HOVER_BOOTED)return;window.HOVER_FATAL=1;
try{var d=document.createElement('div');d.id='fatal';
var s=document.createElement('strong');s.textContent='HOVER no pudo iniciar';
var p=document.createElement('pre');p.textContent=String(t||'');
var n=document.createElement('small');n.textContent='Build from the project root with npm run build, then open dist/index.html.';
d.appendChild(s);d.appendChild(p);d.appendChild(n);document.body.appendChild(d);}catch(e){}}
window.addEventListener('error',function(e){if(!window.HOVER_BOOTED)hoverFatal((e.error&&e.error.stack)||e.message||(e.filename+':'+e.lineno));});
window.addEventListener('unhandledrejection',function(e){var r=e.reason;hoverFatal((r&&(r.stack||r.message))||r);});
setTimeout(function(){hoverFatal('Tiempo de espera agotado: los modulos flight/game/scene/show/ui/net no cargaron o fallaron al iniciar.');},15000);
`;

// three.js is bundled with legalComments:'none', so its MIT licence ships as an HTML comment instead.
const license = threeLicense();

const html = [
  '<!doctype html>',
  '<html lang="es">',
  '<head>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">',
  '<meta name="theme-color" content="#05080f">',
  '<meta name="description" content="Hover: simulador ligero de dron en el navegador. Vuelo asistido, altitud, acro, show y salas en linea.">',
  '<title>Hover · Simulador de Dron</title>',
  ...(license ? [license] : []),
  '<style>',
  safe(css),
  '</style>',
  '</head>',
  '<body>',
  '<canvas id="world"></canvas>',
  '<div id="boot"><b>HOVER</b><span>arrancando motores...</span></div>',
  '<noscript><div id="fatal"><strong>HOVER necesita JavaScript</strong><pre>Activa JavaScript en el navegador.</pre></div></noscript>',
  '<script>',
  PRELUDE,
  '</scr' + 'ipt>',
  '<script type="module">',
  safe(js),
  '</scr' + 'ipt>',
  '</body>',
  '</html>',
  '',
].join('\n');

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, html, 'utf8');
console.log(
  '[hover] ' +
    path.relative(process.cwd(), OUT) +
    '  ' +
    kb(html) +
    '  (js ' + kb(js) + ', css ' + kb(css) + ', ' + inputs.length + ' archivos, ' + deps + ' de node_modules)'
);

// Keeps the inlined payload from closing its own tag early.
function safe(src) {
  return src.replace(/<\/(script|style)/gi, '<\\/$1').replace(/<!--/g, '&lt;!--');
}

// Full text of the three.js licence, wrapped so it cannot terminate itself early.
function threeLicense() {
  if (!existsSync(THREE_LICENSE)) {
    console.warn('[hover] no existe node_modules/three/LICENSE: el HTML sale sin la licencia MIT de three.js.');
    return '';
  }
  const text = readFileSync(THREE_LICENSE, 'utf8').replace(/\r\n/g, '\n').trim();
  return '<!-- three.js licence\n' + text.replace(/--(!?)>/g, '- -$1>') + '\n-->';
}
