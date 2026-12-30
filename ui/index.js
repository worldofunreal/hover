import './style.css';

const RAD = 180 / Math.PI;

// i = 0,1,3 posición asistida · 2,4 altitud asistida · 5 acro · 6,7 espectáculo
const LESSONS = [
  { name: 'Despegue',    sub: 'Ascenso estable',    mode: 'posición asistida', desc: 'Sube hasta 1,5 m, sostén el hover 2 s y aterriza en el punto de partida.' },
  { name: 'Orientación', sub: 'Rumbos en cuadrado', mode: 'posición asistida', desc: 'Recorre un cuadrado tomando cada rumbo indicado sin perder altura ni posición.' },
  { name: 'Deriva',      sub: 'Control lateral',    mode: 'altitud asistida',  desc: 'Compensa la deriva y cruza los anillos en orden, sin tocar el suelo.' },
  { name: 'Inspección',  sub: 'Apuntar la cámara',  mode: 'posición asistida', desc: 'Acércate despacio a cada punto y mantén la cámara centrada sobre él.' },
  { name: 'FPV',         sub: 'Cámara a bordo',     mode: 'altitud asistida',  desc: 'Recorre el circuito en primera persona sin rozar los anillos.' },
  { name: 'Acro',        sub: 'Sin estabilización', mode: 'modo acro',         desc: 'Los mandos dan velocidad angular: gestiona altitud y actitud tú solo.' },
  { name: 'Ensayo',      sub: 'Rutina completa',    mode: 'espectáculo',       desc: 'Ejecuta la rutina entera de punta a punta en los 40 s del espectáculo.' },
  { name: 'Festival',    sub: 'Vuelo en enjambre',  mode: 'espectáculo',       desc: 'Vuela 40 s de espectáculo junto al resto de pilotos sobre el campo iluminado.' },
];

const COUNTS = [32, 1000, 10000, 22580, 100000, 1000000];

const PITCH_PX = 1.8;   // px por grado en la bola de actitud
const HDG_PX = 2.2;     // px por grado en la cinta de rumbo
const HDG_WIN = 132;    // ancho visible de la cinta
const RD_K = 44 / 75;   // metros -> px en el radar (campo ±75)
const DEAD = 0.09;      // zona muerta de los pulsadores táctiles

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dec = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const signed = (v, d) => (Number.isFinite(v) ? (v < 0 ? '−' : '+') + Math.abs(v).toFixed(d) : '——');
const clock = (sec) => {
  const t = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
};
const group = (n) => (Number.isFinite(n) ? n.toLocaleString('es-ES') : '—');

const LN = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';
const ICON = {
  camera: `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${LN} d="M3.2 8.6A1.6 1.6 0 0 1 4.8 7h2.1l1.4-2h7.4l1.4 2h2.1a1.6 1.6 0 0 1 1.6 1.6v8.8A1.6 1.6 0 0 1 19.2 19H4.8A1.6 1.6 0 0 1 3.2 17.4z"/><circle cx="12" cy="12.9" r="3.3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`,
  reset: `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${LN} d="M20 12a8 8 0 1 1-2.4-5.7"/><path ${LN} d="M20 3.6V9h-5.2"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${LN} d="M4 8h8.4M18.4 8H20M4 16h3.6M13.6 16H20"/><circle cx="15" cy="8" r="2.1" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="16" r="2.1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`,
  play: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.4 5.6 18 12l-9.6 6.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  next: `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${LN} d="M4.5 12h13M12.6 6.4 18.2 12l-5.6 5.6"/></svg>`,
  users: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9.2" cy="9" r="3.1" fill="none" stroke="currentColor" stroke-width="1.4"/><path ${LN} d="M3.9 19.2c0-2.9 2.4-4.7 5.3-4.7s5.3 1.8 5.3 4.7M15.6 6.5a3.1 3.1 0 0 1 0 6M17.4 14.9c2 .7 3.3 2.2 3.3 4.3"/></svg>`,
  link: `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${LN} d="M12 18.6v-3.2M8.8 12.6a4.6 4.6 0 0 1 6.4 0M6 9.8a8.6 8.6 0 0 1 12 0"/></svg>`,
  target: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path ${LN} d="M12 2.6v3.2M12 18.2v3.2M2.6 12h3.2M18.2 12h3.2"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${LN} d="M12 3.6 21.4 20H2.6z"/><path ${LN} d="M12 9.6v4.2M12 17v.1"/></svg>`,
};

const MARK = `<svg viewBox="0 0 40 40" aria-hidden="true" class="ph-mark">
  <g class="ph-mark-line" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">
    <circle cx="10.5" cy="10.5" r="6.1"/><circle cx="29.5" cy="10.5" r="6.1"/>
    <circle cx="10.5" cy="29.5" r="6.1"/><circle cx="29.5" cy="29.5" r="6.1"/>
    <path d="M15 15 18.4 18.4M25 15 21.6 18.4M15 25 18.4 21.6M25 25 21.6 21.6"/>
    <rect x="16.6" y="16.6" width="6.8" height="6.8" rx="2.2"/>
  </g>
  <g class="ph-mark-amber" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <path d="M10.5 4.4a6.1 6.1 0 0 1 5.1 2.9M29.5 4.4a6.1 6.1 0 0 0-5.1 2.9"/>
  </g>
  <circle class="ph-mark-amber" cx="20" cy="20" r="1.2"/>
</svg>`;

const TEMPLATE = `
<section class="ph-flight" data-ref="flight">
  <header class="ph-brand" data-ref="brand">
    ${MARK}
    <span class="ph-brandtext"><b>PROJECT HOVER</b><i>drone simulator</i></span>
  </header>

  <div class="ph-obj" data-ref="obj">
    <div class="ph-objhead">
      <span class="ph-idx" data-ref="idx">L01</span>
      <span class="ph-objtitle" data-ref="title">Despegue</span>
      <span class="ph-tag" data-ref="tag">posición asistida</span>
    </div>
    <p class="ph-goal" data-ref="goal"></p>
    <div class="ph-prog">
      <span class="ph-track"><i data-ref="fill"></i></span>
      <span class="ph-frac" data-ref="frac">0 / 0</span>
    </div>
  </div>

  <div class="ph-status" data-ref="status">
    <div class="ph-chips">
      <span class="ph-chip"><b data-ref="time">00:00</b><i>sesión</i></span>
      <span class="ph-chip"><b data-ref="fps">60</b><i>fps</i></span>
      <span class="ph-chip" data-ref="netchip"><b data-ref="net">0</b><i data-ref="netlabel">a bordo</i></span>
    </div>
    <div class="ph-tools">
      <button class="ph-pill" type="button" data-act="camera" title="Cambiar cámara (C)" aria-label="Cambiar cámara">
        ${ICON.camera}<span data-ref="camlabel">Seguida</span>
      </button>
      <button class="ph-ib" type="button" data-act="reset" title="Reiniciar lección (R)" aria-label="Reiniciar lección">${ICON.reset}</button>
      <button class="ph-ib" type="button" data-act="pause" title="Menú de vuelo (Esc)" aria-label="Abrir menú de vuelo">${ICON.menu}</button>
      <a class="ph-ib" href="https://github.com/worldofunreal/hover" target="_blank" rel="noopener noreferrer" title="Código fuente · AGPL-3.0-or-later" aria-label="Código fuente con licencia AGPL-3.0-or-later">${ICON.link}</a>
    </div>
  </div>

  <main class="ph-stage">
    <svg class="ph-cross" viewBox="0 0 120 120" aria-hidden="true" data-ref="cross">
      <g class="ph-cross-static">
        <circle cx="60" cy="60" r="23" class="ph-c-ring"/>
        <path d="M60 30v5.5M60 84.5V90M30 60h5.5M84.5 60H90" class="ph-c-tick"/>
        <path d="M45.5 60h8M66.5 60h8" class="ph-c-arm"/>
        <circle cx="60" cy="60" r="1.4" class="ph-c-dot"/>
      </g>
      <g class="ph-cross-bear" data-ref="bearing"><path d="M60 20.5 56.6 27.5h6.8z"/></g>
      <path class="ph-c-crash" d="M51 51 69 69M69 51 51 69"/>
    </svg>
    <p class="ph-range" data-ref="range"></p>
    <p class="ph-msg" data-ref="msg"></p>
    <div class="ph-alert" data-ref="alert" data-mode="done">
      <span class="ph-alert-ic" data-ref="alertic"></span>
      <b data-ref="alerttxt">Objetivo cumplido</b>
      <button class="ph-btn ph-btn-mini" type="button" data-act="next" data-ref="alertbtn">Siguiente lección</button>
    </div>
  </main>

  <section class="ph-tele" data-ref="tele" aria-label="Telemetría de vuelo">
    <svg class="ph-radar" viewBox="-50 -50 100 100" aria-hidden="true" data-ref="radar">
      <defs><clipPath id="ph-rd-clip"><rect x="-44" y="-44" width="88" height="88" rx="2"/></clipPath></defs>
      <rect class="ph-rd-field" x="-44" y="-44" width="88" height="88" rx="2"/>
      <path class="ph-rd-grid" d="M-44 0h88M0 -44v88"/>
      <g clip-path="url(#ph-rd-clip)">
        <g class="ph-rd-tgts" data-ref="rtgts"></g>
        <g class="ph-rd-own" data-ref="own"><path d="M0 -5 3.6 4.4 0 2.3-3.6 4.4z"/></g>
      </g>
      <text class="ph-rd-n" x="0" y="-46.2">N</text>
    </svg>
    <div class="ph-telecols">
      <div class="ph-rows">
        <div class="ro"><i>altitud</i><b data-ref="alt">0.0</b><u>m</u></div>
        <div class="ro"><i>v. vertical</i><b data-ref="vs">+0.00</b><u>m/s</u></div>
        <div class="ro"><i>velocidad</i><b data-ref="vel">0.0</b><u>m/s</u></div>
        <div class="ro"><i>rumbo</i><b data-ref="hdg">000</b><u>°</u></div>
        <div class="ro ro-wide"><i>posición</i><b data-ref="pos">x +0.0 · z +0.0</b></div>
      </div>
      <div class="ph-bars">
        <div class="bar"><i>impulso</i><span class="bar-track"><b data-ref="rpmbar"></b></span><em data-ref="rpmtxt">0%</em></div>
        <div class="bar"><i>batería</i><span class="bar-track"><b data-ref="batbar"></b></span><em data-ref="battxt">100%</em></div>
      </div>
      <div class="ph-surf">
        <span class="bip"><i>gas</i><span><b data-ref="s-gas"></b></span></span>
        <span class="bip"><i>giro</i><span><b data-ref="s-yaw"></b></span></span>
        <span class="bip"><i>cab</i><span><b data-ref="s-pitch"></b></span></span>
        <span class="bip"><i>alb</i><span><b data-ref="s-roll"></b></span></span>
      </div>
    </div>
  </section>

  <footer class="ph-keys" data-ref="keys">
    <span class="kset kset-keys">
      <span class="kgroup"><kbd>W</kbd><kbd>S</kbd><em>gas</em></span>
      <span class="kgroup"><kbd>A</kbd><kbd>D</kbd><em>giro</em></span>
      <span class="kgroup"><kbd>↑</kbd><kbd>↓</kbd><em>cabeceo</em></span>
      <span class="kgroup"><kbd>←</kbd><kbd>→</kbd><em>alabeo</em></span>
      <span class="kgroup"><kbd>C</kbd><em>cámara</em></span>
      <span class="kgroup"><kbd>R</kbd><em>reiniciar</em></span>
      <span class="kgroup"><kbd>Esc</kbd><em>menú</em></span>
    </span>
    <span class="kset kset-touch">Pulgar izquierdo: gas y giro · pulgar derecho: cabeceo y alabeo</span>
  </footer>

  <section class="ph-ai" data-ref="ai" aria-label="Actitud y rumbo">
    <svg class="ph-att" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <clipPath id="ph-ai-clip"><circle cx="60" cy="60" r="42.5"/></clipPath>
        <linearGradient id="ph-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#1b2739"/><stop offset="1" stop-color="#283a50"/>
        </linearGradient>
        <linearGradient id="ph-grd" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#191d25"/><stop offset="1" stop-color="#0c1015"/>
        </linearGradient>
      </defs>
      <circle class="ph-att-face" cx="60" cy="60" r="42.5"/>
      <g clip-path="url(#ph-ai-clip)">
        <g class="ph-ai-card" data-ref="aicard">
          <rect x="-160" y="-180" width="440" height="240" fill="url(#ph-sky)"/>
          <rect x="-160" y="60" width="440" height="240" fill="url(#ph-grd)"/>
          <line class="ph-ai-hz" x1="-160" y1="60" x2="280" y2="60"/>
          <g class="ph-ai-ladder" data-ref="ladder"></g>
        </g>
      </g>
      <g class="ph-ai-ticks" data-ref="rollticks"></g>
      <g class="ph-ai-mark" data-ref="rollmark"><path d="M60 13.8 56.9 19.6h6.2z"/></g>
      <g class="ph-ai-ref"><path d="M41 60h10M69 60h10"/><circle cx="60" cy="60" r="1.4"/></g>
      <circle class="ph-att-ring" cx="60" cy="60" r="42.5"/>
    </svg>
    <div class="ph-hdg">
      <span class="ph-hdgwin"><span class="ph-hdgstrip" data-ref="hdgstrip"></span></span>
      <b class="ph-hdgval" data-ref="hdgval">000°</b>
    </div>
  </section>

  <div class="ph-sticks" data-ref="sticks">
    <div class="ph-stick" data-stick="left" aria-hidden="true">
      <span class="stick-zone"></span><span class="stick-ring"></span>
      <span class="stick-knob" data-ref="knob-left"></span><em>gas · giro</em>
    </div>
    <div class="ph-stick" data-stick="right" aria-hidden="true">
      <span class="stick-zone"></span><span class="stick-ring"></span>
      <span class="stick-knob" data-ref="knob-right"></span><em>cabeceo · alabeo</em>
    </div>
  </div>
</section>

<div class="ph-scrim" data-ref="scrim" role="dialog" aria-modal="true" aria-label="Menú de vuelo">
  <div class="ph-menu">
    <header class="ph-mhead">
      <div class="ph-brand ph-brand-lg">
        ${MARK}
        <span class="ph-brandtext"><b>PROJECT HOVER</b><i>drone simulator · menú de vuelo</i></span>
      </div>
      <button class="ph-btn ph-btn-amber" type="button" data-act="pause">${ICON.play}<span>Reanudar</span><kbd>Esc</kbd></button>
    </header>

    <div class="ph-mbody">
      <section class="ph-lessons">
        <h2>Lecciones <span class="hcount" data-ref="lcount">08</span></h2>
        <div class="ph-lgrid" data-ref="lgrid"></div>
      </section>

      <aside class="ph-side">
        <section class="ph-block">
          <h2>${ICON.link}<span>Sala multijugador</span></h2>
          <form class="ph-roomf" data-ref="roomf">
            <input class="ph-input" data-ref="roomin" type="text" spellcheck="false" autocapitalize="off"
                   autocomplete="off" placeholder="Vacío para salir" aria-label="Nombre de la sala" maxlength="32">
            <button class="ph-btn" type="submit">Entrar</button>
          </form>
          <p class="ph-roomstat">
            <span class="ph-dot" data-ref="mdot"></span>
            <b data-ref="mnet">sin conexión</b>
            <span data-ref="mpeers">0 pilotos</span>
          </p>
        </section>

        <section class="ph-block">
          <h2>${ICON.users}<span>Densidad del enjambre</span></h2>
          <div class="ph-counts" data-ref="counts"></div>
          <p class="ph-note">Luces del espectáculo · prueba gráfica.</p>
        </section>

        <section class="ph-block">
          <h2>${ICON.target}<span>Vuelo</span></h2>
          <div class="ph-vtools">
            <button class="ph-btn" type="button" data-act="camera">${ICON.camera}<span data-ref="mcam">Cámara seguida</span></button>
            <button class="ph-btn" type="button" data-act="reset">${ICON.reset}<span>Reiniciar lección</span></button>
            <button class="ph-btn" type="button" data-act="next">${ICON.next}<span>Lección siguiente</span></button>
          </div>
          <p class="ph-note" data-ref="mlesson">Lección 1 de 8 · Despegue</p>
        </section>
      </aside>
    </div>

    <footer class="ph-mfoot">
      <span>Campo de vuelo 150 × 150 m</span>
      <span class="ph-sep"></span>
      <span>Paso fijo 20 ms</span>
      <span class="ph-sep"></span>
      <span class="ph-legend"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> gas y giro</span>
      <span class="ph-legend"><kbd>↑</kbd><kbd>↓</kbd> cabeceo</span>
      <span class="ph-legend"><kbd>←</kbd><kbd>→</kbd> alabeo</span>
      <span class="ph-legend"><kbd>C</kbd> cámara</span>
      <span class="ph-legend"><kbd>R</kbd> reiniciar</span>
      <span class="ph-legend"><kbd>Esc</kbd> menú</span>
    </footer>
  </div>
</div>
`;

export function makeUI(action) {
  document.getElementById('hover-hud')?.remove();

  const root = document.createElement('div');
  root.id = 'hover-hud';
  root.className = 'ph';
  root.innerHTML = TEMPLATE;
  document.body.appendChild(root);

  const R = {};
  for (const el of root.querySelectorAll('[data-ref]')) R[el.dataset.ref] = el;

  const txtCache = new Map();
  const styCache = new Map();
  const clsCache = new Map();
  const propOf = (el) => {
    let p = styCache.get(el);
    if (!p) styCache.set(el, (p = {}));
    return p;
  };
  const text = (el, v) => {
    if (!el || txtCache.get(el) === v) return;
    txtCache.set(el, v);
    el.textContent = v;
  };
  const css = (el, prop, v) => {
    if (!el) return;
    const p = propOf(el);
    if (p[prop] === v) return;
    p[prop] = v;
    el.style.setProperty(prop, v);
  };
  const cls = (el, name, on) => {
    if (!el) return;
    let c = clsCache.get(el);
    if (!c) clsCache.set(el, (c = {}));
    if (c[name] === on) return;
    c[name] = on;
    el.classList.toggle(name, !!on);
  };

  buildLadder(R.ladder);
  buildRollTicks(R.rollticks);
  buildHdgTape(R.hdgstrip);
  buildLessons(R.lgrid);
  buildCounts(R.counts);

  /* modo táctil: pulsadores */
  let touchMode = false;
  const coarse = window.matchMedia('(pointer: coarse)');
  const setTouch = (on) => {
    touchMode = !!on;
    cls(root, 'is-touch', touchMode);
  };
  setTouch(coarse.matches);
  coarse.addEventListener?.('change', (e) => setTouch(e.matches));

  /* pulsadores táctiles */
  const input = { gas: 0, yaw: 0, pitch: 0, roll: 0 };
  const AXES = { left: ['gas', 'yaw'], right: ['pitch', 'roll'] };
  const held = { left: null, right: null };
  let raf = 0;
  const flush = () => {
    raf = 0;
    action('touch', { gas: input.gas, yaw: input.yaw, pitch: input.pitch, roll: input.roll });
  };
  const queue = () => {
    if (!raf) raf = requestAnimationFrame(flush);
  };
  for (const stick of R.sticks.querySelectorAll('.ph-stick')) {
    const id = stick.dataset.stick;
    const knob = R['knob-' + id];
    const [ax, ay] = AXES[id];
    let box = null;
    const move = (cx, cy) => {
      const r = Math.min(box.width, box.height) * 0.36;
      let dx = (cx - box.left - box.width / 2) / r;
      let dy = (cy - box.top - box.height / 2) / r;
      const m = Math.hypot(dx, dy);
      if (m > 1) { dx /= m; dy /= m; }
      knob.style.transform = `translate(${(dx * r).toFixed(1)}px, ${(dy * r).toFixed(1)}px)`;
      const norm = (v) => (Math.abs(v) < DEAD ? 0 : clamp((Math.abs(v) - DEAD) / (1 - DEAD), 0, 1) * Math.sign(v));
      input[ax] = -norm(dy);   // arriba = gas / adelante = cabeceo (morro abajo)
      input[ay] = norm(dx);    // derecha = giro / alabeo a la derecha
      queue();
    };
    stick.addEventListener('pointerdown', (e) => {
      if (held[id] !== null) return;
      if (e.pointerType === 'touch') setTouch(true);
      box = stick.getBoundingClientRect();
      held[id] = e.pointerId;
      stick.classList.add('is-down');
      stick.setPointerCapture(e.pointerId);
      move(e.clientX, e.clientY);
      e.preventDefault();
    });
    stick.addEventListener('pointermove', (e) => {
      if (held[id] === e.pointerId) move(e.clientX, e.clientY);
    });
    const lift = (e) => {
      if (held[id] !== e.pointerId) return;
      held[id] = null;
      stick.classList.remove('is-down');
      knob.style.transform = 'translate(0px, 0px)';
      input[ax] = 0;
      input[ay] = 0;
      queue();
    };
    stick.addEventListener('pointerup', lift);
    stick.addEventListener('pointercancel', lift);
  }
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') setTouch(true);
  }, { passive: true });

  /* botones */
  root.addEventListener('click', (e) => {
    if (e.target === R.scrim) {
      action('pause');
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'lesson') action('lesson', +btn.dataset.i);
    else if (act === 'count') action('count', +btn.dataset.v);
    else action(act);
  });

  let connected = false;

  R.roomf.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = R.roomin.value.trim();
    if (v || connected) action('room', v);
  });
  R.roomin.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      R.roomin.blur();
    }
  });

  let lessonShown = -1;
  let countShown;
  let alertMode = '';
  let radarSig = '';

  return function update(st) {
    const s = st.s || {};
    const i = clamp(st.i | 0, 0, LESSONS.length - 1);
    const k = Math.max(0, st.k | 0);
    const targets = Array.isArray(st.targets) ? st.targets : [];
    const lesson = LESSONS[i];
    const u = st.u || {};

    /* --- sesión y objetivo --- */
    text(R.idx, 'L' + String(i + 1).padStart(2, '0'));
    if (i !== lessonShown) {
      lessonShown = i;
      for (const card of R.lgrid.children) card.classList.toggle('is-active', +card.dataset.i === i);
      text(R.mlesson, `Lección ${i + 1} de ${LESSONS.length} · ${lesson.name}`);
    }
    text(R.title, typeof st.title === 'string' && st.title ? st.title : lesson.name);
    text(R.tag, lesson.mode);
    text(R.goal, typeof st.goal === 'string' && st.goal ? st.goal : lesson.desc);
    const total = targets.length;
    text(R.frac, total ? `${Math.min(k, total)} / ${total}` : '— / —');
    css(R.fill, 'width', (total ? clamp(k / total, 0, 1) * 100 : 0).toFixed(1) + '%');

    text(R.time, clock(st.t));
    text(R.fps, String(Math.round(st.fps) || 0));
    const peers = Number.isFinite(st.peers) ? st.peers : 0;
    text(R.net, group(peers));
    text(R.netlabel, st.connected ? 'en línea' : 'sin red');
    cls(R.netchip, 'is-off', !st.connected);
    text(R.mnet, st.connected ? 'sala en línea' : 'sin conexión');
    connected = !!st.connected;
    text(R.mpeers, `${group(peers)} pilotos`);
    cls(R.mdot, 'is-on', !!st.connected);
    text(R.camlabel, st.fpv ? 'FPV' : 'Seguida');
    text(R.mcam, st.fpv ? 'Cámara a bordo' : 'Cámara seguida');
    cls(R.cross, 'is-fpv', !!st.fpv);
    if (st.count !== countShown) {
      countShown = st.count;
      for (const b of R.counts.children) b.classList.toggle('is-active', +b.dataset.v === st.count);
    }

    /* --- telemetría --- */
    const vx = s.vx || 0;
    const vz = s.vz || 0;
    text(R.alt, dec(s.y, 1));
    text(R.vs, signed(s.vy, 2));
    cls(R.vs, 'is-down', Number.isFinite(s.vy) && s.vy < 0);
    text(R.vel, dec(Math.sqrt(vx * vx + vz * vz), 1));
    const hdg = (((Math.round((s.yaw || 0) * RAD) % 360) + 360) % 360);
    text(R.hdg, String(hdg).padStart(3, '0'));
    text(R.hdgval, String(hdg).padStart(3, '0') + '°');
    text(R.pos, `x ${signed(s.x, 1)} · z ${signed(s.z, 1)}`);

    const rpm = clamp(Number.isFinite(s.rpm) ? s.rpm : 0, 0, 1);
    const bat = clamp(Number.isFinite(s.battery) ? s.battery : 1, 0, 1);
    css(R.rpmbar, 'width', (rpm * 100).toFixed(0) + '%');
    text(R.rpmtxt, Math.round(rpm * 100) + '%');
    css(R.batbar, 'width', (bat * 100).toFixed(0) + '%');
    text(R.battxt, Math.round(bat * 100) + '%');
    cls(R.batbar, 'is-low', bat < 0.2);
    for (const axis of ['gas', 'yaw', 'pitch', 'roll']) {
      const el = R['s-' + axis];
      const v = clamp(Number.isFinite(u[axis]) ? u[axis] : 0, -1, 1);
      const q = Math.round(v * 50) / 50;
      css(el, 'left', (50 + Math.min(q, 0) * 50).toFixed(0) + '%');
      css(el, 'width', (Math.abs(q) * 50).toFixed(0) + '%');
    }

    /* --- bola de actitud --- */
    const rollDeg = (s.roll || 0) * RAD;
    const pitchDeg = (s.pitch || 0) * RAD;
    css(R.aicard, 'transform', `rotate(${(-rollDeg).toFixed(2)}deg) translateY(${(-pitchDeg * PITCH_PX).toFixed(2)}px)`);
    css(R.rollmark, 'transform', `rotate(${(-rollDeg).toFixed(2)}deg)`);
    cls(R.ai, 'is-bank', Math.abs(rollDeg) > 32);
    css(R.hdgstrip, 'transform', `translateX(${(HDG_WIN / 2 - (360 + hdg) * HDG_PX).toFixed(1)}px)`);

    /* --- radar y marcador de objetivo --- */
    css(R.own, 'transform', `translate(${((s.x || 0) * RD_K).toFixed(2)}px, ${((s.z || 0) * RD_K).toFixed(2)}px) rotate(${hdg.toFixed(1)}deg)`);
    const tgt = targets[k] || targets[0];
    cls(R.bearing, 'is-hidden', !tgt);
    cls(R.range, 'is-hidden', !tgt);
    if (tgt) {
      const dx = (tgt.x || 0) - (s.x || 0);
      const dz = (tgt.z || 0) - (s.z || 0);
      const dy = (tgt.y || 0) - (s.y || 0);
      const flat = Math.hypot(dx, dz);
      const rel = (((Math.atan2(dx, -dz) - (s.yaw || 0)) * RAD + 540) % 360) - 180;
      css(R.bearing, 'transform', `rotate(${rel.toFixed(1)}deg)`);
      cls(R.bearing, 'is-back', Math.abs(rel) > 118);
      text(R.range, `${flat.toFixed(flat < 10 ? 1 : 0)} m · Δ${signed(dy, 1)}`);
    }
    const sig = k + '|' + targets.map((p) => `${p.x.toFixed(1)}:${p.y.toFixed(1)}:${p.z.toFixed(1)}:${p.r.toFixed(1)}`).join(';');
    if (sig !== radarSig) {
      radarSig = sig;
      R.rtgts.replaceChildren(
        ...targets.map((p, n) => {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('cx', ((p.x || 0) * RD_K).toFixed(2));
          c.setAttribute('cy', ((p.z || 0) * RD_K).toFixed(2));
          c.setAttribute('r', Math.max(1.6, (p.r || 1) * RD_K).toFixed(2));
          if (n === k) c.setAttribute('class', 'is-now');
          else if (n < k) c.setAttribute('class', 'is-past');
          return c;
        })
      );
    }

    /* --- avisos --- */
    text(R.msg, st.message || '');
    cls(R.msg, 'is-live', !!st.message);
    const crashed = !!s.crashed;
    const done = !!st.done && !crashed;
    cls(R.alert, 'is-live', crashed || done);
    if (crashed || done) {
      const mode = crashed ? 'crash' : 'done';
      if (mode !== alertMode) {
        alertMode = mode;
        R.alert.dataset.mode = mode;
        R.alertic.innerHTML = crashed ? ICON.alert : ICON.target;
        text(R.alerttxt, crashed ? 'Impacto — la nave está fuera de juego' : 'Objetivo cumplido');
        R.alertbtn.dataset.act = crashed || i === LESSONS.length - 1 ? 'reset' : 'next';
        text(R.alertbtn, crashed ? 'Reiniciar' : i < LESSONS.length - 1 ? 'Siguiente lección' : 'Repetir');
      }
    } else {
      alertMode = '';
    }

    /* --- pausa --- */
    cls(root, 'is-paused', !!st.paused);
    cls(R.scrim, 'is-open', !!st.paused);
    R.scrim.setAttribute('aria-hidden', st.paused ? 'false' : 'true');
    if ('inert' in HTMLElement.prototype) R.flight.inert = !!st.paused;
  };
}

/* ------------------------------------------------------------------ construcción estática */

function buildLadder(g) {
  if (!g) return;
  const out = [];
  for (const d of [10, 20, 30]) {
    const w = d === 30 ? 30 : 20;
    for (const dir of [1, -1]) {
      const y = (60 - dir * d * PITCH_PX).toFixed(1);
      out.push(`<line x1="${(60 - w / 2).toFixed(1)}" y1="${y}" x2="54" y2="${y}"/><line x1="66" y1="${y}" x2="${(60 + w / 2).toFixed(1)}" y2="${y}"/>`);
      out.push(`<text class="ph-ai-lbl" x="${(60 - w / 2 - 5).toFixed(1)}" y="${y}">${d}</text><text class="ph-ai-lbl" x="${(60 + w / 2 + 5).toFixed(1)}" y="${y}">${d}</text>`);
    }
  }
  g.innerHTML = out.join('');
}

function buildRollTicks(g) {
  if (!g) return;
  const out = [];
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const rad = a / RAD;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const r1 = 42.5;
    const r2 = a === 0 ? 51.5 : a % 15 === 0 ? 49.5 : 47.5;
    out.push(`<line${a === 0 ? ' class="is-top"' : ''} x1="${(60 + sin * r1).toFixed(2)}" y1="${(60 - cos * r1).toFixed(2)}" x2="${(60 + sin * r2).toFixed(2)}" y2="${(60 - cos * r2).toFixed(2)}"/>`);
  }
  g.innerHTML = out.join('');
}

function buildHdgTape(strip) {
  if (!strip) return;
  const span = 360 * HDG_PX;
  strip.style.width = Math.round(span * 3) + 'px';
  const frag = document.createDocumentFragment();
  for (let copy = 0; copy < 3; copy++) {
    for (let d = 0; d < 360; d += 10) {
      const tick = document.createElement('span');
      tick.className = 'hdg-tick' + (d % 30 === 0 ? ' is-major' : '');
      tick.style.left = (copy * span + d * HDG_PX).toFixed(1) + 'px';
      if (d % 90 === 0) {
        tick.classList.add('is-cardinal');
        tick.textContent = ['N', 'E', 'S', 'O'][d / 90];
      } else if (d % 30 === 0) {
        tick.textContent = String(d / 10).padStart(2, '0');
      }
      frag.appendChild(tick);
    }
  }
  strip.appendChild(frag);
}

function buildLessons(grid) {
  grid.replaceChildren(
    ...LESSONS.map((l, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ph-lcard';
      b.dataset.act = 'lesson';
      b.dataset.i = String(i);
      b.innerHTML =
        `<span class="lcard-no">${String(i + 1).padStart(2, '0')}</span>` +
        `<span class="lcard-body"><b>${l.name}</b><i>${l.sub}</i><p>${l.desc}</p></span>` +
        `<span class="lcard-mode">${l.mode}</span>` +
        `<span class="lcard-live">en curso</span>`;
      return b;
    })
  );
}

function buildCounts(wrap) {
  wrap.replaceChildren(
    ...COUNTS.map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ph-cbtn';
      b.dataset.act = 'count';
      b.dataset.v = String(n);
      b.textContent = group(n);
      return b;
    })
  );
}
