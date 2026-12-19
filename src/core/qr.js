'use strict';
// V1.3.6: small QR code encoder (byte mode, error correction M, versions 1 to 15), plain JS, no dependency.
// encode(text) -> { size, rows } where rows[y][x] is '1' (dark) or '0', or null when the text is too long.
// Follows the QR Code Model 2 standard (ISO/IEC 18004): Reed-Solomon over GF(256) with polynomial 0x11D,
// BCH format bits (0x537, mask 0x5412) and version bits (0x1F25), the 8 data masks with the usual penalty rules.

const MAX_VER = 15;
// Error correction M, index = version (0 unused).
const ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const NUM_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const ECL_BITS = 0;   // M

function rawModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function rsDivisor(degree) {
  const r = new Array(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) {
    const factor = b ^ r.shift();
    r.push(0);
    div.forEach((c, i) => { r[i] ^= gfMul(c, factor); });
  }
  return r;
}

function alignPositions(ver) {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2, size = ver * 4 + 17;
  const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let pos = size - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

function interleave(ver, data) {
  const nb = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver], raw = Math.floor(rawModules(ver) / 8);
  const numShort = nb - (raw % nb), shortLen = Math.floor(raw / nb), div = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= numShort) out.push(b[i]); });
  return out;
}

function formatBits(mask) {
  const data = (ECL_BITS << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

function penalty(m, size) {
  let p = 0;
  const line = (get) => {
    for (let a = 0; a < size; a++) {
      let run = 1;
      for (let b = 1; b <= size; b++) {
        if (b < size && get(a, b) === get(a, b - 1)) run++;
        else { if (run >= 5) p += run - 2; run = 1; }
      }
      for (let b = 0; b + 10 < size; b++) {
        const s = Array.from({ length: 11 }, (_, i) => (get(a, b + i) ? 1 : 0)).join('');
        if (s === '10111010000' || s === '00001011101') p += 40;
      }
    }
  };
  line((a, b) => m[a][b]);
  line((a, b) => m[b][a]);
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (m[y][x]) dark++;
    if (x + 1 < size && y + 1 < size) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
  }
  const total = size * size;
  p += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return p;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function encode(text) {
  const bytes = Array.from(typeof Buffer !== 'undefined' ? Buffer.from(String(text), 'utf8') : new TextEncoder().encode(String(text)));
  let ver = 1;
  const bitsNeeded = (v) => 4 + (v <= 9 ? 8 : 16) + bytes.length * 8;
  while (ver <= MAX_VER && bitsNeeded(ver) > dataCodewords(ver) * 8) ver++;
  if (ver > MAX_VER) return null;
  // Data bits: mode 0100, count, bytes, terminator, pad to a byte, pad bytes 0xEC 0x11.
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, ver <= 9 ? 8 : 16); for (const b of bytes) put(b, 8);
  const cap = dataCodewords(ver) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  const words = interleave(ver, data);

  const size = ver * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = alignPositions(ver), n = al.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = (mask) => {
    const b = formatBits(mask), bit = (i) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);   // reserve the format areas before placing data
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const vb = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) { const d = ((vb >>> i) & 1) === 1, a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, d); set(c, a, d); }
  }
  // Data in the zigzag order, two columns at a time from the right, skipping the vertical timing column.
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
      if (!fn[y][x] && k < words.length * 8) { m[y][x] = ((words[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k++; }
    }
  }
  const applyMask = (mk) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[mk](x, y)) m[y][x] = !m[y][x]; };
  let best = 0, bestP = Infinity;
  for (let mk = 0; mk < 8; mk++) {
    applyMask(mk); drawFormat(mk);
    const p = penalty(m, size);
    if (p < bestP) { bestP = p; best = mk; }
    applyMask(mk);
  }
  applyMask(best); drawFormat(best);
  return { size, version: ver, mask: best, rows: m.map((r) => r.map((d) => (d ? '1' : '0')).join('')) };
}

function selfTest() {
  const f = [];
  // Known format strings (ISO 18004 table): level M mask 0 = 101010000010010, mask 5 = 100000011001110.
  if (formatBits(0) !== 0b101010000010010 || formatBits(5) !== 0b100000011001110) f.push('format bits wrong');
  // Known version 7 information word: 000111110010010100.
  let rem = 7; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  if (((7 << 12) | rem) !== 0b000111110010010100) f.push('version bits wrong');
  if (rawModules(1) !== 208 || rawModules(7) !== 1568 || dataCodewords(1) !== 16 || dataCodewords(5) !== 86 || dataCodewords(7) !== 124) f.push('capacity table wrong');
  if (alignPositions(7).join() !== '6,22,38' || alignPositions(14).join() !== '6,26,46,66') f.push('alignment positions wrong');
  // A codeword with its own Reed-Solomon remainder appended divides evenly.
  const div = rsDivisor(10), msg = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  if (rsRemainder(msg.concat(rsRemainder(msg, div)), div).some((x) => x !== 0)) f.push('Reed-Solomon remainder wrong');
  // Known Reed-Solomon result ("HELLO WORLD" in version 1-M, the usual worked example): its 10 EC codewords.
  if (rsRemainder(msg, div).join() !== '196,35,39,119,235,215,231,226,93,23') f.push('Reed-Solomon known answer wrong');
  const q = encode('https://example-pc.tail1234.ts.net/#token=' + 'A'.repeat(43));
  if (!q || q.size !== q.version * 4 + 17 || q.rows.length !== q.size || q.rows.some((r) => r.length !== q.size)) f.push('encode size wrong');
  else {
    const finderOk = (x0, y0) => [0, 1, 2, 3, 4, 5, 6].every((i) => q.rows[y0][x0 + i] === '1' && q.rows[y0 + 6][x0 + i] === '1' && q.rows[y0 + i][x0] === '1');
    if (!finderOk(0, 0) || !finderOk(q.size - 7, 0) || !finderOk(0, q.size - 7)) f.push('finder patterns missing');
    if (q.rows[q.size - 8][8] !== '1') f.push('dark module missing');
  }
  if (encode('x'.repeat(500)) !== null) f.push('too-long text must give null');
  if (encode('HELLO').size !== 21) f.push('short text must be version 1');
  return f;
}

module.exports = { encode, selfTest };
