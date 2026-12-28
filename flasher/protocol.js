// Boot mode protocol of the Renesas H8SX/1668R over Web Serial.
// A port of tools/ft1d_flash.py from the firmware project; the order of the steps is the same as in the Yaesu program.
// No user interface and no texts here: errors carry a code, i18n.js turns it into a sentence.
(function (root) {
  'use strict';

  const START_BAUDS = [19200, 9600, 4800, 2400];
  const FAST_BAUDS = [38400, 19200, 9600, 4800, 2400];
  const CLOCK = 1600;                       // 16.00 MHz, multipliers 1 and 1, as in the Yaesu program
  const ACK = 0x06;
  const SIZE = 0x100000;

  // What the boot program of a real FT1DE (EXP) reported. The Yaesu program accepts any answer.
  const EXPECTED = { chip: '4C01R5F61658R', areas: [[0, SIZE - 1]], unit: 128 };

  class FlashError extends Error {
    constructor(code, params = {}) { super(code + ' ' + JSON.stringify(params)); this.code = code; this.params = params; }
  }

  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join(' ');
  const total = b => b.reduce((s, x) => s + x, 0);
  const withSum = b => Uint8Array.from([...b, -total(b) & 255]);
  const be = (b, i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[i + k]; return v; };
  const join = (a, b) => { const r = new Uint8Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };

  // Bytes in and out of a Web Serial port, with time limits.
  class Link {
    constructor(port) { this.port = port; this.buf = new Uint8Array(0); this.baud = 0; this.lost = this.ended = false; this.onlost = null; }

    async open(baud) {
      if (this.ended) throw new FlashError('lost');
      try { await this.port.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none', bufferSize: 4096 }); }
      catch (e) { throw new FlashError('openFailed', { detail: e.message }); }
      this.baud = baud; this.closing = false; this.buf = new Uint8Array(0);
      this.pumping = this.pump();
    }

    async pump() {
      // A framing or parity error ends the stream but not the port: take a new reader and go on.
      while (this.port.readable && !this.closing) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await this.reader.read();
            if (done) break;
            this.buf = join(this.buf, value); this.wake?.();
          }
        } catch { /* the loop condition decides */ } finally { this.reader.releaseLock(); }
      }
      if (!this.closing) { this.lost = true; this.wake?.(); this.onlost?.(); }
    }

    clear() { this.buf = new Uint8Array(0); }

    async read(n, ms) {                     // up to n bytes; fewer when the time runs out
      const end = performance.now() + ms;
      while (this.buf.length < n) {
        if (this.lost || this.ended) throw new FlashError('lost');
        const left = end - performance.now();
        if (left <= 0) break;
        await new Promise(ok => { const t = setTimeout(ok, left); this.wake = () => { clearTimeout(t); ok(); }; });
        this.wake = null;
      }
      const out = this.buf.slice(0, n); this.buf = this.buf.slice(n); return out;
    }

    async write(bytes, ms = 20000) {
      if (this.lost || !this.port.writable) throw new FlashError('lost');
      const w = this.port.writable.getWriter(); let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new FlashError('portStuck')), ms); });
      const sent = w.write(Uint8Array.from(bytes));
      sent.catch(() => {});
      try { await Promise.race([sent, late]); }
      catch (e) { throw e instanceof FlashError ? e : new FlashError('lost'); }
      finally { clearTimeout(timer); w.releaseLock(); }
    }

    close() { return this.baud ? this.shut = this.closeNow() : this.shut; }

    async closeNow() {
      this.closing = true; this.baud = 0;
      try { await this.reader?.cancel(); } catch { /* already gone */ }
      await this.pumping;
      try { await this.port.close(); } catch { /* already gone */ }
    }

    // Web Serial cannot change the speed of an open port, so it has to be closed and opened again.
    async setBaud(baud) { if (this.baud === baud) return; await this.close(); await this.open(baud); }
  }

  class Boot {
    constructor(port, log = () => {}) { this.link = new Link(port); this.log = log; this.erasing = false; }

    async reply(step, ok, ms, frame) {      // null = the radio reported a checksum error, worth repeating
      const first = await this.link.read(1, ms);
      if (!first.length) throw new FlashError('noReply', { step });
      if (first[0] === ok) {
        if (!frame) return first;
        const size = await this.link.read(1, 2000);
        const body = size.length ? await this.link.read(size[0] + 1, 5000) : size;
        const r = Uint8Array.from([...first, ...size, ...body]);
        if (!size.length || body.length !== size[0] + 1) throw new FlashError('shortReply', { step, bytes: hex(r) });
        if (total(r) & 255) throw new FlashError('badSum', { step, bytes: hex(r) });
        return r;
      }
      const code = await this.link.read(1, 1000);
      if (first[0] & 0x80 && code[0] === 0x11) return null;
      throw new FlashError('radioError', { step, bytes: hex([...first, ...code]) });
    }

    async ask(step, msg, { ok = ACK, ms = 5000, frame = false, tries = 3 } = {}) {
      for (let i = 0; i < tries; i++) {
        this.link.clear(); await this.link.write(msg);
        const r = await this.reply(step, ok, ms, frame);
        if (r) return r;
      }
      throw new FlashError('rejected', { step, tries });
    }

    async connect() {
      for (const baud of START_BAUDS) {
        await this.link.setBaud(baud); this.link.clear();
        let heard = false;
        for (let i = 0; i < 30 && !heard; i++) {
          await this.link.write([0]);
          heard = (await this.link.read(1, 100))[0] === 0;
        }
        if (!heard) continue;
        while ((await this.link.read(64, 100)).length);
        await this.ask('greeting', [0x55], { ok: 0xe6 });
        this.log('connected', { baud });
        return;
      }
      throw new FlashError('silent');
    }

    // Everything the boot program tells about the processor. None of these commands erases or writes:
    // erasing starts only with command 40 (H8SX/1668R hardware manual, section 25.13).
    async identify() {
      await this.connect();
      const d = await this.ask('chip', [0x20], { ok: 0x30, frame: true });
      const n = d[3];
      if (n < 4 || 4 + n > d.length - 1) throw new FlashError('unknownChip', { bytes: hex(d) });
      let code = d.slice(4, 4 + Math.min(n, 16));
      if (code.includes(0)) code = code.slice(0, code.indexOf(0));
      const chip = String.fromCharCode(...code);
      this.log('chip', { chip });
      // The manual says 4 bytes here; the Yaesu program sends back the whole string and the radio accepts it.
      await this.ask('select', withSum([0x10, code.length, ...code]));
      await this.ask('clocks', [0x21], { ok: 0x31, frame: true });
      await this.ask('clock', withSum([0x11, 1, 1]));
      const a = await this.ask('memory', [0x25], { ok: 0x35, frame: true });
      const areas = [];
      for (let i = 3; i + 8 <= a.length - 1; i += 8) areas.push([be(a, i, 4), be(a, i + 4, 4)]);
      const u = await this.ask('unit', [0x27], { ok: 0x37, frame: true });
      this.info = { chip, areas, unit: be(u, 2, 2), baud: this.link.baud };
      return this.info;
    }

    async speedUp(slow) {                   // slow: keep the speed that already works, without reopening the port
      const bauds = slow ? [this.link.baud] : FAST_BAUDS;
      for (const baud of bauds) {
        const v = baud / 100;
        this.link.clear();
        await this.link.write(withSum([0x3f, 7, v >> 8, v & 255, CLOCK >> 8, CLOCK & 255, 2, 1, 1]));
        const b = await this.link.read(1, 5000);
        if (b[0] === ACK) {
          await this.link.setBaud(baud); await new Promise(ok => setTimeout(ok, 30));
          await this.ask('speed', [ACK]);
          this.log('speed', { baud, unit: this.info.unit });
          return;
        }
        const e = [...b, ...await this.link.read(1, 1000)];
        if (!e.length) throw new FlashError('noReply', { step: 'speed' });
        if (e[0] !== 0xbf || e[1] !== 0x24) throw new FlashError('radioError', { step: 'speed', bytes: hex(e) });
      }
      throw new FlashError('noSpeed');
    }

    async flash(img, { slow = false, onProgress = () => {} } = {}) {
      if (!this.info || !verdict(this.info).ok) throw new FlashError('notChecked');
      if (img.length !== SIZE) throw new FlashError('size');
      await this.speedUp(slow);
      this.erasing = true; this.log('erasing');
      await this.ask('erase', [0x40], { ms: 120000, tries: 1 });
      await this.ask('writeMode', [0x43], { ms: 30000, tries: 1 });
      const n = this.info.unit, todo = [];
      for (let a = 0; a < SIZE; a += n) if (img.subarray(a, a + n).some(x => x !== 0xff)) todo.push(a);
      this.log('writing', { blocks: todo.length });
      for (let i = 0; i < todo.length; i++) {
        const a = todo[i];
        await this.ask('write', withSum([0x50, a >>> 24, a >>> 16 & 255, a >>> 8 & 255, a & 255, ...img.subarray(a, a + n)]), { ms: 10000 });
        onProgress(i + 1, todo.length);
      }
      await this.ask('writeEnd', [0x50, 0xff, 0xff, 0xff, 0xff, 0xb4], { ms: 10000 });
      const r = await this.ask('sum', [0x4b], { ok: 0x5b, ms: 30000, frame: true });
      const got = be(r, 2, r.length - 3), want = total(img);
      if (got !== want) throw new FlashError('wrongSum', { got: sum32(got), want: sum32(want) });
      this.erasing = false; this.log('sumOk', { sum: sum32(got) });
    }

    // For good, also in the middle of a dialogue: whatever is waiting for the radio ends with the error 'lost'.
    async close() { this.link.ended = true; this.link.wake?.(); await this.link.close(); }
  }

  const sum32 = v => v.toString(16).toUpperCase().padStart(8, '0');

  function verdict(info) {
    const checks = {
      chip: info.chip === EXPECTED.chip,
      memory: JSON.stringify(info.areas) === JSON.stringify(EXPECTED.areas),
      unit: info.unit === EXPECTED.unit,
    };
    return { checks, ok: checks.chip && checks.memory && checks.unit };
  }

  root.FT1D = Object.assign(root.FT1D || {}, { Boot, FlashError, verdict, EXPECTED, SIZE, sum32, total });
})(globalThis);
