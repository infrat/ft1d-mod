// The page: keeps the state, draws it in the chosen language and starts the protocol. No firmware logic here.
(function () {
  'use strict';
  const { Boot, FlashError, inspect, unpack, applyPatch, regionOf, offersUsa, PATCHES, TEXTS, text } = globalThis.FT1D;
  const $ = id => document.getElementById(id);
  const CELLS = 40, USA = offersUsa();
  const patches = region => PATCHES.filter(p => regionOf(p) === region);

  // /pl/ is always in Polish; the main address follows the earlier choice, then the browser
  let lang = document.documentElement.lang === 'pl' ? 'pl' : '';
  if (!lang) try { lang = localStorage.getItem('lang') || ''; } catch { /* not essential */ }
  if (!TEXTS[lang]) lang = navigator.language?.toLowerCase().startsWith('pl') ? 'pl' : 'en';

  // phase: idle, checking, checked, starting, erasing, writing, done, failed
  // region: exp or usa, chosen by the user, null before that; source: the file chosen by the user
  // base: the original taken from the user's file; choice: a patch or null for the original; file: what will be written
  const S = { phase: 'idle', region: USA ? null : 'exp', source: null, base: null, choice: patches('exp')[0] ?? null, problem: null, file: null, reading: false, info: null, stale: false, boot: null, progress: null, error: null, broken: false, log: [] };
  const busy = () => ['checking', 'starting', 'erasing', 'writing'].includes(S.phase);
  const flashing = () => ['starting', 'erasing', 'writing'].includes(S.phase);

  function t(key, params = {}) {
    return (text(lang, key, USA) ?? key).replace(/\{(\w+)\}/g, (_, k) => k === 'step' ? t('step.' + params.step) : params[k] ?? '');
  }
  function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }

  function log(key, params = {}) {
    S.log.push({ at: new Date().toLocaleTimeString('pl-PL'), key, params }); drawLog();
  }
  const logText = () => S.log.map(l => `${l.at}  ${t(l.key, l.params)}`).join('\n');
  function drawLog() { $('log').textContent = logText(); $('log').scrollTop = $('log').scrollHeight; $('logbox').hidden = !S.log.length; }

  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // Adds 1 to the counter of ../counter. Only the published pages have its address, and a failure changes nothing for the user.
  const counter = document.querySelector('meta[name=counter]')?.content;
  function count(event, file) {
    if (counter) fetch(counter, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, body: `${event} ${file.version ?? 'other'}` }).catch(() => {});
  }

  function drawFile() {
    const f = S.file, box = $('fileinfo'); box.replaceChildren(); $('source').replaceChildren();
    $('pick').textContent = t(f || S.base ? 's2.other' : 's2.pick');
    $('save').hidden = !f?.ok || !S.base;
    drawVersions();
    if (S.base) $('source').append(el('p', 'note good', t('s2.found', { name: S.base.name, region: S.region.toUpperCase() })));
    if (S.reading) return box.append(el('p', 'quiet', t('s2.reading')));
    if (S.problem) box.append(el('p', 'note bad', t('file.' + S.problem)));
    if (!f) return;
    const dl = el('dl', '', el('dt', '', '.bin'), el('dd', '', f.name));
    if (f.md5) dl.append(el('dt', '', 'MD5'), el('dd', '', f.md5), el('dt', '', t('file.sum')), el('dd', '', f.sum));
    box.append(dl, el('p', 'note ' + (f.ok ? 'good' : 'bad'), t('file.' + f.kind, { ...f, size: f.size.toLocaleString(lang) })));
  }

  let versions = [];                                                // the last one is null: the original
  function drawVersions() {
    $('versions').hidden = !S.base; $('versions').disabled = flashing(); $('noversions').hidden = patches(S.region).length > 0;
    const drawn = `${lang} ${S.region}`;
    if ($('choices').dataset.drawn !== drawn) {                      // only when something changes, so that the keyboard focus stays
      $('choices').dataset.drawn = drawn; versions = [...patches(S.region), null];
      $('choices').replaceChildren(...versions.map(p => {
        const input = el('input'); input.type = 'radio'; input.name = 'version';
        input.addEventListener('change', () => choose(p));
        const about = p ? t('s2.build', { build: p.build ?? '–' }) : t('s2.original.d');
        return el('label', '', input, el('span', '', p ? `Overtone Firmware ${p.version}` : t('s2.original'), el('small', '', about)));
      }));
    }
    $('choices').querySelectorAll('input').forEach((i, n) => { i.checked = versions[n] === S.choice; });
  }

  function drawChip() {
    const box = $('chipinfo'); box.replaceChildren();
    if (!S.info) return;
    const dl = el('dl');
    const row = (key, got) => dl.append(el('dt', '', t('c.' + key)), el('dd', '', got || '–'));
    row('chip', S.info.chip);
    row('unit', S.info.unit + ' B');
    const p = el('p', 'note good', t('c.good'));
    if (S.phase === 'checked') p.append(' ', t('c.keep'));
    box.append(dl, p);
    if (S.stale) box.append(el('p', 'quiet', t('c.stale')));
  }

  function drawDisplay() {
    $('state').textContent = t('d.' + (S.phase === 'checked' ? 'ready' : S.phase));
    const p = S.phase === 'done' ? { i: 1, n: 1 } : S.progress, share = p ? p.i / p.n : 0, percent = Math.floor(share * 100);
    $('percent').textContent = p ? percent + '%' : '';
    [...$('cells').children].forEach((c, i) => c.classList.toggle('on', i < Math.round(share * CELLS)));
    $('cells').setAttribute('aria-valuenow', percent);
    $('detail').textContent = S.info ? S.info.chip : '';
    $('left').textContent = S.phase === 'writing' && p?.left != null ? t('d.left', { time: clock(p.left) }) : '';
  }

  function drawResult() {
    $('checkerror').replaceChildren(); $('result').replaceChildren();
    const box = $(S.at === 'flash' ? 'result' : 'checkerror');       // next to the button that was used
    if (S.phase === 'done') return box.append(el('p', 'note good', t('done')));
    if (!S.error) return;
    const p = el('p', 'note bad', el('strong', '', t('err.' + S.error.code, S.error.params)));
    if (S.broken) p.append(el('strong', '', t('rescue.t')), t('rescue.d')); else if (S.error.code !== 'openFailed') p.append(t('safe'));
    box.append(p);
  }

  function drawButtons() {
    const ok = 'serial' in navigator, confirmed = [...$('confirm').querySelectorAll('input')].every(i => i.checked);
    const ready = S.phase === 'checked';
    $('nosupport').hidden = ok;
    $('check').disabled = !ok || busy();
    $('check').textContent = t(S.phase === 'checking' ? 's3.busy' : S.info ? 's3.again' : 's3.go');
    $('stop').hidden = S.phase !== 'checking';
    $('file').disabled = flashing() || !S.region; $('pick').classList.toggle('off', $('file').disabled);
    $('regions').hidden = !USA; $('regions').disabled = flashing();
    $('myregion').textContent = t(S.region === 'usa' ? 'm.region.usa' : 'm.region');
    $('regionok').disabled = !S.region;
    $('confirm').disabled = flashing(); $('slow').disabled = flashing();
    const miss = [!S.region && 'region', !S.file?.ok && 'file', !ready && 'check', !confirmed && 'confirm'].filter(Boolean);
    $('write').disabled = busy() || miss.length > 0;
    $('missing').textContent = busy() || S.phase === 'done' || !miss.length ? '' : t('s4.missing', { list: miss.map(k => t('miss.' + k)).join(', ') });
  }

  function draw() {
    document.documentElement.lang = lang; document.title = t('title');
    document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
    document.querySelectorAll('[data-t-label]').forEach(e => e.setAttribute('aria-label', t(e.dataset.tLabel)));
    document.querySelectorAll('[data-lang]').forEach(a => a.setAttribute('aria-current', a.dataset.lang === lang));
    $('usastate').className = USA ? 'ok' : 'wip';
    if (S.file) $('dlgtext').textContent = question();
    drawLog(); update();
    document.dispatchEvent(new Event('language'));                   // demo.js draws its own texts
  }
  const question = () => t('dlg.text', { name: S.file.name, region: S.region.toUpperCase() });
  function update() { drawFile(); drawChip(); drawDisplay(); drawResult(); drawButtons(); }

  async function take(file) {
    if (!file || flashing() || !S.region) return;
    const region = S.region, look = b => inspect(b, region); S.source = file;
    const job = S.job = {}, late = () => S.job !== job;               // late: another file or version was chosen in the meantime
    S.file = null; S.problem = null; S.reading = true; update();
    try {
      let bytes = new Uint8Array(await file.arrayBuffer()), name = file.name;
      const found = await unpack(name, bytes, async b => (await look(b)).kind === 'original');
      if (found) { bytes = found.image; name = found.program; }
      const info = await look(bytes);
      if (late()) return;
      if (info.kind === 'original') { S.base = { name, bytes }; return await build(); }
      S.base = null; S.file = { name, bytes, ...info };
    } catch (e) { if (late()) return; S.base = null; S.problem = e.kind ?? 'unreadable'; }
    S.reading = false; update();
  }

  function chooseRegion(region) {                                     // the other image from the same package, and the user confirms the version of the radio again
    if (flashing() || region === S.region) return;
    Object.assign(S, { region, choice: patches(region)[0] ?? null, problem: null, base: null, file: null });
    $('regionok').checked = false;
    if (S.source) take(S.source); else update();
  }

  function choose(p) { if (!flashing()) { S.choice = p; S.problem = null; build(); } }

  async function build() {                                            // the chosen version from the original
    const job = S.job = {}, p = S.choice, base = S.base, region = S.region; let file = null, problem = S.problem;
    S.file = null; S.reading = !!base; update();
    if (base) try {
      const bytes = p ? await applyPatch(base.bytes, p) : base.bytes;
      file = { name: `ft1d_3.01_${region === 'usa' ? 'usa_' : ''}${p ? 'overtone_' + p.version.replace(/[^\w.-]+/g, '_') : 'original'}.bin`, version: p?.version ?? 'original', bytes, ...await inspect(bytes, region) };
    } catch (e) { problem = e.kind ?? 'unreadable'; }
    if (S.job !== job) return;
    Object.assign(S, { file, problem, reading: false }); update();
  }

  function save() {
    const a = el('a'), url = URL.createObjectURL(new Blob([S.file.bytes], { type: 'application/octet-stream' }));
    a.href = url; a.download = S.file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (!S.file.saved) count('save', S.file);                         // the same file saved again is not counted
    S.file.saved = true;
  }

  function fail(e) {
    S.error = e instanceof FlashError ? e : new FlashError('unexpected', { detail: e.message });
    S.phase = 'failed'; S.stale = !!S.info;
    log('err.' + S.error.code, S.error.params);
  }

  async function check() {
    let port; S.at = 'check';
    try { port = await navigator.serial.requestPort(); } catch (e) { if (e.name === 'NotFoundError') return; fail(e); return update(); }
    await S.boot?.close();
    // S.broken stays: only a successful flash repairs an interrupted one.
    Object.assign(S, { phase: 'checking', info: null, stale: false, error: null, progress: null, stopped: false });
    const { usbVendorId: v, usbProductId: p } = port.getInfo(), h = x => x.toString(16).padStart(4, '0');
    if (v !== undefined) log('log.port', { id: `${h(v)}:${h(p)}` });
    const boot = S.boot = new Boot(port, (k, q) => log('log.' + k, q));
    update();
    try {
      S.info = await boot.identify(); S.phase = 'checked';
      boot.link.onlost = () => { if (S.phase === 'checked') { fail(new FlashError('lost')); boot.close(); update(); } };
    } catch (e) {
      await boot.close();
      if (S.stopped) { S.phase = 'idle'; log('log.cancelled'); } else fail(e);
    }
    update();
  }

  async function flash() {
    const boot = S.boot, file = S.file, started = {}; let lock;
    Object.assign(S, { phase: 'starting', at: 'flash', error: null, progress: null }); update();
    boot.log = (k, q) => { log('log.' + k, q); if (k === 'erasing' || k === 'writing') { S.phase = k; if (k === 'writing') started.at = performance.now(); update(); } };
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not essential */ }
    try {
      await boot.flash(file.bytes, { slow: $('slow').checked, onProgress(i, n) {
        if (i % 16 && i !== n) return;
        S.progress = { i, n, left: i < 64 ? null : (performance.now() - started.at) / 1000 / i * (n - i) }; drawDisplay();
      } });
      S.phase = 'done'; S.broken = false;
    } catch (e) { S.broken ||= boot.erasing; fail(e); }
    if (S.phase === 'done') count('flash', file);
    await boot.close(); lock?.release().catch(() => {});
    update();
  }

  $('cells').append(...Array.from({ length: CELLS }, () => el('i')));
  // Changes the language in place: loading the other page would lose the chosen file and the connection with the radio.
  const published = document.querySelector('link[rel=canonical]');    // only the pages from make-site.mjs have the address /pl/
  document.querySelectorAll('[data-lang]').forEach(a => {
    a.href = a.href;                                                  // absolute, because the address of the page changes below
    a.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;               // a new tab or window
      e.preventDefault(); lang = a.dataset.lang;
      try { localStorage.setItem('lang', lang); } catch { /* not essential */ }
      if (published) history.replaceState(null, '', a.href);
      draw();
    });
  });
  document.querySelectorAll('[name=region]').forEach(i => { i.checked = false; i.addEventListener('change', () => chooseRegion(i.value)); });
  $('file').addEventListener('change', e => { take(e.target.files[0]); e.target.value = ''; });
  const drop = $('drop');
  for (const n of ['dragenter', 'dragover']) drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add('over'); });
  for (const n of ['dragleave', 'drop']) drop.addEventListener(n, () => drop.classList.remove('over'));
  for (const n of ['dragover', 'drop']) window.addEventListener(n, e => e.preventDefault());
  drop.addEventListener('drop', e => take(e.dataTransfer.files[0]));
  document.querySelectorAll('[data-how]').forEach(a => a.addEventListener('click', () => a.dataset.how.split(' ').forEach(id => { $(id).open = true; })));
  $('save').addEventListener('click', save);
  $('confirm').addEventListener('change', drawButtons);
  $('check').addEventListener('click', check);
  $('stop').addEventListener('click', () => { S.stopped = true; S.boot.close(); });
  $('write').addEventListener('click', () => { $('dlgtext').textContent = question(); $('dlg').showModal(); });
  $('no').addEventListener('click', () => $('dlg').close());
  $('yes').addEventListener('click', () => { $('dlg').close(); if (S.phase === 'checked' && S.file?.ok) flash(); });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(logText()); $('copy').textContent = t('log.copied'); setTimeout(() => { $('copy').textContent = t('log.copy'); }, 1500); } catch { /* the text can be selected by hand */ }
  });
  window.addEventListener('beforeunload', e => { if (flashing()) e.preventDefault(); });
  draw();
})();
