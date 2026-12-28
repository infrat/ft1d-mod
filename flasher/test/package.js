// A made-up Yaesu update for the tests: an updater .exe with its own cipher tables and any image, packed in a ZIP inside a ZIP.
import { crc32, deflateRawSync } from 'node:zlib';
import '../yaesu.js';
const BASE = 0x400000, RVA = 0x1000, HEAD = 0x400;

export function updater(image, { resource = 'RES_UPDATE_INFO', time = 1504858134, zone = 0 } = {}) {
  const tables = 0x2b200, dir = tables, data = dir + 0x100, exe = Buffer.alloc(HEAD + data + image.length + 0x50);
  const at = address => address - BASE - RVA + HEAD; let seed = 1;
  const random = n => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0, (seed >>> 16) % n);
  const shuffled = n => { const a = Array.from({ length: n }, (_, i) => i + 1); for (let i = n - 1; i > 0; i--) { const j = random(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  exe.write('MZ'); exe.writeUInt32LE(0x80, 0x3c); exe.write('PE', 0x80);
  exe.writeUInt16LE(1, 0x86); exe.writeUInt16LE(224, 0x94); exe.writeUInt32LE(BASE, 0x80 + 52); exe.writeUInt32LE(RVA + dir, 0x80 + 24 + 96 + 16);
  [data + image.length + 0x50, RVA, data + image.length + 0x50, HEAD].forEach((x, i) => exe.writeUInt32LE(x, 0x80 + 24 + 224 + 8 + 4 * i));
  for (let i = 0; i < 16; i++) exe.writeUInt32LE([1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1][i], at(0x423d48) + 4 * i);
  exe.set(shuffled(56).slice(0, 48), at(0x423d88)); exe.set(shuffled(32), at(0x4245e8));
  for (let i = 0; i < 0x800; i++) exe[at(0x423de8) + i] = random(2);
  for (let i = 0; i < 4 * 56; i++) exe[at(0x42b104) + i] = random(2);
  const d = HEAD + dir;                                          // one directory: the name and the data
  exe.writeUInt16LE(1, d + 12); exe.writeUInt32LE(0x80000040, d + 16); exe.writeUInt32LE(0x30, d + 20);
  exe.writeUInt32LE(RVA + data, d + 0x30); exe.writeUInt32LE(image.length + 0x50, d + 0x34);
  exe.writeUInt16LE(resource.length, d + 0x40); exe.write(resource, d + 0x42, 'utf16le');
  const pass = new Date((time + 3600 * zone) * 1000).toISOString().replace(/\D/g, '').slice(0, 14);
  exe.writeUInt32LE(time, HEAD + data);
  exe.set(new globalThis.FT1D.Cipher(new Uint8Array(exe), pass).run(image, true), HEAD + data + 4);
  return new Uint8Array(exe);
}

export function zip(files, store = false) {
  const parts = [], list = []; let at = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const n = Buffer.from(name), raw = store ? Buffer.from(bytes) : deflateRawSync(bytes), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); c.writeUInt32LE(0x02014b50);
    for (const [b, o] of [[h, 8], [c, 10]]) { b.writeUInt16LE(store ? 0 : 8, o); b.writeUInt32LE(crc32(bytes), o + 6); b.writeUInt32LE(raw.length, o + 10); b.writeUInt32LE(bytes.length, o + 14); b.writeUInt16LE(n.length, o + 18); }
    c.writeUInt32LE(at, 42); parts.push(h, n, raw); list.push(c, n); at += 30 + n.length + raw.length;
  }
  const end = Buffer.alloc(22), dir = Buffer.concat(list);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, dir, end]));
}
