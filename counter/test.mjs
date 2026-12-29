// Tests of the counter without AWS: the function is taken out of template.yaml and gets a made-up database.
// usage: node counter/test.mjs
import { readFileSync } from 'node:fs';
import { report } from './show.mjs';

const lines = readFileSync(new URL('template.yaml', import.meta.url), 'utf8').split('\n'), start = lines.findIndex(l => l.trim() === 'ZipFile: |') + 1;
const end = lines.findIndex((l, i) => i > start && l.trim() && !l.startsWith(' '.repeat(10)));
const code = lines.slice(start, end).join('\n');

const sent = [], sdk = { DynamoDBClient: class { async send(c) { sent.push(c.input); } }, UpdateItemCommand: class { constructor(input) { this.input = input; } } };
const exported = {}, env = { TABLE: 'counts', ORIGIN: 'https://infrat.github.io' };
new Function('require', 'exports', 'process', code)(name => { if (name !== '@aws-sdk/client-dynamodb') throw new Error(name); return sdk; }, exported, { env });

const call = async (body, { method = 'POST', origin = env.ORIGIN, isBase64Encoded = false } = {}) => {
  sent.length = 0;
  const { statusCode } = await exported.handler({ requestContext: { http: { method, sourceIp: '192.0.2.1' } }, headers: origin ? { origin } : {}, body, isBase64Encoded });
  return { statusCode, what: sent[0]?.Key.what.S, input: sent[0] };
};
const must = (ok, why) => { if (!ok) throw new Error(why); };
const T = {
  'flashes and saved files are counted': async () => {
    for (const m of ['flash 1.0.1', 'save 1.0.1', 'flash original', 'flash other', 'save 10.20.30']) { const r = await call(m); must(r.statusCode === 204 && r.what === m, m); }
    const r = await call(Buffer.from('flash 1.0.1').toString('base64'), { isBase64Encoded: true }); must(r.statusCode === 204 && r.what === 'flash 1.0.1', 'base64');
  },
  'the day, the message and the number are all that is stored': async () => {
    const { input } = await call('flash 1.0.1');
    must(input.TableName === 'counts' && /^\d{4}-\d\d-\d\d$/.test(input.Key.day.S) && String(Object.keys(input.Key)) === 'day,what' && input.UpdateExpression === 'ADD hits :one', JSON.stringify(input));
    must(!JSON.stringify(input).includes('192.0.2.1'), 'address');
  },
  'other messages are refused': async () => {
    for (const m of [undefined, '', 'flash', 'flash ', 'erase 1.0.1', 'flash 1.0', 'flash 1.0.1\n', 'flash 1.0.1 x', 'flash 1.0.1234', 'x'.repeat(100000)]) { const r = await call(m); must(r.statusCode === 400 && !r.input, m); }
  },
  'other websites and methods are refused': async () => {
    for (const origin of ['', 'null', 'http://localhost:8765', 'https://infrat.github.io.example.com']) { const r = await call('flash 1.0.1', { origin }); must(r.statusCode === 403 && !r.input, origin); }
    const r = await call(undefined, { method: 'GET' }); must(r.statusCode === 405 && !r.input, 'GET');
  },
  'the report adds up the days and leaves the original out of the total': () => {
    const item = (day, what, n) => ({ day: { S: day }, what: { S: what }, hits: { N: String(n) } });
    const s = report([item('2026-12-29', 'flash 1.0.9', 2), item('2026-12-30', 'flash 1.0.9', 3), item('2026-12-30', 'flash 1.0.10', 1), item('2026-12-30', 'flash original', 7), item('2026-12-30', 'save 1.0.9', 4)]);
    must(s.startsWith('Modified firmware: flashed 6, saved 4'), s); must(/^1\.0\.9 +5 +4$/m.test(s) && /^original +7 +0$/m.test(s) && /^2026-12-30 +11 +4$/m.test(s), s);
    must(s.indexOf('1.0.10') < s.indexOf('1.0.9 '), 'order'); must(report([]) === 'Nothing counted yet.', 'empty');
  },
};
let errors = 0;
for (const [name, f] of Object.entries(T)) {
  try { await f(); console.log('ok   ', name); } catch (e) { errors++; console.log('FAIL ', name, e); }
}
console.log('errors:', errors); process.exit(errors ? 1 : 0);
