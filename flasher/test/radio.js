// A simulated radio in write mode, seen as a Web Serial port. Rejects anything that is out of order.
// Faults: mute, start, chip, areas, unit, die, unplug, fail, erase, flip, noise, and counters baud, sum10, sum50.
(function (root) {
  'use strict';
  const SIZE = 0x100000;
  const total = b => b.reduce((s, x) => s + x, 0);

  class Radio {
    constructor(fault = {}, delay = 0) {
      this.f = { ...fault }; this.delay = delay; this.flash = new Uint8Array(SIZE).fill(0x5a);
      this.log = []; this.sent = []; this.err = null; this.opens = []; this.baud = 0;
      this.state = 'sync'; this.rx = []; this.blocks = 0; this.readable = this.writable = null;
    }
    getInfo() { return { usbVendorId: 0x0584, usbProductId: 0xb03a }; }

    async open({ baudRate }) {
      if (this.baud) throw new Error('The port is already open.');
      this.baud = baudRate; this.opens.push(baudRate); this.stream();
      this.writable = new WritableStream({ write: async b => { if (this.delay) await new Promise(ok => setTimeout(ok, this.delay)); this.take(b); } });
    }
    stream() { this.readable = new ReadableStream({ start: c => { this.out = c; } }); }
    async close() {
      if (this.readable?.locked || this.writable?.locked) throw new Error('Cannot close a locked port.');
      this.baud = 0; this.readable = this.writable = null;
    }
    unplug() { this.readable = this.writable = null; this.out.error(new Error('The device has been lost.')); }

    tx(b) { queueMicrotask(() => { try { this.out.enqueue(Uint8Array.from(b)); } catch { /* closed */ } }); }
    frame(h, body) { const r = [h, body.length, ...body]; this.tx([...r, -total(r) & 255]); }
    once(k) { if (this.f[k] > 0) { this.f[k]--; return true; } return false; }
    bad(why) { this.err ??= `${this.state}: ${why}`; this.state = 'dead'; }

    take(bytes) {
      for (const b of bytes) this.rx.push(b);
      for (const b of bytes) this.sent.push(b);
      while (this.rx.length && this.state !== 'dead' && this.step());
    }
    // a command with a length; undefined = wait for more bytes, null = answered with a checksum error
    cmd(c, n, err) {
      if (this.rx.length < n + 3) return undefined;
      const m = this.rx.splice(0, n + 3);
      if (m[0] !== c || m[1] !== n) { this.bad('got ' + m.slice(0, 2)); return null; }
      if (total(m) & 255) { this.bad('checksum'); return null; }
      if (this.once('sum' + c.toString(16))) { this.tx([err, 0x11]); return null; }
      return m.slice(2, -1);
    }
    expect(c) { const b = this.rx.shift(); if (b !== c) this.bad(`${b.toString(16)} instead of ${c.toString(16)}`); return b === c; }

    step() {                                // true = something was used up, look at the rest
      const name = Array.from(this.f.chip ?? '4C01R5F61658R', c => c.charCodeAt(0)), unit = this.f.unit ?? 128;
      const again = (r, f) => { if (r === undefined) return false; if (r) f(r); return true; };
      switch (this.state) {
        case 'sync': {
          const b = this.rx.shift();
          if (this.f.mute || this.baud !== (this.f.start ?? 19200)) return true;
          if (b === 0) { if (!this.synced) { this.synced = true; if (this.once('noise')) { const c = this.out; this.stream(); c.error(new Error('Framing error')); } this.tx([0]); } return true; }
          if (b !== 0x55) { this.bad('no greeting'); return false; }
          this.tx([0xe6]); this.state = 'chip'; return true;
        }
        case 'chip': if (this.expect(0x20)) { this.log.push('id'); this.frame(0x30, [1, name.length, ...name]); this.state = 'select'; } return true;
        case 'select': return again(this.cmd(0x10, name.length, 0x90), r => { if (String(r) !== String(name)) return this.bad('chip'); this.tx([6]); this.state = 'clocks'; });
        case 'clocks': if (this.expect(0x21)) { this.frame(0x31, [0, 1]); this.state = 'clock'; } return true;
        case 'clock': return again(this.cmd(0x11, 1, 0x91), r => { if (r[0] !== 1) return this.bad('mode'); this.tx([6]); this.state = 'ready'; });
        case 'ready':
          if (this.rx[0] === 0x25) { this.rx.shift(); this.frame(0x35, this.f.areas ?? [1, 0, 0, 0, 0, 0, 0x0f, 0xff, 0xff]); return true; }
          if (this.rx[0] === 0x27) { this.rx.shift(); this.frame(0x37, [unit >> 8, unit & 255]); return true; }
          return again(this.cmd(0x3f, 7, 0xbf), r => {
            if (String(r.slice(2)) !== '6,64,2,1,1') return this.bad('clock data');
            if (this.once('baud')) return this.tx([0xbf, 0x24]);
            this.want = (r[0] << 8 | r[1]) * 100; this.tx([6]); this.state = 'speed';
          });
        case 'speed': if (this.baud !== this.want) this.bad('speed ' + this.baud); else if (this.expect(6)) { this.log.push(this.baud); this.tx([6]); this.state = 'erase'; } return true;
        case 'erase':
          if (!this.expect(0x40)) return true;
          this.log.push('erase');
          if (this.f.erase) { this.tx([0xc0, 0x51]); this.state = 'dead'; return true; }
          this.flash.fill(0xff); this.tx([6]); this.state = 'mode'; return true;
        case 'mode': if (this.expect(0x43)) { this.tx([6]); this.state = 'write'; } return true;
        case 'write': {
          if (this.rx.length < 5) return false;
          if (this.rx[0] !== 0x50) { this.bad('not a block'); return false; }
          const a = this.rx.slice(1, 5).reduce((v, x) => v * 256 + x, 0);
          if (a === 0xffffffff) { if (this.rx.length < 6) return false; const m = this.rx.splice(0, 6); if (total(m) & 255) this.bad('checksum'); this.tx([6]); this.state = 'sum'; return true; }
          if (this.rx.length < unit + 6) return false;
          const m = this.rx.splice(0, unit + 6); this.blocks++;
          if (total(m) & 255 || a % unit || a + unit > SIZE) this.bad('block');
          if (this.blocks === this.f.die) { this.state = 'dead'; return false; }
          if (this.blocks === this.f.unplug) { this.state = 'dead'; this.unplug(); return false; }
          if (this.blocks === this.f.fail) { this.tx([0xd0, 0x53]); this.state = 'dead'; return false; }
          if (this.blocks % 500 === 0 && this.once('sum50')) { this.tx([0xd0, 0x11]); return true; }
          if (this.flash.subarray(a, a + unit).some(x => x !== 0xff)) this.bad('write to a non-blank area');
          this.flash.set(m.slice(5, -1), a); this.tx([6]); return true;
        }
        case 'sum': if (this.expect(0x4b)) { if (this.f.flip) this.flash[0x1234] ^= 1; const s = total(this.flash); this.frame(0x5b, [s >>> 24, s >>> 16 & 255, s >>> 8 & 255, s & 255]); this.log.push('sum'); this.state = 'done'; } return true;
        default: return false;
      }
    }
  }
  root.Radio = Radio;
})(globalThis);
