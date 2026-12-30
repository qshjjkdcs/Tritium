// SPDX-License-Identifier: GPL-3.0-only
// Small, dependency-free PNG codec for Deuterium capture evidence.
// It intentionally supports only 8-bit non-interlaced grayscale/RGB/RGBA PNGs.
// Palette-indexed, interlaced and lower-bit-depth variants are rejected with a
// clear error rather than guessed. Our captured frames are 8-bit RGBA.
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_WIDTH = 16384;
const MAX_HEIGHT = 16384;
const MAX_PIXELS = 32000000;

let crcTable = null;
function table() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

function crc32(buffer, start = 0, end = buffer.length) {
  const lookup = table();
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = lookup[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  if (typeBytes.length !== 4) throw new Error('Invalid PNG chunk type');
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  typeBytes.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result, 4, 8 + data.length), 8 + data.length);
  return result;
}

function paeth(left, up, upLeft) {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return upLeft;
}

function channelsFor(colorType) {
  switch (colorType) {
    case 0: return 1; // grayscale
    case 2: return 3; // RGB
    case 4: return 2; // grayscale + alpha
    case 6: return 4; // RGBA
    default: return 0;
  }
}

function unsupportedPng(message) {
  return new Error('Unsupported PNG: ' + message);
}

export function decodePngRgba(input, {
  maxWidth = MAX_WIDTH, maxHeight = MAX_HEIGHT, maxPixels = MAX_PIXELS,
} = {}) {
  if (!Buffer.isBuffer(input)) input = Buffer.from(input);
  if (input.length < 8 || !input.subarray(0, 8).equals(SIGNATURE))
    throw new Error('Invalid PNG signature');
  let offset = 8;
  let header = null;
  const idat = [];
  let sawEnd = false;
  const chunksSeen = [];
  while (offset < input.length) {
    if (offset + 12 > input.length) throw new Error('Truncated PNG chunk');
    const length = input.readUInt32BE(offset);
    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;
    if (dataEnd > input.length || chunkEnd > input.length)
      throw new Error('Truncated PNG chunk data');
    if (length > 0x7fffffff) throw new Error('Invalid PNG chunk length');
    const type = input.toString('ascii', typeStart, typeStart + 4);
    const expectedCrc = input.readUInt32BE(dataEnd);
    if (crc32(input, typeStart, dataEnd) !== expectedCrc)
      throw new Error('PNG chunk CRC mismatch: ' + type);
    chunksSeen.push(type);
    if (chunksSeen.length === 1 && type !== 'IHDR')
      throw new Error('PNG must begin with IHDR');
    if (type === 'IHDR') {
      if (header) throw new Error('PNG has multiple IHDR chunks');
      if (length !== 13) throw new Error('Invalid PNG IHDR length');
      header = {
        width: input.readUInt32BE(dataStart),
        height: input.readUInt32BE(dataStart + 4),
        bitDepth: input[dataStart + 8],
        colorType: input[dataStart + 9],
        compression: input[dataStart + 10],
        filter: input[dataStart + 11],
        interlace: input[dataStart + 12],
      };
    } else if (type === 'IDAT') {
      if (!header) throw new Error('PNG IDAT precedes IHDR');
      idat.push(input.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      if (length !== 0) throw new Error('Invalid PNG IEND chunk');
      sawEnd = true;
      offset = chunkEnd;
      break;
    }
    offset = chunkEnd;
  }
  if (!sawEnd) throw new Error('Truncated PNG: missing IEND');
  if (offset !== input.length) throw new Error('Invalid PNG: data after IEND');
  if (!header) throw new Error('PNG is missing IHDR');
  if (idat.length === 0) throw new Error('PNG is missing IDAT');
  if (!Number.isInteger(maxWidth) || !Number.isInteger(maxHeight) || !Number.isInteger(maxPixels)
      || maxWidth < 1 || maxHeight < 1 || maxPixels < 1)
    throw new Error('Invalid PNG decoder limits');
  if (!header.width || !header.height
      || header.width > maxWidth || header.height > maxHeight
      || header.width * header.height > maxPixels)
    throw new Error('PNG dimensions exceed the decoder limits');
  if (header.bitDepth !== 8) throw unsupportedPng('only 8-bit channels are supported');
  if (header.compression !== 0) throw unsupportedPng('unknown compression method');
  if (header.filter !== 0) throw unsupportedPng('unknown filter method');
  if (header.interlace !== 0) throw unsupportedPng('interlaced images are not supported');
  const channels = channelsFor(header.colorType);
  if (!channels) throw unsupportedPng('color type ' + header.colorType + ' is not supported');
  const stride = header.width * channels;
  const expected = (stride + 1) * header.height;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 });
  } catch (error) {
    throw new Error('PNG image data could not be decompressed: ' + error.message);
  }
  if (raw.length !== expected) throw new Error('PNG image data has an unexpected length');
  const previous = Buffer.alloc(stride);
  const current = Buffer.alloc(stride);
  const rgba = Buffer.alloc(header.width * header.height * 4);
  let source = 0;
  let target = 0;
  for (let y = 0; y < header.height; y++) {
    const filter = raw[source++];
    if (filter > 4) throw new Error('Invalid PNG scanline filter');
    for (let x = 0; x < stride; x++) {
      const value = raw[source++];
      const left = x >= channels ? current[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let predictor;
      if (filter === 0) predictor = 0;
      else if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else predictor = paeth(left, up, upLeft);
      current[x] = (value + predictor) & 0xff;
    }
    for (let x = 0; x < header.width; x++) {
      const i = x * channels;
      if (header.colorType === 0) {
        rgba[target++] = current[i];
        rgba[target++] = current[i];
        rgba[target++] = current[i];
        rgba[target++] = 255;
      } else if (header.colorType === 2) {
        rgba[target++] = current[i];
        rgba[target++] = current[i + 1];
        rgba[target++] = current[i + 2];
        rgba[target++] = 255;
      } else if (header.colorType === 4) {
        const gray = current[i];
        rgba[target++] = gray;
        rgba[target++] = gray;
        rgba[target++] = gray;
        rgba[target++] = current[i + 1];
      } else {
        rgba[target++] = current[i];
        rgba[target++] = current[i + 1];
        rgba[target++] = current[i + 2];
        rgba[target++] = current[i + 3];
      }
    }
    current.copy(previous);
  }
  return { width: header.width, height: header.height, data: rgba };
}

export function encodePngRgba(width, height, rgba, { filterType = 0 } = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > MAX_WIDTH || height > MAX_HEIGHT || width * height > MAX_PIXELS)
    throw new Error('Invalid PNG dimensions');
  if (!Buffer.isBuffer(rgba)) rgba = Buffer.from(rgba);
  if (rgba.length !== width * height * 4) throw new Error('RGBA pixel length does not match dimensions');
  if (!Number.isInteger(filterType) || filterType < 0 || filterType > 4)
    throw new Error('Invalid PNG filter type');
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    const outStart = y * (stride + 1);
    raw[outStart] = filterType;
    for (let x = 0; x < stride; x++) {
      const value = rgba[rowStart + x];
      const left = x >= 4 ? rgba[rowStart + x - 4] : 0;
      const up = y > 0 ? rgba[rowStart - stride + x] : 0;
      const upLeft = y > 0 && x >= 4 ? rgba[rowStart - stride + x - 4] : 0;
      let predictor;
      if (filterType === 0) predictor = 0;
      else if (filterType === 1) predictor = left;
      else if (filterType === 2) predictor = up;
      else if (filterType === 3) predictor = (left + up) >> 1;
      else predictor = paeth(left, up, upLeft);
      raw[outStart + 1 + x] = (value - predictor) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
