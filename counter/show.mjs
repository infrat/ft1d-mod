// Shows the counter. Reads the table with the AWS CLI and the user's own permissions.
// usage: node counter/show.mjs [OPTIONS OF AWS]     e.g. --region eu-central-1 --profile NAME
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function report(items) {
  const rows = items.map(i => { const [event, version] = i.what.S.split(' '); return { day: i.day.S, event, version, hits: +i.hits.N }; });
  if (!rows.length) return 'Nothing counted yet.';
  const table = (title, key) => {
    const sums = {};
    for (const r of rows) (sums[r[key]] ??= { flash: 0, save: 0 })[r.event] += r.hits;
    const line = (a, b, c) => String(a).padEnd(12) + String(b).padStart(8) + String(c).padStart(12);
    return [line(title, 'flashed', 'saved .bin'), ...Object.entries(sums).sort(([a], [b]) => b.localeCompare(a, 'en', { numeric: true })).map(([k, s]) => line(k, s.flash, s.save))].join('\n');
  };
  const total = event => rows.filter(r => r.event === event && r.version !== 'original').reduce((n, r) => n + r.hits, 0);
  return [`Modified firmware: flashed ${total('flash')}, saved ${total('save')}`, table('version', 'version'), table('day (UTC)', 'day')].join('\n\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const out = execFileSync('aws', ['dynamodb', 'scan', '--table-name', 'overtone-counter', '--output', 'json', ...process.argv.slice(2)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    console.log(report(JSON.parse(out).Items));
  } catch (e) { if (e.status === undefined) console.error(e.message); process.exit(1); }
}
