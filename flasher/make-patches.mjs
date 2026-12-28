// Makes patches.js, the versions offered by the page, from the patch files of the releases.
// usage: node make-patches.mjs FILE.json ... > patches.js     without files the page offers only the original firmware
import { readFileSync } from 'node:fs';
import './patch.js';
const order = p => p.version.split(/[.-]/).slice(0, 3).map(Number);
const all = process.argv.slice(2).map(f => globalThis.FT1D.parsePatch(readFileSync(f, 'utf8')));
all.sort((a, b) => { const [x, y] = [order(a), order(b)]; return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
console.log(`// Released versions, the newest first. Made by make-patches.mjs, do not edit.
globalThis.FT1D = Object.assign(globalThis.FT1D || {}, { PATCHES: [${all.map(p => '\n' + JSON.stringify(p)).join(',')}${all.length ? '\n' : ''}] });`);
