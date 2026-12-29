// Tests of the protocol, the image check and the texts on a simulated radio. No real port is used.
// usage: node test/test.mjs [EXP.bin [USA.bin [PATCHED.bin ...]]] [PACKAGE.zip [PATCH.json ...]]
// Without the files the checks that need Yaesu images are skipped. PATCHED.bin and PATCH.json may be for EXP or USA; every PATCH.json has to give one of PATCHED.bin.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import '../protocol.js'; import '../fingerprints.js'; import '../firmware.js'; import '../i18n.js'; import '../yaesu.js'; import '../patch.js'; import '../patches.js'; import '../screens.js'; import './radio.js';
import { COUNTER, SITE, pages, sitemap } from '../make-site.mjs';
import { updater, zip } from './package.js';
const { Boot, inspect, md5, unpack, parsePatch, applyPatch, regionOf, offersUsa, PATCHES, PRINTS, TEXTS, DEMO } = globalThis.FT1D, { Radio } = globalThis;

const img = new Uint8Array(0x100000).fill(0xff);                 // a made-up image with blank blocks inside
for (let i = 0; i < 0x18000; i++) img[i] = i * 7 + (i >> 8);
for (let i = 0x40000; i < 0x44000; i++) img[i] = i ^ i >> 5;
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

async function run(fault, { slow = false, only = false, image = img } = {}) {
  const r = new Radio(fault), b = new Boot(r); let error = null;
  const read = b.link.read.bind(b.link); b.link.read = (n, ms) => read(n, ms > 100 ? Math.min(ms, 300) : fault.mute || fault.start ? 3 : ms);
  try { await b.identify(); if (!only) await b.flash(image, { slow }); } catch (e) { if (!e.code) throw e; error = e; }
  const erasing = b.erasing; await b.close();
  return { r, b, error, erasing };
}
const good = async (f, o = {}) => { const x = await run(f, o); return !x.error && !x.r.err && !x.erasing && x.r.log.at(-1) === 'sum' && same(x.r.flash, o.image ?? img) && x || Promise.reject(x.error ?? x.r.err ?? x.r.log); };
const bad = async (f, code, erasing) => { const x = await run(f); if (x.error?.code !== code || x.erasing !== erasing || x.r.err) throw x.error ?? x.r.err ?? 'no error'; return x; };
const untouched = r => r.flash.every(x => x === 0x5a);
const sha = b => createHash('sha256').update(b).digest('hex'), text = s => new TextEncoder().encode(s);
const isImg = async b => same(b, img);
const other = img.slice(); other[5] ^= 1;
const patchOf = (from, to, changes) => ({ format: 'ft1d-patch-1', name: 'N0CALL 1.0.0', version: '1.0.0', build: '123456', base: { sha256: sha(from) }, result: { sha256: sha(to) }, changes });
const kind = async f => { try { await f(); return 'no error'; } catch (e) { return e.kind ?? e; } };
const must = (ok, why) => { if (!ok) throw new Error(why); };

const at = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const T = {
  'flashing at 38400': async () => { const x = await good({}); must(String(x.r.opens) === '19200,38400', x.r.opens); },
  'slow mode does not reopen the port': async () => { const x = await good({}, { slow: true }); must(String(x.r.opens) === '19200', x.r.opens); },
  'first speed rejected': async () => { const x = await good({ baud: 1 }); must(x.r.log.includes(19200), x.r.log); },
  'start only at 9600': () => good({ start: 9600 }),
  'line noise at the start': () => good({ noise: 1 }),
  'retries after a bad checksum': () => good({ sum10: 1, sum11: 2, sum50: 3 }),
  'the check erases nothing': async () => { const x = await run({}, { only: true }); must(!x.error && untouched(x.r) && !x.r.log.includes('erase') && x.b.info.chip === '4C01R5F61658R' && x.b.info.unit === 128, 'changed'); },
  'another chip is accepted': async () => { const x = await good({ chip: '4C99R5F00000X' }); must(x.b.info.chip === '4C99R5F00000X', x.b.info.chip); },
  'another block size is used': async () => { const x = await good({ unit: 256 }); must(x.b.info.unit === 256, x.b.info.unit); },
  'an impossible block size stops before erasing': async () => { for (const unit of [0, 100, 2048]) { const x = await bad({ unit }, 'unknownUnit', false); must(untouched(x.r), 'changed'); } },
  'no flashing without the check': async () => { const r = new Radio(), e = await new Boot(r).flash(img).catch(x => x); must(e.code === 'notChecked' && !r.sent.length, e.code); },
  'stopping during the connection': async () => {
    const r = new Radio({ mute: 1 }), b = new Boot(r); setTimeout(() => b.close(), 250);
    const e = await b.identify().catch(x => x); must(e.code === 'lost' && r.baud === 0 && r.opens.length === 1, e.code + r.opens);
    await new Promise(ok => setTimeout(ok, 200)); must(r.baud === 0, 'port reopened');
  },
  'silent radio': () => bad({ mute: 1 }, 'silent', false),
  'erase error': () => bad({ erase: 1 }, 'radioError', true),
  'block write error': () => bad({ fail: 300 }, 'radioError', true),
  'radio goes silent midway': () => bad({ die: 300 }, 'noReply', true),
  'cable unplugged midway': () => bad({ unplug: 300 }, 'lost', true),
  'bad final checksum': () => bad({ flip: 1 }, 'wrongSum', true),
  'MD5': () => { for (const n of [0, 1, 55, 56, 63, 64, 65, 1000]) must(md5(img.subarray(0, n)) === createHash('md5').update(img.subarray(0, n)).digest('hex'), n); },
  'wrong files': async () => {
    must((await inspect(new Uint8Array(1000))).kind === 'size', 'size'); must((await inspect(img)).kind === 'foreign', 'foreign');
    must((await inspect(Uint8Array.from([0x4d, 0x5a, 0, 0]))).kind === 'installer', 'exe'); must((await inspect(new Uint8Array(0))).kind === 'size', 'empty');
  },
  'a package: the image from a ZIP in a ZIP, other programs skipped': async () => {
    const inner = zip({ 'a/driver.exe': text('MZ nothing here'), 'a/tool.exe': updater(img, { resource: 'OTHER' }), 'a/readme.pdf': text('x'), 'a/main(EXP).exe': updater(img) });
    const r = await unpack('all.zip', zip({ 'USA.zip': zip({ 'main(USA).exe': updater(other) }), 'EXP.zip': inner }, true), isImg);
    must(r?.program === 'main(EXP).exe' && same(r.image, img), r?.program);
  },
  'a package without the wanted image gives the one it has': async () => { const r = await unpack('u.zip', zip({ 'main(USA).exe': updater(other) }), isImg); must(same(r.image, other), 'image'); },
  'the updater alone, built in another time zone': async () => {
    for (const zone of [9, -5]) { const r = await unpack('main.exe', updater(img, { zone }), isImg); must(r?.program === 'main.exe' && same(r.image, img), zone); }
  },
  'files without firmware': async () => {
    const z = zip({ 'main.exe': updater(img) }), broken = z.slice(); broken.fill(0, 100, 5000);
    for (const [n, b] of Object.entries({ image: img, empty: new Uint8Array(0), exe: text('MZ'), zip: text('PK'), cut: z.slice(0, 9000), broken, none: zip({ 'a.txt': text('x') }) })) must(await unpack(n, b, isImg) === null, n);
  },
  'a patch gives the exact image': async () => {
    const to = img.slice(), was = sha(img); to.set([1, 2, 3], 0x100); to.set([9], 0xfffff);
    const r = await applyPatch(img, parsePatch(JSON.stringify(patchOf(img, to, [['000100', 'AQID'], ['0fffff', 'CQ==']])))); must(same(r, to), 'image'); must(sha(img) === was, 'the original was changed');
  },
  'wrong patches are refused': async () => {
    const good = patchOf(img, other, [['000005', Buffer.from([other[5]]).toString('base64')]]), P = (c, o = {}) => kind(() => applyPatch(img, { ...good, changes: c ?? good.changes, ...o }));
    must(await P() === 'no error', 'good');
    must(await P(null, { base: { sha256: sha(other) } }) === 'otherBase', 'base'); must(await P([]) === 'wrongResult', 'result');
    for (const c of [[['0fffff', 'AQID']], [['000100', 'AQID'], ['000101', 'AQID']], [['000100', '*']]]) must(await P(c) === 'badPatch', JSON.stringify(c));
    for (const s of ['{', '{}', 'null', JSON.stringify({ ...good, format: 'x' }), JSON.stringify({ ...good, changes: [[1, 2]] }), JSON.stringify({ ...good, name: 5 })]) must(await kind(async () => parsePatch(s)) === 'badPatch', s);
  },
  'the versions on the page are valid patches of the originals, at most one for each region': () => {
    must(new Set(PATCHES.map(regionOf)).size === PATCHES.length, 'regions');
    for (const p of PATCHES) { parsePatch(JSON.stringify(p)); must(regionOf(p) && !/dev/.test(p.version), p.name); }
  },
  'the page offers only the newest version': () => {
    const dir = mkdtempSync(tmpdir() + '/patches-'), make = (...files) => execFileSync(process.execPath, [new URL('../make-patches.mjs', import.meta.url).pathname, ...files], { encoding: 'utf8', stdio: 'pipe' });
    try {
      const files = ['1.0.9', '1.0.10', '1.0.2'].map(v => { const f = `${dir}/${v}.json`; writeFileSync(f, JSON.stringify({ ...patchOf(img, other, [['000005', 'AA==']]), version: v })); return f; });
      must(String(make(...files).match(/"version":"[^"]+"/g)) === '"version":"1.0.10"', make(...files)); must(make().includes('PATCHES: []'), make());
      const add = (name, version, from) => { const f = `${dir}/${name}.json`; writeFileSync(f, JSON.stringify({ ...patchOf(from, img, [['000005', 'AA==']]), version })); return f; };
      const both = make(...files, add('usa10', '1.0.10', img.slice(1)), add('usa9', '1.0.9', img.slice(1)));
      must(String(both.match(/"version":"[^"]+"/g)) === '"version":"1.0.10","version":"1.0.10"', 'both regions of the newest version');
      let twice = ''; try { make(...files, add('again', '1.0.10', img)); } catch (e) { twice = String(e.stderr); } must(twice.includes('two files for the same original'), twice);
    } finally { rmSync(dir, { recursive: true }); }
  },
  'both languages have the same texts': () => {
    const [p, e] = [TEXTS.pl, TEXTS.en].map(t => Object.keys(t).sort()); must(String(p) === String(e), p.filter(k => !e.includes(k)) + ' / ' + e.filter(k => !p.includes(k)));
    for (const k of p) { const v = t => String((t[k].match(/\{\w+\}/g) ?? []).sort()); must(v(TEXTS.pl) === v(TEXTS.en), k); }
    must(p.filter(k => k.endsWith('.both')).every(k => p.includes(k.slice(0, -5))), 'a text only for both regions');
  },
  'every text used on the page exists': () => {
    const used = [...at('index.html').matchAll(/data-t(?:-label|-content)?="([^"]+)"/g), ...(at('app.js') + at('demo.js')).matchAll(/\bt\('([^'$]+)'/g)].map(m => m[1]).filter(k => !k.endsWith('.'));
    const steps = [...at('protocol.js').matchAll(/ask\('(\w+)'/g)].map(m => 'step.' + m[1]), errors = [...at('protocol.js').matchAll(/FlashError\('(\w+)'/g)].map(m => 'err.' + m[1]);
    const kinds = ['firmware.js', 'patch.js', 'app.js'].flatMap(f => [...at(f).matchAll(/(?:kind: |PatchError\(|problem = )'(\w+)'/g)]).map(m => 'file.' + m[1]).concat('file.exp', 'file.usa');
    const logs = [...at('protocol.js').matchAll(/this\.log\('(\w+)'/g)].map(m => 'log.' + m[1]), miss = [...used, ...steps, ...errors, ...kinds, ...logs].filter(k => !(k in TEXTS.en));
    must(used.length > 40 && kinds.length > 6 && !miss.length, miss);
  },
  'every id on the page is used once, and the script finds its elements': () => {
    const ids = [...at('index.html').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]), twice = ids.filter((x, i) => ids.indexOf(x) !== i); must(!twice.length, twice);
    const miss = [...(at('app.js') + at('demo.js')).matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]).filter(x => !ids.includes(x)); must(!miss.length, miss);
    must(/<button[^>]*id="write"/.test(at('index.html')), 'the button that writes to the radio');
  },
  'the published pages have their texts, addresses and files': () => {
    const all = pages('7'); must(all.length === Object.keys(TEXTS).length, all.length);
    for (const { lang, path, html } of all) {
      must(html.includes(`<html lang="${lang}">`) && html.includes(`<link rel="canonical" href="${SITE}${path}">`), path);
      for (const k of ['title', 'hero.title', 'description']) must(html.includes(TEXTS[lang][k]), `${lang} ${k}`);
      const empty = html.match(/<(\w+)[^>]*\sdata-t="[^"]+"[^>]*><\/\1>|<[^>]*data-t-content[^>]*>/); must(!empty, empty);
      const url = SITE + path, to = [...html.matchAll(/<a data-lang="(\w+)" href="([^"]+)" aria-current="(\w+)"/g)];
      must(to.length === all.length, 'language links');
      for (const [, l, href, now] of to) must(new URL(href, url).href === SITE + all.find(p => p.lang === l).path && (now === 'true') === (l === lang), `${lang}: ${l} ${href}`);
      const files = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)\?7)"/g)].map(m => new URL(m[1], url).href); must(files.length === 11, files);
      for (const f of files) must(f.startsWith(SITE) && at(f.slice(SITE.length, -2)), f);
      must(sitemap().includes(`<loc>${url}</loc>`), url);
    }
  },
  'USA is offered only with a patch file for it, and then the pages say so': () => {
    const was = globalThis.FT1D.PATCHES, p = r => ({ base: { sha256: PRINTS[r].sha256 } });
    try {
      for (const [list, want] of [[[], false], [[p('exp')], false], [[p('exp'), p('usa')], true]]) { globalThis.FT1D.PATCHES = list; must(offersUsa() === want, JSON.stringify(list)); }
      must(regionOf(p('exp')) === 'exp' && regionOf({ base: { sha256: sha(img) } }) === undefined, 'regionOf');
    } finally { globalThis.FT1D.PATCHES = was; }
    for (const usa of [false, true]) for (const { lang, html } of pages('7', '', usa)) {
      must(html.includes(`id="usastate" class="${usa ? 'ok' : 'wip'}"`) && html.includes(`>${TEXTS[lang]['st.usa.state' + (usa ? '.both' : '')]}</dd>`), lang + ' ' + usa);
      must(html.includes(TEXTS[lang]['need.radio' + (usa ? '.both' : '')] + '</li>') && /<fieldset id="regions" hidden>/.test(html), lang + ' ' + usa);
    }
  },
  'only a published page with a counter may use the network, and only the address of the counter': () => {
    must(COUNTER === '' || /^https:\/\/[a-z0-9]+\.lambda-url\.[a-z0-9-]+\.on\.aws\/$/.test(COUNTER), COUNTER);
    const policy = html => html.match(/Content-Security-Policy" content="([^"]+)"/)[1], url = 'https://abc.lambda-url.eu-central-1.on.aws/';
    for (const html of [at('index.html'), ...pages('7', '').map(p => p.html)]) must(!policy(html).includes('connect-src') && !html.includes('name="counter"'), 'no counter');
    for (const { html } of pages('7', url)) must(policy(html) === policy(at('index.html')).replace(';', `; connect-src ${url};`) && html.includes(`<meta name="counter" content="${url}">`), policy(html));
    for (const p of PATCHES) must(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(p.version), 'the counter refuses the version ' + p.version);
  },
  'the demo: every key leads to a recorded screen, and every screen on the page exists': async () => {
    const { nodes, scenes, pairs, homes, home, count, w, h } = DEMO, node = n => n in nodes;
    const bytes = (await new Response(new Blob([Buffer.from(DEMO.pictures, 'base64')]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()).byteLength;
    must(bytes === count * w * h / 8 && nodes.length <= count, bytes);
    must(nodes.every(n => Object.values(n.to).every(node)) && Object.values(homes).flat().every(node) && Object.values(scenes).flat().every(([, n]) => node(n)), 'a missing screen');
    must([0, 1, 2, 3].every(m => nodes.some(n => n.mode === m) && homes[m].length === 2), 'layouts');
    const seen = new Set([home]); for (const n of seen) Object.values(nodes[n].to).forEach(m => seen.add(m));
    const back = new Set(Object.values(homes).flat()); for (let grew = true; grew;) { grew = false; nodes.forEach((n, i) => { if (!back.has(i) && Object.values(n.to).some(m => back.has(m))) { back.add(i); grew = true; } }); }
    const stuck = [...seen].filter(n => !back.has(n)); must(!stuck.length, 'no way back from ' + stuck);
    for (const [, shot] of at('index.html').matchAll(/data-shot="([^"]+)"/g)) { const [kind, a, b] = shot.split(' '); must((kind === 'mode' ? homes[a][0] : kind === 'pair' ? pairs[a][b] : scenes[a].at(+b)[1]) < count, shot); }
    for (const [, name] of at('index.html').matchAll(/data-scene="([^"]+)"/g)) must(scenes[name]?.length, name);
  },
};
const [exp, usa, ...patched] = process.argv.slice(2).filter(f => f.endsWith('.bin')).map(f => new Uint8Array(readFileSync(f)));
const pack = process.argv.slice(2).find(f => f.endsWith('.zip')), jsons = process.argv.slice(2).filter(f => f.endsWith('.json'));
if (exp) T['original EXP: recognized and flashed'] = async () => { must((await inspect(exp)).kind === 'original', 'kind'); await good({}, { image: exp }); };
if (usa) {
  T['each original is accepted only for its own region'] = async () => {
    for (const [image, region, ok, kind] of [[exp, 'exp', true, 'original'], [exp, 'usa', false, 'exp'], [usa, 'usa', true, 'original'], [usa, 'exp', false, 'usa']]) { const i = await inspect(image, region); must(i.ok === ok && i.kind === kind, `${region}: ${i.kind}`); }
    must((await inspect(usa)).kind === 'usa', 'EXP is the default');
  };
  T['original USA: flashed'] = () => good({}, { image: usa });
}
patched.forEach((p, n) => { T['modified image ' + (n + 1)] = async () => { const all = await Promise.all(['exp', 'usa'].map(r => inspect(p, r))); must(all.filter(i => i.ok && i.kind === 'modified').length === 1 && all.some(i => !i.ok && ['exp', 'usa'].includes(i.kind)), JSON.stringify(all)); }; });
if (exp && pack) T['the real package gives the original'] = async () => { const r = await unpack(pack, new Uint8Array(readFileSync(pack)), async b => (await inspect(b)).kind === 'original'); must(r && same(r.image, exp), r?.program); };
if (usa && pack) T['the real package gives the USA original too'] = async () => { const r = await unpack(pack, new Uint8Array(readFileSync(pack)), async b => (await inspect(b, 'usa')).kind === 'original'); must(r && same(r.image, usa), r?.program); };
for (const json of jsons) {
  const p = parsePatch(readFileSync(json, 'utf8')), region = regionOf(p), [own, other] = region === 'usa' ? [usa, exp] : [exp, usa];
  T[`the patch file for ${region} gives the modified image: ${p.build}`] = async () => {
    const out = await applyPatch(own, p); must(patched.some(x => same(x, out)), 'image');
    if (other) must(await kind(() => applyPatch(other, p)) === 'otherBase', 'accepted for the other region');
  };
}

let errors = 0;
for (const [name, f] of Object.entries(T)) {
  try { await f(); console.log('ok   ', name); } catch (e) { errors++; console.log('FAIL ', name, e); }
}
console.log('errors:', errors); process.exit(errors ? 1 : 0);
