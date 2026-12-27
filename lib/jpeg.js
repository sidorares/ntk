// The JPEG decoder: baseline and progressive, in JS, to the pixels libjpeg
// makes of the same file, which are the ones browsers and Bun show.
//
// The reading of the file (the markers, the Huffman codes, the scans) is
// jpeg-js 0.4.4's, https://github.com/jpeg-js/jpeg-js, whose decoder is under
// the licence below. Changed from it: this is a module, takes no options,
// keeps no metadata, and what happens to the coefficients once they are read
// is written here after libjpeg. jpeg-js's inverse DCT rounds to a sixteenth
// at every step, which put pixels up to 3 levels off, and it repeats the
// samples of a chroma stored at half size, where libjpeg interpolates them:
// up to 28 levels off along the edges of a photograph's colours. It has no
// way in to change either.
/*
   Copyright 2011 notmasteryet

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/
/*
   Copyright (c) 2014, Eugene Ware
   All rights reserved.

   Redistribution and use in source and binary forms, with or without
   modification, are permitted provided that the following conditions are met:

   1. Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
   2. Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
   3. Neither the name of Eugene Ware nor the names of its contributors
      may be used to endorse or promote products derived from this software
      without specific prior written permission.

   THIS SOFTWARE IS PROVIDED BY EUGENE WARE ''AS IS'' AND ANY
   EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
   WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
   DISCLAIMED. IN NO EVENT SHALL EUGENE WARE BE LIABLE FOR ANY
   DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
   (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
   LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
   ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
   (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
   SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/

const MAX_PIXELS = 100e6;
const MAX_MEMORY = 512 * 1024 * 1024;

const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * A JPEG's stored pixels as straight RGBA, the way up they are stored.
 *
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, data: Buffer }}
 */
export function decodeJpeg(bytes) {
  const { width, height, components, adobe } = parse(bytes);
  const data = Buffer.alloc(width * height * 4, 255);
  if (components.length === 1) {
    for (let y = 0, o = 0; y < height; y++) {
      const grey = components[0](y);
      for (let x = 0; x < width; x++, o += 4) data[o] = data[o + 1] = data[o + 2] = grey[x];
    }
  } else if (components.length === 3) {
    // Adobe's transform 0 is stored as RGB
    const rgb = adobe !== null && adobe.transformCode === 0;
    for (let y = 0, o = 0; y < height; y++) {
      const a = components[0](y);
      const b = components[1](y);
      const c = components[2](y);
      if (rgb) {
        for (let x = 0; x < width; x++, o += 4) {
          data[o] = a[x];
          data[o + 1] = b[x];
          data[o + 2] = c[x];
        }
        continue;
      }
      // the JFIF matrix in 16.16 fixed point, a half added before the shift,
      // so each channel is rounded to the nearest
      for (let x = 0; x < width; x++, o += 4) {
        const luma = (a[x] << 16) + 32768;
        const cb = b[x] - 128;
        const cr = c[x] - 128;
        data[o] = byte((luma + 91881 * cr) >> 16);
        data[o + 1] = byte((luma - 22554 * cb - 46802 * cr) >> 16);
        data[o + 2] = byte((luma + 116130 * cb) >> 16);
      }
    }
  } else if (components.length === 4) {
    if (!adobe) throw new Error('Unsupported color mode (4 components)');
    cmyk(data, width, height, components, adobe.transformCode !== 0);
  } else {
    throw new Error('Unsupported color mode');
  }
  return { width, height, data };
}

/** Adobe's CMYK, or YCCK where it is `transformed`, as jpeg-js shows it. */
function cmyk(data, width, height, components, transformed) {
  for (let y = 0, o = 0; y < height; y++) {
    const [a, b, c, d] = components.map((row) => row(y));
    for (let x = 0; x < width; x++, o += 4) {
      let cyan = 255 - a[x];
      let magenta = 255 - b[x];
      let yellow = 255 - c[x];
      if (transformed) {
        const cb = b[x] - 128;
        const cr = c[x] - 128;
        cyan = byte(a[x] + 1.402 * cr) | 0;
        magenta = byte(a[x] - 0.3441363 * cb - 0.71413636 * cr) | 0;
        yellow = byte(a[x] + 1.772 * cb) | 0;
      }
      const key = 255 - d[x];
      const light = 1 - key / 255;
      data[o] = 255 - byte(cyan * light + key);
      data[o + 1] = 255 - byte(magenta * light + key);
      data[o + 2] = 255 - byte(yellow * light + key);
    }
  }
}

/**
 * A component's rows at the size of the image: a function of the row's number
 * that gives its samples, good until it is called again.
 *
 * One stored at half the width, the height or both is interpolated as libjpeg
 * does by default ("fancy upsampling"): a sample of the image is three parts
 * the stored one it is in and one part the next one over, on each axis, and
 * the last bit of the sum is rounded up and down by turns.
 */
function rowReader(frame, component, { data, stride }) {
  const { h, v } = component;
  const { maxH, maxV } = frame;
  const width = Math.ceil((frame.samplesPerLine * h) / maxH);
  const height = Math.ceil((frame.scanLines * v) / maxV);
  const wide = h * 2 === maxH && width > 2;
  const tall = v * 2 === maxV;
  if (h === maxH && v === maxV) return (y) => data.subarray(y * stride, y * stride + width);

  const out = new Uint8Array(Math.max(frame.samplesPerLine, width * 2));
  // the row a row of the image is in, and the nearer of the two beside it,
  // which at the top and the bottom is itself
  const near = (y) => (y >> 1) * stride;
  const next = (y) => Math.min(Math.max((y >> 1) + (y & 1 ? 1 : -1), 0), height - 1) * stride;
  if (wide && v === maxV) {
    return (y) => {
      const at = y * stride;
      const last = width - 1;
      out[0] = data[at];
      out[1] = (data[at] * 3 + data[at + 1] + 2) >> 2;
      for (let x = 1; x < last; x++) {
        const three = data[at + x] * 3;
        out[x * 2] = (three + data[at + x - 1] + 1) >> 2;
        out[x * 2 + 1] = (three + data[at + x + 1] + 2) >> 2;
      }
      out[last * 2] = (data[at + last] * 3 + data[at + last - 1] + 1) >> 2;
      out[last * 2 + 1] = data[at + last];
      return out;
    };
  }
  if (h === maxH && tall) {
    return (y) => {
      const a = near(y);
      const b = next(y);
      const half = y & 1 ? 2 : 1;
      for (let x = 0; x < width; x++) out[x] = (data[a + x] * 3 + data[b + x] + half) >> 2;
      return out;
    };
  }
  if (wide && tall) {
    return (y) => {
      const a = near(y);
      const b = next(y);
      let before = data[a] * 3 + data[b];
      let here = before;
      for (let x = 0; x < width; x++) {
        const after = x + 1 < width ? data[a + x + 1] * 3 + data[b + x + 1] : here;
        out[x * 2] = (here * 3 + before + 8) >> 4;
        out[x * 2 + 1] = (here * 3 + after + 7) >> 4;
        before = here;
        here = after;
      }
      return out;
    };
  }
  // any other ratio is repeated, there as here
  const scaleX = h / maxH;
  const scaleY = v / maxV;
  return (y) => {
    const at = ((y * scaleY) | 0) * stride;
    for (let x = 0; x < frame.samplesPerLine; x++) out[x] = data[at + ((x * scaleX) | 0)];
    return out;
  };
}

/** A component's blocks turned into samples, `stride` of them to a row. */
function samples({ blocks, blocksPerLine, blocksPerColumn, quantizationTable }) {
  if (!quantizationTable) throw new Error('a JPEG component names a quantization table the file does not have');
  const stride = blocksPerLine * 8;
  const data = new Uint8Array(stride * blocksPerColumn * 8);
  for (let row = 0; row < blocksPerColumn; row++) {
    for (let col = 0; col < blocksPerLine; col++) {
      inverseDct(blocks[row][col], quantizationTable, data, row * 8 * stride + col * 8, stride);
    }
  }
  return { data, stride };
}

const work = new Int32Array(64);

/**
 * libjpeg's accurate integer inverse DCT (jidctint.c), which is what it uses
 * unless asked for another: Loeffler, Ligtenberg and Moschytz's, in 13 bits
 * of fixed point, with 2 bits kept between the columns and the rows. The
 * multipliers are the cosines of its flow graph, times 8192.
 */
function inverseDct(coefficients, table, out, at, stride) {
  for (let i = 0; i < 8; i++) {
    const dc = Math.imul(coefficients[i], table[i]);
    let p1 = coefficients[i + 8];
    let p2 = coefficients[i + 16];
    let p3 = coefficients[i + 24];
    let p4 = coefficients[i + 32];
    let p5 = coefficients[i + 40];
    let p6 = coefficients[i + 48];
    let p7 = coefficients[i + 56];
    if ((p1 | p2 | p3 | p4 | p5 | p6 | p7) === 0) {
      const flat = dc << 2;
      for (let j = i; j < 64; j += 8) work[j] = flat;
      continue;
    }
    p1 = Math.imul(p1, table[i + 8]);
    p2 = Math.imul(p2, table[i + 16]);
    p3 = Math.imul(p3, table[i + 24]);
    p4 = Math.imul(p4, table[i + 32]);
    p5 = Math.imul(p5, table[i + 40]);
    p6 = Math.imul(p6, table[i + 48]);
    p7 = Math.imul(p7, table[i + 56]);

    const even = Math.imul(p2 + p6, 4433);
    const e2 = even - Math.imul(p6, 15137);
    const e3 = even + Math.imul(p2, 6270);
    const e0 = ((dc + p4) << 13) + 1024;
    const e1 = ((dc - p4) << 13) + 1024;
    const z5 = Math.imul(p7 + p3 + p5 + p1, 9633);
    const z1 = Math.imul(p7 + p1, -7373);
    const z2 = Math.imul(p5 + p3, -20995);
    const z3 = Math.imul(p7 + p3, -16069) + z5;
    const z4 = Math.imul(p5 + p1, -3196) + z5;
    const o0 = Math.imul(p7, 2446) + z1 + z3;
    const o1 = Math.imul(p5, 16819) + z2 + z4;
    const o2 = Math.imul(p3, 25172) + z2 + z3;
    const o3 = Math.imul(p1, 12299) + z1 + z4;
    work[i] = (e0 + e3 + o3) >> 11;
    work[i + 56] = (e0 + e3 - o3) >> 11;
    work[i + 8] = (e1 + e2 + o2) >> 11;
    work[i + 48] = (e1 + e2 - o2) >> 11;
    work[i + 16] = (e1 - e2 + o1) >> 11;
    work[i + 40] = (e1 - e2 - o1) >> 11;
    work[i + 24] = (e0 - e3 + o0) >> 11;
    work[i + 32] = (e0 - e3 - o0) >> 11;
  }
  for (let i = 0; i < 64; i += 8, at += stride) {
    const p1 = work[i + 1];
    const p2 = work[i + 2];
    const p3 = work[i + 3];
    const p4 = work[i + 4];
    const p5 = work[i + 5];
    const p6 = work[i + 6];
    const p7 = work[i + 7];
    if ((p1 | p2 | p3 | p4 | p5 | p6 | p7) === 0) {
      out.fill(byte(((work[i] + 16) >> 5) + 128), at, at + 8);
      continue;
    }
    const even = Math.imul(p2 + p6, 4433);
    const e2 = even - Math.imul(p6, 15137);
    const e3 = even + Math.imul(p2, 6270);
    // half of what is shifted out, and the 128 a sample is stored less
    const e0 = ((work[i] + p4) << 13) + 131072 + (128 << 18);
    const e1 = ((work[i] - p4) << 13) + 131072 + (128 << 18);
    const z5 = Math.imul(p7 + p3 + p5 + p1, 9633);
    const z1 = Math.imul(p7 + p1, -7373);
    const z2 = Math.imul(p5 + p3, -20995);
    const z3 = Math.imul(p7 + p3, -16069) + z5;
    const z4 = Math.imul(p5 + p1, -3196) + z5;
    const o0 = Math.imul(p7, 2446) + z1 + z3;
    const o1 = Math.imul(p5, 16819) + z2 + z4;
    const o2 = Math.imul(p3, 25172) + z2 + z3;
    const o3 = Math.imul(p1, 12299) + z1 + z4;
    out[at] = byte((e0 + e3 + o3) >> 18);
    out[at + 7] = byte((e0 + e3 - o3) >> 18);
    out[at + 1] = byte((e1 + e2 + o2) >> 18);
    out[at + 6] = byte((e1 + e2 - o2) >> 18);
    out[at + 2] = byte((e1 - e2 + o1) >> 18);
    out[at + 5] = byte((e1 - e2 - o1) >> 18);
    out[at + 3] = byte((e0 - e3 + o0) >> 18);
    out[at + 4] = byte((e0 - e3 - o0) >> 18);
  }
}

// From here on, jpeg-js.

const dctZigZag = new Int32Array([
   0,
   1,  8,
  16,  9,  2,
   3, 10, 17, 24,
  32, 25, 18, 11, 4,
   5, 12, 19, 26, 33, 40,
  48, 41, 34, 27, 20, 13,  6,
   7, 14, 21, 28, 35, 42, 49, 56,
  57, 50, 43, 36, 29, 22, 15,
  23, 30, 37, 44, 51, 58,
  59, 52, 45, 38, 31,
  39, 46, 53, 60,
  61, 54, 47,
  55, 62,
  63
]);
function buildHuffmanTable(codeLengths, values) {
  var k = 0, code = [], i, j, length = 16;
  while (length > 0 && !codeLengths[length - 1])
    length--;
  code.push({children: [], index: 0});
  var p = code[0], q;
  for (i = 0; i < length; i++) {
    for (j = 0; j < codeLengths[i]; j++) {
      p = code.pop();
      p.children[p.index] = values[k];
      while (p.index > 0) {
        if (code.length === 0)
          throw new Error('Could not recreate Huffman Table');
        p = code.pop();
      }
      p.index++;
      code.push(p);
      while (code.length <= i) {
        code.push(q = {children: [], index: 0});
        p.children[p.index] = q.children;
        p = q;
      }
      k++;
    }
    if (i + 1 < length) {
      // p here points to last code
      code.push(q = {children: [], index: 0});
      p.children[p.index] = q.children;
      p = q;
    }
  }
  return code[0].children;
}

function decodeScan(data, offset,
                    frame, components, resetInterval,
                    spectralStart, spectralEnd,
                    successivePrev, successive) {
  var mcusPerLine = frame.mcusPerLine;
  var progressive = frame.progressive;

  var startOffset = offset, bitsData = 0, bitsCount = 0;
  function readBit() {
    if (bitsCount > 0) {
      bitsCount--;
      return (bitsData >> bitsCount) & 1;
    }
    bitsData = data[offset++];
    if (bitsData == 0xFF) {
      var nextByte = data[offset++];
      if (nextByte) {
        throw new Error("unexpected marker: " + ((bitsData << 8) | nextByte).toString(16));
      }
      // unstuff 0
    }
    bitsCount = 7;
    return bitsData >>> 7;
  }
  function decodeHuffman(tree) {
    var node = tree, bit;
    while ((bit = readBit()) !== null) {
      node = node[bit];
      if (typeof node === 'number')
        return node;
      if (typeof node !== 'object')
        throw new Error("invalid huffman sequence");
    }
    return null;
  }
  function receive(length) {
    var n = 0;
    while (length > 0) {
      var bit = readBit();
      if (bit === null) return;
      n = (n << 1) | bit;
      length--;
    }
    return n;
  }
  function receiveAndExtend(length) {
    var n = receive(length);
    if (n >= 1 << (length - 1))
      return n;
    return n + (-1 << length) + 1;
  }
  function decodeBaseline(component, zz) {
    var t = decodeHuffman(component.huffmanTableDC);
    var diff = t === 0 ? 0 : receiveAndExtend(t);
    zz[0]= (component.pred += diff);
    var k = 1;
    while (k < 64) {
      var rs = decodeHuffman(component.huffmanTableAC);
      var s = rs & 15, r = rs >> 4;
      if (s === 0) {
        if (r < 15)
          break;
        k += 16;
        continue;
      }
      k += r;
      var z = dctZigZag[k];
      zz[z] = receiveAndExtend(s);
      k++;
    }
  }
  function decodeDCFirst(component, zz) {
    var t = decodeHuffman(component.huffmanTableDC);
    var diff = t === 0 ? 0 : (receiveAndExtend(t) << successive);
    zz[0] = (component.pred += diff);
  }
  function decodeDCSuccessive(component, zz) {
    zz[0] |= readBit() << successive;
  }
  var eobrun = 0;
  function decodeACFirst(component, zz) {
    if (eobrun > 0) {
      eobrun--;
      return;
    }
    var k = spectralStart, e = spectralEnd;
    while (k <= e) {
      var rs = decodeHuffman(component.huffmanTableAC);
      var s = rs & 15, r = rs >> 4;
      if (s === 0) {
        if (r < 15) {
          eobrun = receive(r) + (1 << r) - 1;
          break;
        }
        k += 16;
        continue;
      }
      k += r;
      var z = dctZigZag[k];
      zz[z] = receiveAndExtend(s) * (1 << successive);
      k++;
    }
  }
  var successiveACState = 0, successiveACNextValue;
  function decodeACSuccessive(component, zz) {
    var k = spectralStart, e = spectralEnd, r = 0;
    while (k <= e) {
      var z = dctZigZag[k];
      var direction = zz[z] < 0 ? -1 : 1;
      switch (successiveACState) {
      case 0: // initial state
        var rs = decodeHuffman(component.huffmanTableAC);
        var s = rs & 15, r = rs >> 4;
        if (s === 0) {
          if (r < 15) {
            eobrun = receive(r) + (1 << r);
            successiveACState = 4;
          } else {
            r = 16;
            successiveACState = 1;
          }
        } else {
          if (s !== 1)
            throw new Error("invalid ACn encoding");
          successiveACNextValue = receiveAndExtend(s);
          successiveACState = r ? 2 : 3;
        }
        continue;
      case 1: // skipping r zero items
      case 2:
        if (zz[z])
          zz[z] += (readBit() << successive) * direction;
        else {
          r--;
          if (r === 0)
            successiveACState = successiveACState == 2 ? 3 : 0;
        }
        break;
      case 3: // set value for a zero item
        if (zz[z])
          zz[z] += (readBit() << successive) * direction;
        else {
          zz[z] = successiveACNextValue << successive;
          successiveACState = 0;
        }
        break;
      case 4: // eob
        if (zz[z])
          zz[z] += (readBit() << successive) * direction;
        break;
      }
      k++;
    }
    if (successiveACState === 4) {
      eobrun--;
      if (eobrun === 0)
        successiveACState = 0;
    }
  }
  function decodeMcu(component, decode, mcu, row, col) {
    var mcuRow = (mcu / mcusPerLine) | 0;
    var mcuCol = mcu % mcusPerLine;
    var blockRow = mcuRow * component.v + row;
    var blockCol = mcuCol * component.h + col;
    // a block past the frame is skipped, as jpeg-js does by default
    if (component.blocks[blockRow] === undefined)
      return;
    decode(component, component.blocks[blockRow][blockCol]);
  }
  function decodeBlock(component, decode, mcu) {
    var blockRow = (mcu / component.blocksPerLine) | 0;
    var blockCol = mcu % component.blocksPerLine;
    // a block past the frame is skipped, as jpeg-js does by default
    if (component.blocks[blockRow] === undefined)
      return;
    decode(component, component.blocks[blockRow][blockCol]);
  }

  var componentsLength = components.length;
  var component, i, j, k, n;
  var decodeFn;
  if (progressive) {
    if (spectralStart === 0)
      decodeFn = successivePrev === 0 ? decodeDCFirst : decodeDCSuccessive;
    else
      decodeFn = successivePrev === 0 ? decodeACFirst : decodeACSuccessive;
  } else {
    decodeFn = decodeBaseline;
  }

  var mcu = 0, marker;
  var mcuExpected;
  if (componentsLength == 1) {
    mcuExpected = components[0].blocksPerLine * components[0].blocksPerColumn;
  } else {
    mcuExpected = mcusPerLine * frame.mcusPerColumn;
  }
  if (!resetInterval) resetInterval = mcuExpected;

  var h, v;
  while (mcu < mcuExpected) {
    // reset interval stuff
    for (i = 0; i < componentsLength; i++)
      components[i].pred = 0;
    eobrun = 0;

    if (componentsLength == 1) {
      component = components[0];
      for (n = 0; n < resetInterval; n++) {
        decodeBlock(component, decodeFn, mcu);
        mcu++;
      }
    } else {
      for (n = 0; n < resetInterval; n++) {
        for (i = 0; i < componentsLength; i++) {
          component = components[i];
          h = component.h;
          v = component.v;
          for (j = 0; j < v; j++) {
            for (k = 0; k < h; k++) {
              decodeMcu(component, decodeFn, mcu, j, k);
            }
          }
        }
        mcu++;

        // If we've reached our expected MCU's, stop decoding
        if (mcu === mcuExpected) break;
      }
    }

    if (mcu === mcuExpected) {
      // Skip trailing bytes at the end of the scan - until we reach the next marker
      do {
        if (data[offset] === 0xFF) {
          if (data[offset + 1] !== 0x00) {
            break;
          }
        }
        offset += 1;
      } while (offset < data.length - 2);
    }

    // find marker
    bitsCount = 0;
    marker = (data[offset] << 8) | data[offset + 1];
    if (marker < 0xFF00) {
      throw new Error("marker was not found");
    }

    if (marker >= 0xFFD0 && marker <= 0xFFD7) { // RSTx
      offset += 2;
    }
    else
      break;
  }

  return offset - startOffset;
}
function parse(data) {
  let allocated = 0;
  // the memory a file may ask for is bounded: its header is not to be trusted
  function requestMemoryAllocation(bytes) {
    allocated += bytes;
    if (allocated > MAX_MEMORY) {
      const over = Math.ceil((allocated - MAX_MEMORY) / 1024 / 1024);
      throw new Error(`decodeImage: a JPEG of this size needs ${over}MB more than the ${MAX_MEMORY / 1024 / 1024}MB its decoding may take`);
    }
  }
  var offset = 0, length = data.length;
  function readUint16() {
    var value = (data[offset] << 8) | data[offset + 1];
    offset += 2;
    return value;
  }
  function readDataBlock() {
    var length = readUint16();
    var array = data.subarray(offset, offset + length - 2);
    offset += array.length;
    return array;
  }
  function prepareComponents(frame) {
    // According to the JPEG standard, the sampling factor must be between 1 and 4
    // See https://github.com/libjpeg-turbo/libjpeg-turbo/blob/9abeff46d87bd201a952e276f3e4339556a403a3/libjpeg.txt#L1138-L1146
    var maxH = 1, maxV = 1;
    var component, componentId;
    for (componentId in frame.components) {
      if (frame.components.hasOwnProperty(componentId)) {
        component = frame.components[componentId];
        if (maxH < component.h) maxH = component.h;
        if (maxV < component.v) maxV = component.v;
      }
    }
    var mcusPerLine = Math.ceil(frame.samplesPerLine / 8 / maxH);
    var mcusPerColumn = Math.ceil(frame.scanLines / 8 / maxV);
    for (componentId in frame.components) {
      if (frame.components.hasOwnProperty(componentId)) {
        component = frame.components[componentId];
        var blocksPerLine = Math.ceil(Math.ceil(frame.samplesPerLine / 8) * component.h / maxH);
        var blocksPerColumn = Math.ceil(Math.ceil(frame.scanLines  / 8) * component.v / maxV);
        var blocksPerLineForMcu = mcusPerLine * component.h;
        var blocksPerColumnForMcu = mcusPerColumn * component.v;
        var blocksToAllocate = blocksPerColumnForMcu * blocksPerLineForMcu;
        var blocks = [];

        // Each block is a Int32Array of length 64 (4 x 64 = 256 bytes)
        requestMemoryAllocation(blocksToAllocate * 256);

        for (var i = 0; i < blocksPerColumnForMcu; i++) {
          var row = [];
          for (var j = 0; j < blocksPerLineForMcu; j++)
            row.push(new Int32Array(64));
          blocks.push(row);
        }
        component.blocksPerLine = blocksPerLine;
        component.blocksPerColumn = blocksPerColumn;
        component.blocks = blocks;
      }
    }
    frame.maxH = maxH;
    frame.maxV = maxV;
    frame.mcusPerLine = mcusPerLine;
    frame.mcusPerColumn = mcusPerColumn;
  }
  var adobe = null;
  var frame, resetInterval;
  var quantizationTables = [], frames = [];
  var huffmanTablesAC = [], huffmanTablesDC = [];
  var fileMarker = readUint16();
  var malformedDataOffset = -1;
  if (fileMarker != 0xFFD8) { // SOI (Start of Image)
    throw new Error("SOI not found");
  }

  fileMarker = readUint16();
  while (fileMarker != 0xFFD9) { // EOI (End of image)
    var i, j, l;
    switch(fileMarker) {
      case 0xFF00: break;
      case 0xFFE0: // APP0 (Application Specific)
      case 0xFFE1: // APP1
      case 0xFFE2: // APP2
      case 0xFFE3: // APP3
      case 0xFFE4: // APP4
      case 0xFFE5: // APP5
      case 0xFFE6: // APP6
      case 0xFFE7: // APP7
      case 0xFFE8: // APP8
      case 0xFFE9: // APP9
      case 0xFFEA: // APP10
      case 0xFFEB: // APP11
      case 0xFFEC: // APP12
      case 0xFFED: // APP13
      case 0xFFEE: // APP14
      case 0xFFEF: // APP15
      case 0xFFFE: // COM (Comment)
        var appData = readDataBlock();

        if (fileMarker === 0xFFEE) {
          if (appData.length >= 12 && appData[0] === 0x41 && appData[1] === 0x64 && appData[2] === 0x6F &&
            appData[3] === 0x62 && appData[4] === 0x65) { // 'Adobe'
            adobe = { transformCode: appData[11] };
          }
        }
        break;

      case 0xFFDB: // DQT (Define Quantization Tables)
        var quantizationTablesLength = readUint16();
        var quantizationTablesEnd = quantizationTablesLength + offset - 2;
        while (offset < quantizationTablesEnd) {
          var quantizationTableSpec = data[offset++];
          requestMemoryAllocation(64 * 4);
          var tableData = new Int32Array(64);
          if ((quantizationTableSpec >> 4) === 0) { // 8 bit values
            for (j = 0; j < 64; j++) {
              var z = dctZigZag[j];
              tableData[z] = data[offset++];
            }
          } else if ((quantizationTableSpec >> 4) === 1) { //16 bit
            for (j = 0; j < 64; j++) {
              var z = dctZigZag[j];
              tableData[z] = readUint16();
            }
          } else
            throw new Error("DQT: invalid table spec");
          quantizationTables[quantizationTableSpec & 15] = tableData;
        }
        break;

      case 0xFFC0: // SOF0 (Start of Frame, Baseline DCT)
      case 0xFFC1: // SOF1 (Start of Frame, Extended DCT)
      case 0xFFC2: // SOF2 (Start of Frame, Progressive DCT)
        readUint16(); // skip data length
        frame = {};
        frame.extended = (fileMarker === 0xFFC1);
        frame.progressive = (fileMarker === 0xFFC2);
        frame.precision = data[offset++];
        frame.scanLines = readUint16();
        frame.samplesPerLine = readUint16();
        frame.components = {};
        frame.componentsOrder = [];

        var pixelsInFrame = frame.scanLines * frame.samplesPerLine;
        if (pixelsInFrame > MAX_PIXELS) {
          var exceededAmount = Math.ceil((pixelsInFrame - MAX_PIXELS) / 1e6);
          throw new Error(`decodeImage: a JPEG of ${frame.samplesPerLine}x${frame.scanLines} is ${exceededAmount}MP over the ${MAX_PIXELS / 1e6}MP decoded at most`);
        }

        var componentsCount = data[offset++], componentId;
        var maxH = 0, maxV = 0;
        for (i = 0; i < componentsCount; i++) {
          componentId = data[offset];
          var h = data[offset + 1] >> 4;
          var v = data[offset + 1] & 15;
          var qId = data[offset + 2];

          if ( h <= 0 || v <= 0 ) {
            throw new Error('Invalid sampling factor, expected values above 0');
          }

          frame.componentsOrder.push(componentId);
          frame.components[componentId] = {
            h: h,
            v: v,
            quantizationIdx: qId
          };
          offset += 3;
        }
        prepareComponents(frame);
        frames.push(frame);
        break;

      case 0xFFC4: // DHT (Define Huffman Tables)
        var huffmanLength = readUint16();
        for (i = 2; i < huffmanLength;) {
          var huffmanTableSpec = data[offset++];
          var codeLengths = new Uint8Array(16);
          var codeLengthSum = 0;
          for (j = 0; j < 16; j++, offset++) {
            codeLengthSum += (codeLengths[j] = data[offset]);
          }
          requestMemoryAllocation(16 + codeLengthSum);
          var huffmanValues = new Uint8Array(codeLengthSum);
          for (j = 0; j < codeLengthSum; j++, offset++)
            huffmanValues[j] = data[offset];
          i += 17 + codeLengthSum;

          ((huffmanTableSpec >> 4) === 0 ?
            huffmanTablesDC : huffmanTablesAC)[huffmanTableSpec & 15] =
            buildHuffmanTable(codeLengths, huffmanValues);
        }
        break;

      case 0xFFDD: // DRI (Define Restart Interval)
        readUint16(); // skip data length
        resetInterval = readUint16();
        break;

      case 0xFFDC: // Number of Lines marker
        readUint16() // skip data length
        readUint16() // Ignore this data since it represents the image height
        break;
        
      case 0xFFDA: // SOS (Start of Scan)
        var scanLength = readUint16();
        var selectorsCount = data[offset++];
        var components = [], component;
        for (i = 0; i < selectorsCount; i++) {
          component = frame.components[data[offset++]];
          var tableSpec = data[offset++];
          component.huffmanTableDC = huffmanTablesDC[tableSpec >> 4];
          component.huffmanTableAC = huffmanTablesAC[tableSpec & 15];
          components.push(component);
        }
        var spectralStart = data[offset++];
        var spectralEnd = data[offset++];
        var successiveApproximation = data[offset++];
        var processed = decodeScan(data, offset,
          frame, components, resetInterval,
          spectralStart, spectralEnd,
          successiveApproximation >> 4, successiveApproximation & 15);
        offset += processed;
        break;

      case 0xFFFF: // Fill bytes
        if (data[offset] !== 0xFF) { // Avoid skipping a valid marker.
          offset--;
        }
        break;
      default:
        if (data[offset - 3] == 0xFF &&
            data[offset - 2] >= 0xC0 && data[offset - 2] <= 0xFE) {
          // could be incorrect encoding -- last 0xFF byte of the previous
          // block was eaten by the encoder
          offset -= 3;
          break;
        }
        else if (fileMarker === 0xE0 || fileMarker == 0xE1) {
          // Recover from malformed APP1 markers popular in some phone models.
          // See https://github.com/eugeneware/jpeg-js/issues/82
          if (malformedDataOffset !== -1) {
            throw new Error(`first unknown JPEG marker at offset ${malformedDataOffset.toString(16)}, second unknown JPEG marker ${fileMarker.toString(16)} at offset ${(offset - 1).toString(16)}`);
          }
          malformedDataOffset = offset - 1;
          const nextOffset = readUint16();
          if (data[offset + nextOffset - 2] === 0xFF) {
            offset += nextOffset - 2;
            break;
          }
        }
        throw new Error("unknown JPEG marker " + fileMarker.toString(16));
    }
    fileMarker = readUint16();
  }
  if (frames.length != 1)
    throw new Error("only single frame JPEGs supported");

  // set each frame's components quantization table
  for (var i = 0; i < frames.length; i++) {
    var cp = frames[i].components;
    for (var j in cp) {
      cp[j].quantizationTable = quantizationTables[cp[j].quantizationIdx];
      delete cp[j].quantizationIdx;
    }
  }

  const { samplesPerLine: width, scanLines: height } = frame;
  requestMemoryAllocation(width * height * 4);
  const rows = frame.componentsOrder.map((id) => {
    const component = frame.components[id];
    requestMemoryAllocation(component.blocksPerLine * component.blocksPerColumn * 64);
    return rowReader(frame, component, samples(component));
  });
  return { width, height, components: rows, adobe };
}
