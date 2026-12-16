/* Kitobkhona — Minimal Local ISO/IEC 18004 QR Code Generator (Byte mode, EC Level L, Versions 1–6).
 * 100% offline, zero external CDN dependencies. Renders to HTML5 Canvas or SVG/matrix.
 */
(function (root) {
  'use strict';

  // Version capacities for EC level L, Byte mode: [size, dataCodewords, ecCodewordsPerBlock, alignmentCenters]
  var VERSIONS = {
    1: { size: 21, data: 19, ec: 7, align: [] },
    2: { size: 25, data: 34, ec: 10, align: [6, 18] },
    3: { size: 29, data: 55, ec: 15, align: [6, 22] },
    4: { size: 33, data: 80, ec: 20, align: [6, 26] },
    5: { size: 37, data: 108, ec: 26, align: [6, 30] },
    6: { size: 41, data: 136, ec: 18, blocks: 2, align: [6, 34] }
  };

  // GF(256) log/exp tables with primitive polynomial 0x11D
  var EXP = new Array(512);
  var LOG = new Array(256);
  (function initGF() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1).fill(0);
      var factor = EXP[i];
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    var gen = rsGenerator(ecCount);
    var res = data.slice();
    for (var k = 0; k < ecCount; k++) res.push(0);
    for (var i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 1; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (var v = 1; v <= 6; v++) {
      if (byteLen + 2 <= VERSIONS[v].data) return v;
    }
    return 6;
  }

  function buildCodewords(bytes, ver) {
    var spec = VERSIONS[ver];
    var maxBytes = spec.data - 2;
    var clipped = bytes.slice(0, maxBytes);
    var bits = [];
    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    }
    pushBits(4, 4); // Byte mode indicator
    pushBits(clipped.length, 8);
    for (var i = 0; i < clipped.length; i++) pushBits(clipped[i], 8);
    var totalBits = spec.data * 8;
    for (var t = 0; t < 4 && bits.length < totalBits; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    var data = [];
    for (var b = 0; b < bits.length; b += 8) {
      var val = 0;
      for (var k = 0; k < 8; k++) val = (val << 1) | bits[b + k];
      data.push(val);
    }
    var pads = [0xec, 0x11];
    var pi = 0;
    while (data.length < spec.data) {
      data.push(pads[pi % 2]);
      pi++;
    }

    if (!spec.blocks || spec.blocks === 1) {
      return data.concat(rsEncode(data, spec.ec));
    }
    // Two equal blocks (version 6-L: 2 blocks of 68 data + 18 ec)
    var half = data.length / 2;
    var b1 = data.slice(0, half);
    var b2 = data.slice(half);
    var ec1 = rsEncode(b1, spec.ec);
    var ec2 = rsEncode(b2, spec.ec);
    var out = [];
    for (var i1 = 0; i1 < half; i1++) { out.push(b1[i1], b2[i1]); }
    for (var i2 = 0; i2 < spec.ec; i2++) { out.push(ec1[i2], ec2[i2]); }
    return out;
  }

  function formatInfoBits(mask) {
    // EC level L = 01
    var data = (1 << 3) | mask;
    var rem = data << 10;
    var poly = 0x537;
    for (var i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= poly << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function encodeMatrix(text) {
    var bytes = utf8Bytes(String(text || ''));
    var ver = pickVersion(bytes.length);
    var spec = VERSIONS[ver];
    var size = spec.size;
    var mat = Array.from({ length: size }, function () { return new Array(size).fill(null); });
    var reserved = Array.from({ length: size }, function () { return new Array(size).fill(false); });

    function setMod(r, c, dark, isRes) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = dark ? 1 : 0;
      if (isRes) reserved[r][c] = true;
    }

    function drawFinder(top, left) {
      for (var r = -1; r <= 7; r++) {
        for (var c = -1; c <= 7; c++) {
          var inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          var dark = inBox && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          setMod(top + r, left + c, dark, true);
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    var centers = spec.align;
    for (var ai = 0; ai < centers.length; ai++) {
      for (var aj = 0; aj < centers.length; aj++) {
        var cr = centers[ai], cc = centers[aj];
        if ((cr === 6 && cc === 6) || (cr === 6 && cc === size - 7) || (cr === size - 7 && cc === 6)) continue;
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var d = Math.max(Math.abs(dr), Math.abs(dc));
            setMod(cr + dr, cc + dc, d === 0 || d === 2, true);
          }
        }
      }
    }

    // Timing patterns
    for (var i = 8; i < size - 8; i++) {
      setMod(6, i, i % 2 === 0, true);
      setMod(i, 6, i % 2 === 0, true);
    }

    // Dark module + reserve format info
    setMod(size - 8, 8, true, true);
    for (var f = 0; f < 9; f++) {
      if (!reserved[8][f]) setMod(8, f, false, true);
      if (!reserved[f][8]) setMod(f, 8, false, true);
    }
    for (var f2 = 0; f2 < 8; f2++) {
      setMod(8, size - 1 - f2, false, true);
      if (f2 < 7) setMod(size - 1 - f2, 8, false, true);
    }

    // Place data bits (zigzag)
    var codewords = buildCodewords(bytes, ver);
    var bitIdx = 0;
    var totalBits = codewords.length * 8;
    var upward = true;
    for (var col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (var step = 0; step < size; step++) {
        var row = upward ? (size - 1 - step) : step;
        for (var dx = 0; dx < 2; dx++) {
          var cc2 = col - dx;
          if (!reserved[row][cc2]) {
            var bit = 0;
            if (bitIdx < totalBits) {
              bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            mat[row][cc2] = bit;
          }
        }
      }
      upward = !upward;
    }

    // Apply mask pattern 0 ((r + c) % 2 === 0) — simple and deterministic
    var maskId = 0;
    for (var r = 0; r < size; r++) {
      for (var c = 0; c < size; c++) {
        if (!reserved[r][c] && ((r + c) % 2 === 0)) mat[r][c] ^= 1;
      }
    }

    // Write format info
    var fbits = formatInfoBits(maskId);
    for (var k = 0; k < 15; k++) {
      var fb = (fbits >> k) & 1;
      if (k < 6) mat[k][8] = fb;
      else if (k < 8) mat[k + 1][8] = fb;
      else mat[size - 15 + k][8] = fb;

      if (k < 8) mat[8][size - k - 1] = fb;
      else if (k < 9) mat[8][15 - k] = fb;
      else mat[8][15 - k - 1] = fb;
    }

    return { version: ver, size: size, modules: mat };
  }

  function renderToCanvas(canvas, text, opts) {
    var o = opts || {};
    var qr = encodeMatrix(text);
    var scale = o.scale || 6;
    var margin = o.margin == null ? 4 : o.margin;
    var px = (qr.size + margin * 2) * scale;
    canvas.width = px;
    canvas.height = px;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = o.bg || '#FFFFFF';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = o.fg || '#0D1B2A';
    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
        }
      }
    }
    return qr;
  }

  var api = { encodeMatrix: encodeMatrix, renderToCanvas: renderToCanvas };
  root.KKQR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
