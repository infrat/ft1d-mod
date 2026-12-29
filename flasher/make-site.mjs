// Makes the published site from index.html and the texts in i18n.js: one page for each language with the texts already in the HTML,
// so that search engines and link previews see them without running the scripts, and sitemap.xml.
// usage: node make-site.mjs DIRECTORY [VERSION]     VERSION is added to the addresses of scripts and styles, so that a page never mixes old and new files
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import './i18n.js'; import './fingerprints.js'; import './firmware.js'; import './patches.js';

export const SITE = 'https://infrat.github.io/overtone/';
// The address of the counter, from ../counter/template.yaml. Empty: the published page counts nothing and makes no network requests.
export const COUNTER = 'https://zkip56bdjr7otkspdtc4attahe0vlics.lambda-url.eu-central-1.on.aws/';
const { TEXTS, text, offersUsa } = globalThis.FT1D, here = new URL('./', import.meta.url);
const PAGES = [{ lang: 'en', path: '', locale: 'en_US' }, { lang: 'pl', path: 'pl/', locale: 'pl_PL' }];
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function page(html, { lang, path, locale }, version = '', counter = COUNTER, usa = offersUsa()) {
  const t = key => { if (!(key in TEXTS[lang])) throw new Error(`no text ${key} in ${lang}`); return esc(text(lang, key, usa)); };
  const up = '../'.repeat(path.split('/').length - 1), v = version && '?' + version;
  const links = [`<link rel="canonical" href="${SITE}${path}">`, ...PAGES.map(p => `<link rel="alternate" hreflang="${p.lang}" href="${SITE}${p.path}">`),
    `<link rel="alternate" hreflang="x-default" href="${SITE}">`, `<meta property="og:url" content="${SITE}${path}">`, `<meta property="og:locale" content="${locale}">`,
    ...counter ? [`<meta name="counter" content="${esc(counter)}">`] : []];
  return html
    .replace('id="usastate" class="wip"', all => usa ? 'id="usastate" class="ok"' : all)
    .replace('<html lang="en">', `<html lang="${lang}">`)
    .replace('</head>', links.join('\n') + '\n</head>')
    .replace("default-src 'none';", all => counter ? `${all} connect-src ${esc(counter)};` : all)
    .replace(/(<(\w+)[^>]*\sdata-t="([^"]+)"[^>]*>)(?=<\/\2>)/g, (_, tag, name, key) => tag + t(key))
    .replace(/\sdata-t-label="([^"]+)"/g, (all, key) => `${all} aria-label="${t(key)}"`)
    .replace(/\sdata-t-content="([^"]+)"/g, (_, key) => ` content="${t(key)}"`)
    .replace(/(<a data-lang="(\w+)" href=")[^"]*"/g, (_, start, l) => `${start}${up}${PAGES.find(p => p.lang === l).path || (up ? '' : './')}" aria-current="${l === lang}"`)
    .replace(/(src|href)="([a-z0-9-]+\.(?:js|css))"/g, (_, attr, file) => `${attr}="${up}${file}${v}"`);
}

export const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${PAGES.map(p => `<url><loc>${SITE}${p.path}</loc>${PAGES.map(q => `<xhtml:link rel="alternate" hreflang="${q.lang}" href="${SITE}${q.path}"/>`).join('')}</url>`).join('\n')}
</urlset>
`;

export const pages = (version, counter, usa) => PAGES.map(p => ({ ...p, html: page(readFileSync(new URL('index.html', here), 'utf8'), p, version, counter, usa) }));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, version] = process.argv.slice(2);
  if (!dir) { console.error('usage: node make-site.mjs DIRECTORY [VERSION]'); process.exit(1); }
  for (const p of pages(version)) { mkdirSync(`${dir}/${p.path}`, { recursive: true }); writeFileSync(`${dir}/${p.path}index.html`, p.html); }
  for (const f of readdirSync(here).filter(f => /\.(js|css)$/.test(f))) copyFileSync(new URL(f, here), `${dir}/${f}`);
  writeFileSync(`${dir}/sitemap.xml`, sitemap());
}
