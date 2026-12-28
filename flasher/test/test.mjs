// Tests of the protocol, the image check and the texts on a simulated radio. No real port is used.
// usage: node test/test.mjs [EXP.bin [USA.bin [PATCHED.bin ...]]]     without the files the checks that need Yaesu images are skipped
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import '../protocol.js'; import '../fingerprints.js'; import '../firmware.js'; import '../i18n.js'; import './radio.js';
const { Boot, inspect, md5, verdict, TEXTS } = globalThis.FT1D, { Radio } = globalThis;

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
const must = (ok, why) => { if (!ok) throw new Error(why); };

const T = {
  'flashing at 38400': async () => { const x = await good({}); must(String(x.r.opens) === '19200,38400', x.r.opens); },
  'slow mode does not reopen the port': async () => { const x = await good({}, { slow: true }); must(String(x.r.opens) === '19200', x.r.opens); },
  'first speed rejected': async () => { const x = await good({ baud: 1 }); must(x.r.log.includes(19200), x.r.log); },
  'start only at 9600': () => good({ start: 9600 }),
  'line noise at the start': () => good({ noise: 1 }),
  'retries after a bad checksum': () => good({ sum10: 1, sum11: 2, sum50: 3 }),
  'the check erases nothing': async () => { const x = await run({}, { only: true }); must(!x.error && untouched(x.r) && !x.r.log.includes('erase') && verdict(x.b.info).ok, 'changed'); },
  'another chip is refused': async () => { const x = await bad({ chip: '4C99R5F00000X' }, 'notChecked', false); must(untouched(x.r) && !verdict(x.b.info).checks.chip, 'changed'); },
  'another memory size is refused': async () => { const x = await bad({ areas: [1, 0, 0, 0, 0, 0, 7, 0xff, 0xff] }, 'notChecked', false); must(untouched(x.r), 'changed'); },
  'another block size is refused': async () => { const x = await bad({ unit: 256 }, 'notChecked', false); must(untouched(x.r), 'changed'); },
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
  'both languages have the same texts': () => {
    const [p, e] = [TEXTS.pl, TEXTS.en].map(t => Object.keys(t).sort()); must(String(p) === String(e), p.filter(k => !e.includes(k)) + ' / ' + e.filter(k => !p.includes(k)));
    for (const k of p) { const v = t => String((t[k].match(/\{\w+\}/g) ?? []).sort()); must(v(TEXTS.pl) === v(TEXTS.en), k); }
  },
  'every text used on the page exists': () => {
    const at = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    const used = [...at('index.html').matchAll(/data-t(?:-label)?="([^"]+)"/g), ...at('app.js').matchAll(/\bt\('([^'$]+)'/g)].map(m => m[1]).filter(k => !k.endsWith('.'));
    const steps = [...at('protocol.js').matchAll(/ask\('(\w+)'/g)].map(m => 'step.' + m[1]), errors = [...at('protocol.js').matchAll(/FlashError\('(\w+)'/g)].map(m => 'err.' + m[1]);
    const logs = [...at('protocol.js').matchAll(/this\.log\('(\w+)'/g)].map(m => 'log.' + m[1]), miss = [...used, ...steps, ...errors, ...logs].filter(k => !(k in TEXTS.en));
    must(used.length > 40 && !miss.length, miss);
  },
};
const [exp, usa, ...patched] = process.argv.slice(2).map(f => new Uint8Array(readFileSync(f)));
if (exp) T['original EXP: recognized and flashed'] = async () => { must((await inspect(exp)).kind === 'original', 'kind'); await good({}, { image: exp }); };
if (usa) T['USA image is refused'] = async () => { const i = await inspect(usa); must(i.kind === 'usa' && !i.ok, i.kind); };
patched.forEach((p, n) => { T['modified image ' + (n + 1)] = async () => { const i = await inspect(p); must(i.ok && i.kind === 'modified', JSON.stringify(i)); }; });

let errors = 0;
for (const [name, f] of Object.entries(T)) {
  try { await f(); console.log('ok   ', name); } catch (e) { errors++; console.log('FAIL ', name, e); }
}
console.log('errors:', errors); process.exit(errors ? 1 : 0);
