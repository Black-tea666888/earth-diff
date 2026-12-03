// Minimal GIF89a encoder for the time-lapse export. No dependencies.
// Colours are reduced to a 256-entry palette chosen from the most common
// colours across all frames, so the same palette is shared by every frame.

const BIN_SHIFT = 3; // 5 bits per channel for the colour histogram

// Build a shared palette from RGBA frames. Pixels with alpha < 128 are
// painted with `bg` first so they do not pollute the palette.
export function buildPalette(frames, bg = [24, 40, 44], size = 256) {
  const hist = new Map();
  const add = (key) => hist.set(key, (hist.get(key) || 0) + 1);
  for (const rgba of frames) {
    for (let i = 0; i < rgba.length; i += 4) {
      const ok = rgba[i + 3] >= 128;
      const r = ok ? rgba[i] : bg[0], g = ok ? rgba[i + 1] : bg[1], b = ok ? rgba[i + 2] : bg[2];
      add((r >> BIN_SHIFT) << 10 | (g >> BIN_SHIFT) << 5 | (b >> BIN_SHIFT));
    }
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, size);
  const pal = new Uint8Array(size * 3);
  top.forEach(([key], i) => {
    pal[i * 3] = ((key >> 10) & 31) * 8 + 4;
    pal[i * 3 + 1] = ((key >> 5) & 31) * 8 + 4;
    pal[i * 3 + 2] = (key & 31) * 8 + 4;
  });
  return pal;
}

// Map RGBA pixels to palette indices (nearest colour, cached per 5-bit bin).
export function indexFrame(rgba, pal, bg = [24, 40, 44]) {
  const n = rgba.length / 4, out = new Uint8Array(n);
  const cache = new Int16Array(32768).fill(-1);
  const colors = pal.length / 3;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const ok = rgba[i + 3] >= 128;
    const r = ok ? rgba[i] : bg[0], g = ok ? rgba[i + 1] : bg[1], b = ok ? rgba[i + 2] : bg[2];
    const key = (r >> BIN_SHIFT) << 10 | (g >> BIN_SHIFT) << 5 | (b >> BIN_SHIFT);
    let idx = cache[key];
    if (idx < 0) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < colors; c++) {
        const dr = pal[c * 3] - r, dg = pal[c * 3 + 1] - g, db = pal[c * 3 + 2] - b;
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; best = c; }
      }
      idx = cache[key] = best;
    }
    out[p] = idx;
  }
  return out;
}

// GIF LZW compression of palette indices (8-bit minimum code size).
function lzw(indices) {
  const minCode = 8, clear = 1 << minCode, eoi = clear + 1;
  let codeSize = minCode + 1, next = eoi + 1;
  const out = [];
  let buf = 0, bits = 0;
  const emit = (code) => {
    buf |= code << bits; bits += codeSize;
    while (bits >= 8) { out.push(buf & 255); buf >>>= 8; bits -= 8; }
  };
  let dict = new Map();
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    // Keep every code within 9 bits (max 510), so the width never has to
    // grow mid-stream. Reset with a clear code when the table is full.
    if (next < 511) {
      dict.set(key, next++);
    } else {
      emit(clear);
      dict = new Map(); next = eoi + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(buf & 255);
  return out;
}

// Split LZW bytes into GIF sub-blocks of at most 255 bytes.
function subBlocks(bytes, out) {
  for (let i = 0; i < bytes.length; i += 255) {
    const chunk = bytes.subarray ? bytes.subarray(i, i + 255) : bytes.slice(i, i + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0);
}

// frames: array of Uint8Array palette indices (w*h each). Returns a Blob.
export function encodeGif(frames, w, h, pal, delayMs = 700) {
  const out = [];
  const u16 = (v) => out.push(v & 255, (v >> 8) & 255);
  for (const ch of 'GIF89a') out.push(ch.charCodeAt(0));
  u16(w); u16(h);
  out.push(0xf7, 0, 0);                 // global table, 256 entries, bg 0
  for (let i = 0; i < 256 * 3; i++) out.push(pal[i] ?? 0);
  // NETSCAPE2.0 loop forever
  out.push(0x21, 0xff, 0x0b, ...'NETSCAPE2.0'.split('').map((c) => c.charCodeAt(0)), 0x03, 0x01, 0x00, 0x00, 0x00);
  const cs = Math.max(2, Math.round(delayMs / 10));
  for (const idx of frames) {
    out.push(0x21, 0xf9, 0x04, 0x00);   // graphic control: no disposal
    u16(cs); out.push(0, 0);
    out.push(0x2c); u16(0); u16(0); u16(w); u16(h); out.push(0); // image descriptor
    out.push(8);                        // LZW min code size
    subBlocks(lzw(idx), out);
  }
  out.push(0x3b);
  return new Blob([new Uint8Array(out)], { type: 'image/gif' });
}
