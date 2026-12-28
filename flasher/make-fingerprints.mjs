// Makes fingerprints.js from the unpacked Yaesu images 3.01 (tools/yaesu_fw.py extract ... in the firmware project).
// usage: node make-fingerprints.mjs EXP.bin USA.bin > fingerprints.js
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const sha = b => createHash('sha256').update(b).digest('hex');
const print = path => {
  const d = readFileSync(path);
  let used = d.length; while (d[used - 1] === 0xff) used--;
  let blocks = ''; for (let a = 0; a < used; a += 4096) blocks += sha(d.subarray(a, a + 4096)).slice(0, 8);
  return { sha256: sha(d), vectors: sha(d.subarray(0, 0x400)), blocks };
};
const exp = print(process.argv[2]), usa = print(process.argv[3]); delete usa.blocks;
console.log(`// Hashes of the original FT1D firmware 3.01, made by make-fingerprints.mjs. blocks: 8 digits of SHA-256 for every 4 KB.
globalThis.FT1D = Object.assign(globalThis.FT1D || {}, { PRINTS: ${JSON.stringify({ exp, usa }, null, 1)} });`);
