// Recognizes an image file. The site carries no Yaesu code, only hashes of it (fingerprints.js).
(function (root) {
  'use strict';
  const BLOCK = 4096, SIZE = 0x100000;
  const MAX_CHANGED = 40;                   // blocks; the modified images so far change 13 or 14 of 175

  const sha = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2, '0')).join('');

  function md5(bytes) {                     // Web Crypto has no MD5, and the project names its images by MD5
    const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
    const R = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
    const len = (bytes.length + 8 >> 6) + 1 << 6, d = new Uint8Array(len), v = new DataView(d.buffer);
    d.set(bytes); d[bytes.length] = 0x80;
    v.setUint32(len - 8, bytes.length << 3, true); v.setUint32(len - 4, bytes.length >>> 29, true);
    let s = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
    const M = new Int32Array(16);
    for (let o = 0; o < len; o += 64) {
      for (let i = 0; i < 16; i++) M[i] = v.getInt32(o + 4 * i, true);
      let [a, b, c, e] = s;
      for (let i = 0; i < 64; i++) {
        const q = i >> 4;
        const f = q === 0 ? b & c | ~b & e : q === 1 ? e & b | ~e & c : q === 2 ? b ^ c ^ e : c ^ (b | ~e);
        const g = q === 0 ? i : q === 1 ? 5 * i + 1 & 15 : q === 2 ? 3 * i + 5 & 15 : 7 * i & 15;
        const t = a + f + K[i] + M[g] | 0, r = R[q][i & 3];
        a = e; e = c; c = b; b = b + (t << r | t >>> 32 - r) | 0;
      }
      s = [s[0] + a | 0, s[1] + b | 0, s[2] + c | 0, s[3] + e | 0];
    }
    const out = new DataView(new ArrayBuffer(16)); s.forEach((x, i) => out.setInt32(4 * i, x, true));
    return Array.from(new Uint8Array(out.buffer), x => x.toString(16).padStart(2, '0')).join('');
  }

  // kind: original, modified (both may be written); size, installer, usa, foreign (refused)
  async function inspect(bytes) {
    const P = root.FT1D.PRINTS, info = { size: bytes.length };
    const magic = String.fromCharCode(bytes[0], bytes[1]);
    if (bytes.length !== SIZE) return { ...info, ok: false, kind: magic === 'MZ' || magic === 'PK' ? 'installer' : 'size' };
    info.md5 = md5(bytes); info.sum = root.FT1D.sum32(root.FT1D.total(bytes));
    const vectors = await sha(bytes.subarray(0, 0x400));
    if (await sha(bytes) === P.exp.sha256) return { ...info, ok: true, kind: 'original', changed: 0 };
    if (vectors === P.usa.vectors) return { ...info, ok: false, kind: 'usa' };
    let changed = 0;
    const blocks = P.exp.blocks.length / 8;
    for (let i = 0; i < blocks; i++) if ((await sha(bytes.subarray(i * BLOCK, (i + 1) * BLOCK))).slice(0, 8) !== P.exp.blocks.substr(8 * i, 8)) changed++;
    const ok = vectors === P.exp.vectors && changed <= MAX_CHANGED;
    return { ...info, ok, kind: ok ? 'modified' : 'foreign', changed, blocks };
  }

  root.FT1D = Object.assign(root.FT1D || {}, { inspect, md5 });
})(globalThis);
