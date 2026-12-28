// Takes the 1 MB firmware image out of the Yaesu update: the downloaded ZIP (with ZIPs inside) or the updater .exe.
// A port of tools/yaesu_fw.py of the firmware project. The tables of the cipher are read from the updater, nothing of Yaesu is here.
(function (root) {
  'use strict';
  const SIZE = 0x100000, LIMIT = 0x4000000;   // the image; the largest file taken out of a ZIP
  const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const is = (b, magic) => b[0] === magic.charCodeAt(0) && b[1] === magic.charCodeAt(1);

  // ---- ZIP
  async function inflate(bytes) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  function entries(zip) {                     // from the central directory at the end of the file
    const v = view(zip), out = []; let e = zip.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('not a ZIP');
    for (let n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); n; n--) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('damaged ZIP');
      const [name, extra, note] = [28, 30, 32].map(o => v.getUint16(p + o, true));
      out.push({ name: new TextDecoder().decode(zip.subarray(p + 46, p + 46 + name)), method: v.getUint16(p + 10, true),
        packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
      p += 46 + name + extra + note;
    }
    return out;
  }
  async function content(zip, e) {
    const v = view(zip), at = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true), raw = zip.subarray(at, at + e.packed);
    const data = e.method === 8 ? await inflate(raw) : e.method === 0 ? raw : null;
    if (!data || data.length !== e.size) throw new Error('damaged ZIP');
    return data;
  }
  async function* programs(name, bytes, depth = 0) {
    if (is(bytes, 'MZ')) yield [name, bytes];
    else if (is(bytes, 'PK') && depth < 3)
      for (const e of entries(bytes)) if (/\.(zip|exe)$/i.test(e.name) && e.size <= LIMIT) yield* programs(e.name.split('/').pop(), await content(bytes, e), depth + 1);
  }

  // ---- the updater (a 32-bit PE file)
  function pe(exe) {
    const v = view(exe), h = v.getUint32(0x3c, true), base = v.getUint32(h + 52, true), first = h + 24 + v.getUint16(h + 20, true);
    const parts = Array.from({ length: v.getUint16(h + 6, true) }, (_, i) => [8, 12, 16, 20].map(o => v.getUint32(first + 40 * i + o, true)));
    const at = address => {                   // address in memory -> place in the file
      const r = address - base, s = parts.find(([size, start, raw]) => start <= r && r < start + Math.max(size, raw));
      if (!s) throw new Error('no such address');
      return s[3] + r - s[1];
    };
    return { v, at, base, resources: v.getUint32(h + 24 + 96 + 16, true) };
  }
  function resource(exe, wanted) {
    const { v, at, base, resources } = pe(exe);
    if (!resources) return null;
    const top = at(base + resources);
    const walk = (dir, found) => {
      for (let n = v.getUint16(top + dir + 12, true) + v.getUint16(top + dir + 14, true), i = 0; i < n; i++) {
        const id = v.getUint32(top + dir + 16 + 8 * i, true), to = v.getUint32(top + dir + 20 + 8 * i, true); let hit = found;
        if (id >>> 31) {
          const s = top + (id & 0x7fffffff), len = v.getUint16(s, true); let name = '';
          for (let k = 0; k < len; k++) name += String.fromCharCode(v.getUint16(s + 2 + 2 * k, true));
          hit ||= name === wanted;
        }
        if (to >>> 31) { const r = walk(to & 0x7fffffff, hit); if (r) return r; }
        else if (hit) { const a = at(base + v.getUint32(top + to, true)); return exe.subarray(a, a + v.getUint32(top + to + 4, true)); }
      }
      return null;
    };
    return walk(0, false);
  }

  // ---- the cipher: DES without the initial and final permutation, with its own indexing of the S-boxes
  const TABLES = { shifts: 0x423d48, pc2: 0x423d88, boxes: 0x423de8, perm: 0x4245e8, seeds: 0x42b104 };
  class Cipher {
    constructor(exe, passphrase) {
      const { v, at } = pe(exe), take = (a, n) => exe.subarray(at(a), at(a) + n);
      this.shifts = Array.from({ length: 16 }, (_, i) => v.getUint32(at(TABLES.shifts) + 4 * i, true));
      this.pc2 = take(TABLES.pc2, 48);
      const boxes = take(TABLES.boxes, 0x800), perm = take(TABLES.perm, 32);
      this.sp = Array.from({ length: 8 }, (_, g) => Int32Array.from({ length: 64 }, (_, x) => {
        const b = k => x >> 5 - k & 1, i = b(3) * 2 + 2 | b(2) * 4 + 2 | b(1) * 8 + 2 | b(5) * 16 + 2 | b(0) * 32 + 2 | b(4) + 2; let r = 0;
        perm.forEach((p, j) => { if (p - 1 >> 2 === g && boxes[g * 256 + i + (p - 1) % 4]) r |= 1 << 31 - j; });
        return r;
      }));
      const state = new Uint8Array(64), pass = new TextEncoder().encode(passphrase); let pos = 0;
      for (let n = 0; n < 4; n++) {
        for (let i = 0; i < 8; i++) { const c = pass[pos] ?? 0; if (c) pos++; for (let k = 0; k < 8; k++) state[8 * i + k] ^= c >> 7 - k & 1; }
        this.key(take(TABLES.seeds + 0x38 * n, 56));
        const half = o => state.subarray(o, o + 32).reduce((s, b) => s << 1 | b, 0), out = this.block(half(0), half(32), true);
        for (let i = 0; i < 64; i++) state[i] = out[i >> 5] >> 31 - (i & 31) & 1;
      }
      this.key(state.subarray(0, 56));
    }
    key(bits) {
      let c = [...bits.subarray(0, 28)], d = [...bits.subarray(28, 56)];
      this.keys = this.shifts.map(s => {
        const n = s === 2 ? 2 : 1; c = [...c.slice(n), ...c.slice(0, n)]; d = [...d.slice(n), ...d.slice(0, n)];
        const cd = [...c, ...d];
        return Array.from({ length: 8 }, (_, g) => { let k = 0; for (let i = 0; i < 6; i++) k = k << 1 | cd[this.pc2[6 * g + i] - 1]; return k; });
      });
    }
    block(l, r, encrypt) {
      for (let n = 0; n < 16; n++) {
        const k = this.keys[encrypt ? n : 15 - n]; let f = 0;
        for (let g = 0; g < 8; g++) { const s = 27 - 4 * g & 31; f |= this.sp[g][(r >>> s | r << 32 - s) & 63 ^ k[g]]; }
        if (n < 15) [l, r] = [r, l ^ f]; else l ^= f;
      }
      return [l, r];
    }
    run(data, encrypt = false) {
      const out = new Uint8Array(data.length), a = view(data), b = view(out);
      for (let i = 0; i < data.length; i += 8) { const [l, r] = this.block(a.getInt32(i), a.getInt32(i + 4), encrypt); b.setInt32(i, l); b.setInt32(i + 4, r); }
      return out;
    }
  }

  // the passphrase is the build time of the resource; the updater formats it in the time zone it was made in
  function decrypt(exe) {
    const p = resource(exe, 'RES_UPDATE_INFO');
    if (!p || p.length < SIZE + 4) return null;
    const time = view(p).getUint32(0, true), data = p.subarray(4, 4 + SIZE);
    for (const h of [0, 9, ...Array.from({ length: 27 }, (_, i) => i - 12).filter(h => h && h !== 9)]) {
      const c = new Cipher(exe, new Date((time + 3600 * h) * 1000).toISOString().replace(/\D/g, '').slice(0, 14));
      if (c.run(data.subarray(SIZE - 8)).every(x => x === 0xff)) return c.run(data);   // the end of the flash is blank
    }
    return null;
  }

  // The first image that good() accepts, otherwise the first one found, null when there is none. Other programs in the package are skipped.
  async function unpack(name, bytes, good) {
    let other = null;
    try {
      for await (const [program, exe] of programs(name, bytes)) {
        let image = null;
        try { image = decrypt(exe); } catch { /* not this updater */ }
        if (!image) continue;
        const found = { program, image };
        if (await good(image)) return found;
        other ??= found;
      }
    } catch { /* a damaged ZIP: what was found before counts */ }
    return other;
  }

  root.FT1D = Object.assign(root.FT1D || {}, { unpack, Cipher });
})(globalThis);
