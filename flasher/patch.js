// Applies a patch file (format ft1d-patch-1, made by patch/builder/patchfile.py of the firmware project) to the original image.
// The result is given out only when its SHA-256 is the one in the patch file.
(function (root) {
  'use strict';
  const FORMAT = 'ft1d-patch-1', HASH = /^[0-9a-f]{64}$/;
  const sha = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2, '0')).join('');
  class PatchError extends Error { constructor(kind) { super(kind); this.kind = kind; } }    // kind: badPatch, otherBase, wrongResult

  function parsePatch(text) {
    let p; try { p = JSON.parse(text); } catch { throw new PatchError('badPatch'); }
    const ok = p?.format === FORMAT && [p.name, p.version].every(x => typeof x === 'string' && x && x.length <= 40) && HASH.test(p.base?.sha256) && HASH.test(p.result?.sha256)
      && Array.isArray(p.changes) && p.changes.every(c => Array.isArray(c) && /^[0-9a-f]{6}$/.test(c[0]) && typeof c[1] === 'string');
    if (!ok) throw new PatchError('badPatch');
    return p;
  }

  async function applyPatch(original, p) {
    if (await sha(original) !== p.base.sha256) throw new PatchError('otherBase');
    const out = original.slice(); let end = 0;
    for (const [address, data] of p.changes) {
      const at = parseInt(address, 16); let bytes;
      try { bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0)); } catch { throw new PatchError('badPatch'); }
      if (at < end || at + bytes.length > out.length) throw new PatchError('badPatch');
      out.set(bytes, at); end = at + bytes.length;
    }
    if (await sha(out) !== p.result.sha256) throw new PatchError('wrongResult');
    return out;
  }

  root.FT1D = Object.assign(root.FT1D || {}, { parsePatch, applyPatch });
})(globalThis);
