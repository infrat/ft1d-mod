// Makes patches.js, the version offered by the page, from the patch files of the releases: only the newest one is offered.
// It has one file for each version of the radio it was released for (EXP, USA).
// usage: node make-patches.mjs FILE.json ... > patches.js     without files the page offers only the original firmware
import { readFileSync } from 'node:fs';
import './patch.js';
const order = p => p.version.split(/[.-]/).slice(0, 3).map(Number);
const all = process.argv.slice(2).map(f => globalThis.FT1D.parsePatch(readFileSync(f, 'utf8')));
all.sort((a, b) => { const [x, y] = [order(a), order(b)]; return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
const newest = all.filter(p => p.version === all[0].version);
if (new Set(newest.map(p => p.base.sha256)).size !== newest.length) throw new Error(`${newest[0].version}: two files for the same original`);
console.log(`// The newest released version. Made by make-patches.mjs, do not edit.
globalThis.FT1D = Object.assign(globalThis.FT1D || {}, { PATCHES: [${newest.map(p => '\n' + JSON.stringify(p) + '\n')}] });`);
