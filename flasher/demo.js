// The demo: recorded screens of the firmware (screens.js) and the keys that lead from one to another. It does not touch the flasher.
(function () {
  'use strict';
  const { DEMO, TEXTS } = globalThis.FT1D, $ = id => document.getElementById(id);
  const t = key => TEXTS[document.documentElement.lang]?.[key] ?? key;
  const { w: W, h: H, nodes, scenes } = DEMO, SIZE = W * H / 8, ICONS = 9;      // rows for the icons below the picture
  const HOMES = Object.values(DEMO.homes).flat(), still = matchMedia('(prefers-reduced-motion: reduce)');
  let pictures = null, at = DEMO.home, mode = 0, said = 'demo.home', playing = null, timer = 0;

  // the shapes of the two icons are our own
  const F = ['########', '##    ##', '## #####', '##   ###', '## #####', '## #####', '########'], BATTERY = ['  #############', '  #           #', '### ## ## ##  #', '### ## ## ##  #', '### ## ## ##  #', '  #           #', '  #############'];
  function paint(canvas, n, icons) {
    if (!pictures || !canvas.clientWidth) return;
    const px = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio / W)), rows = H + (icons ? ICONS : 0), gap = icons && px > 4 ? 1 : 0;        // the grid of the display only on the large screen
    canvas.width = W * px; canvas.height = rows * px;
    const c = canvas.getContext('2d'), css = getComputedStyle(canvas); c.fillStyle = css.color;
    const dot = (x, y) => c.fillRect(x * px, y * px, px - gap, px - gap);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (pictures[n * SIZE + (i >> 3)] >> (7 - (i & 7)) & 1) dot(x, y); }
    if (icons) for (const [shape, left, on] of [[F, 1, DEMO.f.includes(n)], [BATTERY, W - 16, true]]) if (on) shape.forEach((row, y) => [...row].forEach((q, x) => { if (q === '#') dot(left + x, H + 1 + y); }));
  }

  function pick(name) {
    const [kind, a, b] = name.split(' ');
    return kind === 'mode' ? DEMO.homes[a][0] : kind === 'pair' ? DEMO.pairs[a][b] : scenes[a].at(+b)[1];
  }
  function drawAll() { document.querySelectorAll('[data-shot]').forEach(c => paint(c, pick(c.dataset.shot), false)); paint($('screen'), at, true); }

  const KEYS = [['DISP', 'DISP', 'SET'], ['F', 'F'], ['-', '◀', '', 'key.minus'], ['+', '▶', '', 'key.plus'],
    ['DX', 'Dx'], ['1', '1'], ['2', '2', 'ABC'], ['3', '3', 'DEF'], ['BAND', 'BAND'], ['GM', 'GM'], ['4', '4', 'GHI'], ['5', '5', 'JKL'], ['6', '6', 'MNO'], ['VM', 'V/M'],
    ['ENT', 'ENT'], ['7', '7', 'PQRS'], ['8', '8', 'TUV'], ['9', '9', 'WXYZ'], ['0', '0']];
  const buttons = {}, to = k => nodes[at].to[k];

  function draw() {
    paint($('screen'), at, true);
    for (const [k, b] of Object.entries(buttons)) b.classList.toggle('live', !playing && (to(k) !== undefined || k === 'DISP' && to('HDISP') !== undefined));
    document.querySelectorAll('[data-scene]').forEach(b => { const on = playing === b.dataset.scene; b.setAttribute('aria-pressed', on); b.title = on ? t('demo.stop') : ''; });
    $('say').textContent = t(said);
  }

  function show(n) { at = n; if (nodes[n].mode !== undefined) mode = nodes[n].mode; }
  function move(n) {                                                  // the layout chosen in SET is not a part of the recorded screens, so it is remembered here
    const home = HOMES.indexOf(n);
    if (home >= 0) n = DEMO.homes[mode][home % 2];
    else if (nodes[n].mode !== undefined && nodes[at].mode === undefined) n = nodes.findIndex(x => x.mode === mode);
    show(n);
  }
  function settle() {                                                 // what the radio does by itself after a moment
    clearTimeout(timer); const next = to('*');
    if (next !== undefined) timer = setTimeout(() => { move(next); settle(); }, 1300);
    draw();
  }

  function press(k) {
    stop();
    if (to(k) === undefined) { said = k === 'DISP' && to('HDISP') !== undefined ? 'demo.hold' : 'demo.none'; return draw(); }
    move(to(k)); said = HOMES.includes(at) ? DEMO.f.includes(at) ? 'demo.f' : 'demo.home' : 'demo.use'; settle();
  }

  function stop() { clearTimeout(timer); playing = null; document.querySelectorAll('.keys .down').forEach(b => b.classList.remove('down')); }
  function play(name) {
    stop(); playing = name; said = `demo.${name}.d`; mode = 0; show(DEMO.home); draw();
    const steps = scenes[name]; let i = 0;
    const next = () => {
      if (i === steps.length) { playing = null; return settle(); }
      const [k, n] = steps[i++], held = k.length > 1 && k[0] === 'H', b = buttons[held ? k.slice(1) : k], quick = /^\d$/.test(k) && i > 4 || /^[+-]$/.test(k) && steps[i]?.[0] === k && nodes[n].mode === undefined;        // typing and moving along a list
      b?.classList.add('down');
      timer = setTimeout(() => {
        show(n); draw();
        timer = setTimeout(() => { b?.classList.remove('down'); timer = setTimeout(next, quick ? 160 : k === '*' ? 1100 : 750); }, 140);
      }, held ? 700 : k === '*' ? 500 : 60);
    };
    timer = setTimeout(next, 900);
  }

  for (const [k, label, letters, aria] of KEYS) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'key'; b.dataset.key = k; b.append(label);
    if (letters) { const s = document.createElement('small'); s.textContent = letters; b.append(s); }
    if (aria) b.dataset.tLabel = aria;
    let hold = 0, held = false;
    b.addEventListener('pointerdown', () => { held = false; if (to('H' + k) !== undefined) hold = setTimeout(() => { held = true; press('H' + k); }, 500); });
    for (const e of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(e, () => clearTimeout(hold));
    b.addEventListener('contextmenu', e => e.preventDefault());         // a long touch
    b.addEventListener('click', e => {                                // detail 0: the button was used from the keyboard, where holding is not possible
      if (held) held = false; else press(e.detail === 0 && to(k) === undefined && to('H' + k) !== undefined ? 'H' + k : k);
    });
    buttons[k] = b; $('keys').append(b);
  }
  $('demo').addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = /^\d$/.test(e.key) ? e.key : { ArrowLeft: '-', ArrowUp: '-', ArrowRight: '+', ArrowDown: '+', f: 'F', Backspace: 'F', d: 'DISP' }[e.key];
    if (k) { e.preventDefault(); press(k === 'DISP' && to(k) === undefined ? 'HDISP' : k); }
  });
  $('scenes').addEventListener('click', e => {
    const name = e.target.closest('[data-scene]')?.dataset.scene; if (!name) return;
    if (playing === name) { stop(); said = 'demo.use'; settle(); } else play(name);
  });
  document.addEventListener('language', draw);
  new ResizeObserver(drawAll).observe(document.body);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawAll);

  (async () => {
    const packed = Uint8Array.from(atob(DEMO.pictures), c => c.charCodeAt(0));
    pictures = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    drawAll(); draw();
    if (!still.matches) timer = setTimeout(() => { if (at === DEMO.home && !playing) play('names'); }, 1500);      // once, until a key is pressed
  })();
})();
