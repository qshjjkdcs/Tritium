// SPDX-License-Identifier: GPL-3.0-only
// Conservative, local recognition of a standard 2D chessboard from Deuterium
// capture evidence. This first recognizer requires the first saved frame to
// show the standard starting position. It learns the board palette and piece
// appearance from that frame (no bundled third-party piece art) and then
// classifies changed squares in later frames. It emits piece placement only;
// side-to-move, castling and en-passant rights are not inferred. It never
// analyses positions, calls an engine, gives advice or unlocks review.
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodePngRgba } from './png.mjs';
import { captureSessionPath, companionCaptureRoot, readCaptureSession,
  withCaptureSessionLock } from './companion.mjs';

export const RECOGNITION_SCHEMA = 'deuterium-recognition-v1';
export const RECOGNIZER_VERSION = 'deuterium-recognizer-v1';

const MIN_BOARD_SQUARE = 24;
const CANDIDATE_SQUARES = 12;
const OFFSET_CANDIDATES = 6;
const VALIDATION_INSET = 0.10;
const VALIDATION_PATCH = 0.12;
const VALIDATION_COLOR_TOLERANCE = 36;
const MIN_COLOR_FRACTION = 0.75;
const MIN_COLOR_CONTRAST = 25;
const VALIDATION_FRACTION_SLACK = 0.05;
const INITIAL_INSET = 0.08;
const INK_THRESHOLD = 25;
const MIN_HOME_INK = 0.025;
const MAX_EMPTY_INK = 0.015;
const ORIENTATION_LUMA_DELTA = 25;
const TEMPLATE_INSET = 0.04;
const TEMPLATE_ALPHA_THRESHOLD = 24;
const TEMPLATE_MAX_SIZE = 64;
const MAX_SQUARE_ERROR = 0.075;
const MIN_CLASS_MARGIN = 0.012;
const INITIAL_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const INITIAL_BACK_RANK = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
const FILES = 'abcdefgh';
const FRAME_FILE = /^frame-\d{6,}\.png$/;
const UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function clampByte(value) {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

function colorDistance(a, b) {
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.hypot(dr, dg, db);
}

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function createHistogram() {
  return [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
}

function addColor(histogram, r, g, b) {
  histogram[0][r]++; histogram[1][g]++; histogram[2][b]++;
}

function histogramMedian(histogram, count) {
  if (!count) return null;
  const result = [];
  for (const channel of histogram) {
    let cumulative = 0;
    for (let value = 0; value < 256; value++) {
      cumulative += channel[value];
      if (cumulative * 2 >= count) { result.push(value); break; }
    }
  }
  return result;
}

function medianNumber(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function medianColor(values) {
  return [0, 1, 2].map(channel => medianNumber(values.map(value => value[channel])));
}

function isUsableImage(image) {
  return image && Number.isInteger(image.width) && Number.isInteger(image.height)
    && image.width > 0 && image.height > 0 && Buffer.isBuffer(image.data)
    && image.data.length === image.width * image.height * 4;
}

function requireImage(image) {
  if (!isUsableImage(image)) throw new Error('Recognition requires a decoded RGBA image');
}

function edgeProfiles(image) {
  const { width, height, data } = image;
  const columns = new Float64Array(width);
  const rows = new Float64Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (x > 0) {
        const j = i - 4;
        columns[x] += Math.min(120, Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1])
          + Math.abs(data[i + 2] - data[j + 2]));
      }
      if (y > 0) {
        const j = i - width * 4;
        rows[y] += Math.min(120, Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1])
          + Math.abs(data[i + 2] - data[j + 2]));
      }
    }
  }
  for (let x = 0; x < width; x++) columns[x] /= height;
  for (let y = 0; y < height; y++) rows[y] /= width;
  return { columns, rows };
}

function meanOf(profile) {
  let total = 0;
  for (const value of profile) total += value;
  return total / profile.length;
}

function periodicityScore(profile, mean, period) {
  let real = 0, imaginary = 0;
  const step = 2 * Math.PI / period;
  for (let x = 1; x < profile.length; x++) {
    const value = profile[x] - mean;
    real += value * Math.cos(x * step);
    imaginary -= value * Math.sin(x * step);
  }
  return (real * real + imaginary * imaginary) / (profile.length * profile.length);
}

function squareSizeCandidates(profiles, width, height) {
  const maximum = Math.floor(Math.min(width, height) / 8);
  if (maximum < MIN_BOARD_SQUARE) return [];
  const columnMean = meanOf(profiles.columns);
  const rowMean = meanOf(profiles.rows);
  const scores = new Map();
  for (let size = MIN_BOARD_SQUARE; size <= maximum; size++) {
    scores.set(size, periodicityScore(profiles.columns, columnMean, size)
      + periodicityScore(profiles.rows, rowMean, size));
  }
  const local = [];
  for (let size = MIN_BOARD_SQUARE; size <= maximum; size++) {
    const score = scores.get(size);
    const previous = size > MIN_BOARD_SQUARE ? scores.get(size - 1) : -Infinity;
    const next = size < maximum ? scores.get(size + 1) : -Infinity;
    if (score >= previous && score >= next) local.push({ size, score });
  }
  local.sort((a, b) => b.score - a.score || a.size - b.size);
  const chosen = new Map(local.slice(0, CANDIDATE_SQUARES).map(entry => [entry.size, entry]));
  const raw = [...scores.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
  for (const [size, score] of raw) if (!chosen.has(size)) chosen.set(size, { size, score });
  return [...chosen.values()].sort((a, b) => b.score - a.score || a.size - b.size);
}

function offsetCandidates(profile, length, size) {
  const boardPixels = size * 8;
  if (length < boardPixels) return [];
  const candidates = [];
  for (let offset = 0; offset <= length - boardPixels; offset++) {
    let total = 0, count = 0;
    for (let k = 0; k <= 8; k++) {
      const position = offset + k * size;
      if (position >= 1 && position < length) { total += profile[position]; count++; }
    }
    if (count > 0) candidates.push({ offset, score: total / count });
  }
  candidates.sort((a, b) => b.score - a.score || a.offset - b.offset);
  return candidates.slice(0, OFFSET_CANDIDATES);
}

function cellRect(board, row, col, insetFraction) {
  const inset = Math.max(1, Math.round(board.squareSize * insetFraction));
  return {
    x: board.x + col * board.squareSize + inset,
    y: board.y + row * board.squareSize + inset,
    width: board.squareSize - inset * 2,
    height: board.squareSize - inset * 2,
  };
}

function patchMean(image, x, y, width, height) {
  const { width: imageWidth, height: imageHeight, data } = image;
  let r = 0, g = 0, b = 0, count = 0;
  for (let yy = y; yy < y + height; yy++) {
    if (yy < 0 || yy >= imageHeight) continue;
    for (let xx = x; xx < x + width; xx++) {
      if (xx < 0 || xx >= imageWidth) continue;
      const i = (yy * imageWidth + xx) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; count++;
    }
  }
  if (!count) return [0, 0, 0];
  return [r / count, g / count, b / count];
}

function validateGrid(image, x, y, size) {
  const inset = Math.max(2, Math.round(size * VALIDATION_INSET));
  const patch = Math.max(2, Math.round(size * VALIDATION_PATCH));
  const groups = [[], []];
  const colors = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const color = patchMean(image, x + col * size + inset, y + row * size + inset, patch, patch);
      colors.push(color);
      groups[(row + col) & 1].push(color);
    }
  }
  const prototypes = groups.map(group => group.length ? medianColor(group) : [0, 0, 0]);
  let matching = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const color = colors[row * 8 + col];
      if (colorDistance(color, prototypes[(row + col) & 1]) <= VALIDATION_COLOR_TOLERANCE) matching++;
    }
  }
  const fraction = matching / 64;
  const contrast = colorDistance(prototypes[0], prototypes[1]);
  const rounded = prototypes.map(color => color.map(value => Math.round(value)));
  return {
    valid: fraction >= MIN_COLOR_FRACTION && contrast >= MIN_COLOR_CONTRAST,
    fraction, contrast, parity0: rounded[0], parity1: rounded[1],
  };
}

/**
 * Detect an axis-aligned, square 8x8 digital board based on periodic edge
 * alignment and alternating square colours. The returned geometry is in
 * decoded image pixels. Throws rather than guessing if no grid validates.
 */
export function detectBoard(image) {
  requireImage(image);
  const profiles = edgeProfiles(image);
  const sizes = squareSizeCandidates(profiles, image.width, image.height);
  if (!sizes.length)
    throw new Error('No chessboard-like grid was found. Capture a tighter region around a standard 2D board.');
  const validCandidates = [];
  for (const candidate of sizes) {
    const columns = offsetCandidates(profiles.columns, image.width, candidate.size);
    const rows = offsetCandidates(profiles.rows, image.height, candidate.size);
    for (const column of columns) {
      for (const row of rows) {
        const validation = validateGrid(image, column.offset, row.offset, candidate.size);
        if (!validation.valid) continue;
        const edgeScore = (column.score + row.score) / 2;
        validCandidates.push({
          x: column.offset, y: row.offset, squareSize: candidate.size,
          width: candidate.size * 8, height: candidate.size * 8,
          parity0: validation.parity0, parity1: validation.parity1,
          colorFraction: validation.fraction, contrast: validation.contrast, edgeScore,
        });
      }
    }
  }
  let best = null;
  if (validCandidates.length) {
    const highestFraction = Math.max(...validCandidates.map(candidate => candidate.colorFraction));
    const nearBest = validCandidates.filter(candidate =>
      candidate.colorFraction >= highestFraction - VALIDATION_FRACTION_SLACK);
    best = nearBest.sort((a, b) => b.edgeScore - a.edgeScore
      || b.colorFraction - a.colorFraction)[0];
  }
  if (!best)
    throw new Error('No chessboard-like grid was found. Capture a tighter region around a standard 2D board.');
  return best;
}

function forEachCellPixel(image, board, row, col, insetFraction, visit) {
  const rect = cellRect(board, row, col, insetFraction);
  if (rect.width <= 0 || rect.height <= 0) return;
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
      const i = (y * image.width + x) * 4;
      visit(image.data[i], image.data[i + 1], image.data[i + 2], x, y);
    }
  }
}

function estimateMiddlePalette(image, board) {
  const histograms = [createHistogram(), createHistogram()];
  const counts = [0, 0];
  for (let row = 2; row <= 5; row++) {
    for (let col = 0; col < 8; col++) {
      const parity = (row + col) & 1;
      forEachCellPixel(image, board, row, col, INITIAL_INSET, (r, g, b) => {
        addColor(histograms[parity], r, g, b); counts[parity]++;
      });
    }
  }
  const light = histogramMedian(histograms[0], counts[0]);
  const dark = histogramMedian(histograms[1], counts[1]);
  if (!light || !dark) throw new Error('Could not estimate the board palette.');
  return [light, dark];
}

function squareInkFraction(image, board, row, col, background) {
  let total = 0, ink = 0;
  forEachCellPixel(image, board, row, col, INITIAL_INSET, (r, g, b) => {
    total++;
    if (colorDistance([r, g, b], background) > INK_THRESHOLD) ink++;
  });
  return total ? ink / total : 0;
}

function foregroundLumaMedian(image, board, palette, rows) {
  const histogram = new Uint32Array(256);
  let count = 0;
  for (const row of rows) {
    for (let col = 0; col < 8; col++) {
      const background = palette[(row + col) & 1];
      forEachCellPixel(image, board, row, col, INITIAL_INSET, (r, g, b) => {
        if (colorDistance([r, g, b], background) <= INK_THRESHOLD) return;
        const value = Math.round(clampByte(luminance(r, g, b)));
        histogram[value]++; count++;
      });
    }
  }
  if (!count) return null;
  let cumulative = 0;
  for (let value = 0; value < 256; value++) {
    cumulative += histogram[value];
    if (cumulative * 2 >= count) return value;
  }
  return null;
}

function squareFileRank(row, col, orientation) {
  if (orientation === 'w') return { file: col, rank: 7 - row };
  return { file: 7 - col, rank: row };
}

function initialLabel(file, rank) {
  if (rank === 0) return INITIAL_BACK_RANK[file].toUpperCase();
  if (rank === 1) return 'P';
  if (rank === 6) return 'p';
  if (rank === 7) return INITIAL_BACK_RANK[file];
  return null;
}

function expectedInitialLabels(orientation) {
  const labels = new Array(64).fill(null);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const { file, rank } = squareFileRank(row, col, orientation);
      labels[row * 8 + col] = initialLabel(file, rank);
    }
  }
  return labels;
}

function squareName(row, col, orientation) {
  const { file, rank } = squareFileRank(row, col, orientation);
  return FILES[file] + String(rank + 1);
}

function extractRgbCell(image, rect, outSize) {
  const { width: imageWidth, height: imageHeight, data } = image;
  const out = Buffer.alloc(outSize * outSize * 3);
  const sameSize = rect.width === outSize && rect.height === outSize;
  for (let oy = 0; oy < outSize; oy++) {
    const sy0 = oy * rect.height / outSize;
    const sy1 = (oy + 1) * rect.height / outSize;
    const iy0 = Math.floor(sy0), iy1 = Math.ceil(sy1);
    for (let ox = 0; ox < outSize; ox++) {
      const sx0 = ox * rect.width / outSize;
      const sx1 = (ox + 1) * rect.width / outSize;
      const ix0 = Math.floor(sx0), ix1 = Math.ceil(sx1);
      let r = 0, g = 0, b = 0, weight = 0;
      for (let sy = iy0; sy < iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        const py = rect.y + sy;
        if (py < 0 || py >= imageHeight) continue;
        for (let sx = ix0; sx < ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const px = rect.x + sx;
          if (px < 0 || px >= imageWidth) continue;
          const i = (py * imageWidth + px) * 4;
          const w = wx * wy;
          r += data[i] * w; g += data[i + 1] * w; b += data[i + 2] * w; weight += w;
        }
      }
      const oi = (oy * outSize + ox) * 3;
      if (weight > 0) {
        out[oi] = Math.round(r / weight); out[oi + 1] = Math.round(g / weight); out[oi + 2] = Math.round(b / weight);
      }
    }
  }
  return out;
}

function extractBoardCells(image, board, insetFraction, outSize) {
  const cells = new Array(64);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      cells[row * 8 + col] = extractRgbCell(image, cellRect(board, row, col, insetFraction), outSize);
    }
  }
  return cells;
}

function fillFlood(mask, size) {
  const outside = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0, tail = 0;
  const push = (index) => {
    if (!outside[index] && !mask[index]) { outside[index] = 1; queue[tail++] = index; }
  };
  for (let x = 0; x < size; x++) { push(x); push((size - 1) * size + x); }
  for (let y = 1; y < size - 1; y++) { push(y * size); push(y * size + size - 1); }
  while (head < tail) {
    const index = queue[head++];
    const x = index % size, y = (index - x) / size;
    if (x > 0) push(index - 1);
    if (x < size - 1) push(index + 1);
    if (y > 0) push(index - size);
    if (y < size - 1) push(index + size);
  }
  return outside;
}

function templateAlpha(cell, background, size) {
  const mask = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const j = i * 3;
    mask[i] = colorDistance([cell[j], cell[j + 1], cell[j + 2]], background) > TEMPLATE_ALPHA_THRESHOLD ? 1 : 0;
  }
  const outside = fillFlood(mask, size);
  const alpha = new Uint8Array(size * size);
  for (let i = 0; i < alpha.length; i++) alpha[i] = outside[i] ? 0 : 1;
  return alpha;
}

function compositeTemplate(template, background, size) {
  const out = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    const j = i * 3;
    if (template.alpha[i]) {
      out[j] = template.rgb[j]; out[j + 1] = template.rgb[j + 1]; out[j + 2] = template.rgb[j + 2];
    } else {
      out[j] = background[0]; out[j + 1] = background[1]; out[j + 2] = background[2];
    }
  }
  return out;
}

function meanAbsoluteError(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
  return total / (a.length * 255);
}

function makeMatcher(templates, palette, size) {
  const classes = new Map();
  for (const template of templates) {
    const variants = [
      compositeTemplate(template, palette[0], size),
      compositeTemplate(template, palette[1], size),
    ];
    if (!classes.has(template.label)) classes.set(template.label, []);
    classes.get(template.label).push({ template, variants });
  }
  const flat = palette.map(color => {
    const buffer = Buffer.alloc(size * size * 3);
    for (let i = 0; i < size * size; i++) {
      buffer[i * 3] = color[0]; buffer[i * 3 + 1] = color[1]; buffer[i * 3 + 2] = color[2];
    }
    return buffer;
  });
  return { classes, flat };
}

function classifyCell(cell, parity, matcher) {
  const emptyError = meanAbsoluteError(cell, matcher.flat[parity]);
  let bestClass = 'empty', bestError = emptyError;
  let secondClass = null, secondError = Infinity;
  const consider = (label, error) => {
    if (error < bestError) {
      secondClass = bestClass; secondError = bestError;
      bestClass = label; bestError = error;
    } else if (error < secondError) { secondClass = label; secondError = error; }
  };
  for (const [label, variants] of matcher.classes) {
    let error = Infinity;
    for (const variant of variants) {
      const candidate = meanAbsoluteError(cell, variant.variants[parity]);
      if (candidate < error) error = candidate;
    }
    consider(label, error);
  }
  const margin = secondError - bestError;
  const accepted = bestError <= MAX_SQUARE_ERROR && margin >= MIN_CLASS_MARGIN;
  const reasons = [];
  if (bestError > MAX_SQUARE_ERROR) reasons.push('no-close-template');
  if (margin < MIN_CLASS_MARGIN) reasons.push('low-margin');
  return {
    accepted,
    label: bestClass === 'empty' ? null : bestClass,
    bestClass,
    bestError,
    secondClass,
    secondError,
    margin,
    reason: reasons.join('-and-') || null,
  };
}

function labelsToPlacement(labels, orientation) {
  const ranks = [];
  for (let rank = 7; rank >= 0; rank--) {
    let text = '', empty = 0;
    for (let file = 0; file < 8; file++) {
      const imageRow = orientation === 'w' ? 7 - rank : rank;
      const imageCol = orientation === 'w' ? file : 7 - file;
      const label = labels[imageRow * 8 + imageCol];
      if (label) {
        if (empty) { text += String(empty); empty = 0; }
        text += label;
      } else empty++;
    }
    if (empty) text += String(empty);
    ranks.push(text);
  }
  return ranks.join('/');
}

function roundedMetric(value) {
  return Math.round(value * 1e6) / 1e6;
}

function frameResult(entry, states, orientation) {
  const uncertain = [];
  const labels = new Array(64).fill(null);
  let maxError = 0, minMargin = Infinity;
  for (let i = 0; i < 64; i++) {
    const state = states[i];
    if (state.bestError > maxError) maxError = state.bestError;
    if (state.margin < minMargin) minMargin = state.margin;
    if (state.accepted) {
      labels[i] = state.label;
    } else {
      const row = Math.floor(i / 8), col = i % 8;
      uncertain.push({
        square: squareName(row, col, orientation),
        best: state.bestClass === 'empty' ? null : state.bestClass,
        second: state.secondClass === 'empty' ? null : state.secondClass,
        bestError: roundedMetric(state.bestError),
        secondError: roundedMetric(state.secondError),
        margin: roundedMetric(state.margin),
        reason: state.reason,
      });
    }
  }
  return {
    frame: entry.file,
    sample: entry.sample,
    offsetMs: entry.offsetMs,
    status: uncertain.length ? 'uncertain' : 'recognized',
    placement: uncertain.length ? null : labelsToPlacement(labels, orientation),
    metrics: {
      maxSquareError: roundedMetric(maxError),
      minSquareMargin: roundedMetric(Number.isFinite(minMargin) ? minMargin : 0),
    },
    uncertainSquares: uncertain,
  };
}

function calibrateInitial(image, board, orientationOption) {
  if (board.x < 0 || board.y < 0 || board.x + board.width > image.width
      || board.y + board.height > image.height)
    throw new Error('The detected board lies outside the capture frame.');
  const palette = estimateMiddlePalette(image, board);
  let minimumHome = Infinity, maximumMiddle = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const value = squareInkFraction(image, board, row, col, palette[(row + col) & 1]);
      if (row < 2 || row >= 6) minimumHome = Math.min(minimumHome, value);
      else maximumMiddle = Math.max(maximumMiddle, value);
    }
  }
  if (minimumHome < MIN_HOME_INK || maximumMiddle > MAX_EMPTY_INK) {
    throw new Error('The first frame does not match the standard starting position. Recognition requires a recording that begins with all pieces on their home squares.');
  }
  let orientation = orientationOption;
  let orientationSource = 'explicit';
  if (orientation === 'auto') {
    const topLuma = foregroundLumaMedian(image, board, palette, [0, 1]);
    const bottomLuma = foregroundLumaMedian(image, board, palette, [6, 7]);
    if (topLuma === null || bottomLuma === null)
      throw new Error('Could not determine board orientation. Pass --orientation w or b.');
    const delta = bottomLuma - topLuma;
    if (Math.abs(delta) < ORIENTATION_LUMA_DELTA) {
      throw new Error('Could not determine board orientation from piece luminance. Pass --orientation w (White at bottom) or b (Black at bottom).');
    }
    orientation = delta > 0 ? 'w' : 'b';
    orientationSource = 'inferred';
  }
  const inset = Math.max(1, Math.round(board.squareSize * TEMPLATE_INSET));
  const cropSize = board.squareSize - inset * 2;
  const size = Math.min(TEMPLATE_MAX_SIZE, cropSize);
  if (cropSize < 16) throw new Error('The detected board squares are too small to recognise.');
  const cells = extractBoardCells(image, board, TEMPLATE_INSET, size);
  const expected = expectedInitialLabels(orientation);
  const templates = [];
  for (let i = 0; i < 64; i++) {
    if (!expected[i]) continue;
    const rgb = cells[i];
    const alpha = templateAlpha(rgb, palette[(Math.floor(i / 8) + i % 8) & 1], size);
    let covered = 0;
    for (const value of alpha) covered += value;
    if (covered / alpha.length < 0.01)
      throw new Error('A starting-position piece could not be separated from its square.');
    templates.push({ label: expected[i], rgb, alpha });
  }
  const matcher = makeMatcher(templates, palette, size);
  return {
    orientation, orientationSource, palette, size, cells, templates, matcher,
    minimumHome, maximumMiddle,
  };
}

function frameEntryValid(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)
      || Object.keys(entry).length !== 4 || !('sample' in entry) || !('file' in entry)
      || !('offsetMs' in entry) || !('atUtc' in entry)) return false;
  if (!Number.isSafeInteger(entry.sample) || entry.sample < 1) return false;
  if (entry.file !== null && (typeof entry.file !== 'string' || !FRAME_FILE.test(entry.file))) return false;
  if (!Number.isSafeInteger(entry.offsetMs) || entry.offsetMs < 0) return false;
  return typeof entry.atUtc === 'string' && UTC_PATTERN.test(entry.atUtc)
    && Number.isFinite(Date.parse(entry.atUtc));
}

async function readFrameEvidence(manifest, directory) {
  const logPath = join(directory, manifest.framesFile);
  const logInfo = await lstat(logPath);
  if (!logInfo.isFile() || logInfo.isSymbolicLink())
    throw new Error('Capture frame log is not a regular file.');
  const text = await readFile(logPath, 'utf8');
  const lines = text.split(/\r?\n/).filter(line => line.length > 0);
  if (lines.length !== manifest.sampleCount)
    throw new Error('Capture frame log count does not match its manifest.');
  const entries = [];
  let previousOffset = -1;
  let saved = 0;
  const names = new Set();
  for (let i = 0; i < lines.length; i++) {
    let entry;
    try { entry = JSON.parse(lines[i]); }
    catch { throw new Error('Capture frame log contains invalid JSON.'); }
    if (!frameEntryValid(entry) || entry.sample !== i + 1)
      throw new Error('Capture frame log contains an invalid sample entry.');
    if (entry.offsetMs < previousOffset) throw new Error('Capture frame offsets are not ordered.');
    previousOffset = entry.offsetMs;
    if (entry.file) {
      if (names.has(entry.file)) throw new Error('Capture frame log repeats a frame file.');
      names.add(entry.file);
      let info;
      try { info = await lstat(join(directory, entry.file)); }
      catch (error) {
        if (error.code === 'ENOENT')
          throw new Error('Capture frame is missing: ' + entry.file);
        throw error;
      }
      if (!info.isFile() || info.isSymbolicLink())
        throw new Error('Capture frame is missing or not a regular file: ' + entry.file);
      saved++;
    }
    entries.push(entry);
  }
  if (saved !== manifest.frameCount)
    throw new Error('Saved capture frame count does not match its manifest.');
  if (!entries.length || entries[0].file === null)
    throw new Error('The capture does not contain a first saved frame.');
  return { entries, savedEntries: entries.filter(entry => entry.file !== null) };
}

async function decodeFrame(directory, entry, manifest) {
  let bytes;
  try { bytes = await readFile(join(directory, entry.file)); }
  catch { throw new Error('Could not read capture frame: ' + entry.file); }
  let image;
  try { image = decodePngRgba(bytes); }
  catch (error) { throw new Error('Could not decode ' + entry.file + ': ' + error.message); }
  if (image.width !== manifest.region.width || image.height !== manifest.region.height)
    throw new Error('Capture frame dimensions do not match the recorded region: ' + entry.file);
  return image;
}

/**
 * Read the cached recognition result for a completed capture and verify that it
 * describes the same saved frames as the capture's validated frame log. This
 * avoids re-running recognition merely to reconstruct an already-analysed
 * session. It does not re-decode frames or trust a result for another session.
 */
export async function readRecognitionResult(sessionId, {
  root = companionCaptureRoot(), recognizer = RECOGNIZER_VERSION,
} = {}) {
  const manifest = await readCaptureSession(sessionId, { root });
  if (manifest.status !== 'complete')
    throw new Error('Capture session is not complete. Stop recording before reconstruction.');
  const directory = captureSessionPath(sessionId, { root });
  const evidence = await readFrameEvidence(manifest, directory);
  const outputPath = join(directory, 'derived', 'recognition-' + recognizer + '.json');
  let info;
  try { info = await lstat(outputPath); }
  catch (error) {
    if (error.code === 'ENOENT')
      throw new Error('No recognition result found for this session. Run companion recognize '
        + sessionId + ' first.');
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink())
    throw new Error('Recognition result is not a regular file.');
  let parsed;
  try { parsed = JSON.parse(await readFile(outputPath, 'utf8')); }
  catch { throw new Error('Recognition result contains invalid JSON.'); }
  if (!parsed || parsed.schema !== RECOGNITION_SCHEMA || parsed.recognizer !== recognizer
      || parsed.scope !== 'piece-placement-only')
    throw new Error('Unsupported or stale recognition result.');
  if (parsed.source?.sessionId !== sessionId)
    throw new Error('Recognition result belongs to a different capture session.');
  if (parsed.source.sampleCount !== manifest.sampleCount
      || parsed.source.changedFrameCount !== manifest.frameCount)
    throw new Error('Recognition result metadata does not match the capture manifest.');
  if (!Array.isArray(parsed.frames) || parsed.frames.length !== evidence.savedEntries.length)
    throw new Error('Recognition result does not cover the saved capture frames.');
  for (let index = 0; index < parsed.frames.length; index++) {
    const frame = parsed.frames[index];
    const saved = evidence.savedEntries[index];
    if (!frame || frame.frame !== saved.file || frame.sample !== saved.sample
        || frame.offsetMs !== saved.offsetMs)
      throw new Error('Recognition result frame list is out of date.');
    if (!['recognized', 'uncertain'].includes(frame.status))
      throw new Error('Recognition result contains an invalid frame status.');
    if (frame.status === 'recognized' && typeof frame.placement !== 'string')
      throw new Error('Recognized frame has no placement.');
    if (frame.status === 'uncertain' && frame.placement !== null)
      throw new Error('Uncertain frame must not carry a placement.');
  }
  return { recognition: parsed, manifest, directory, evidence, outputPath };
}

function orientationOptionValue(value) {
  if (!['auto', 'w', 'b'].includes(value))
    throw new Error('orientation must be auto, w or b');
  return value;
}

/**
 * Recognize a completed capture session. The first saved frame must be the
 * standard starting position; the board geometry is held fixed across the
 * session. `orientation` is auto, w (White at bottom) or b (Black at bottom).
 * Writes a versioned derived file under the session and returns the result with
 * its local output path. Throws on incomplete sessions, missing/invalid
 * evidence, failed calibration or inconsistent initial recognition. Frames with
 * any uncertain square are returned with status "uncertain" and placement null.
 */
export async function recognizeCaptureSession(sessionId, options = {}) {
  const { root = companionCaptureRoot() } = options;
  return withCaptureSessionLock(sessionId,
    () => recognizeCaptureSessionUnlocked(sessionId, options), { root });
}

async function recognizeCaptureSessionUnlocked(sessionId, {
  root = companionCaptureRoot(), orientation = 'auto',
} = {}) {
  orientation = orientationOptionValue(orientation);
  const manifest = await readCaptureSession(sessionId, { root });
  if (manifest.status !== 'complete')
    throw new Error('Capture session is not complete. Stop recording before recognition.');
  const directory = captureSessionPath(sessionId, { root });
  const evidence = await readFrameEvidence(manifest, directory);
  const firstEntry = evidence.savedEntries[0];
  if (firstEntry.sample !== 1)
    throw new Error('The first capture sample is missing its saved frame.');
  const firstImage = await decodeFrame(directory, firstEntry, manifest);
  const detected = detectBoard(firstImage);
  const calibration = calibrateInitial(firstImage, detected, orientation);
  const board = {
    x: detected.x, y: detected.y, squareSize: detected.squareSize,
    width: detected.width, height: detected.height,
  };
  const frameEntries = evidence.savedEntries;
  let previousCells = null;
  let previousStates = null;
  const frames = [];
  for (let frameIndex = 0; frameIndex < frameEntries.length; frameIndex++) {
    const entry = frameEntries[frameIndex];
    const image = frameIndex === 0 ? firstImage : await decodeFrame(directory, entry, manifest);
    const cells = frameIndex === 0
      ? calibration.cells
      : extractBoardCells(image, board, TEMPLATE_INSET, calibration.size);
    if (!previousCells) {
      const states = cells.map((cell, index) => {
        const row = Math.floor(index / 8), col = index % 8;
        return classifyCell(cell, (row + col) & 1, calibration.matcher);
      });
      previousCells = cells;
      previousStates = states;
      const uncertain = states.filter(state => !state.accepted).length;
      if (uncertain) throw new Error('The recognizer could not reproduce the calibrated starting position consistently.');
      const labels = states.map(state => state.label);
      if (labelsToPlacement(labels, calibration.orientation) !== INITIAL_PLACEMENT)
        throw new Error('Recognition of the first frame did not match the standard starting position.');
    } else {
      for (let index = 0; index < 64; index++) {
        if (!cells[index].equals(previousCells[index])) {
          const row = Math.floor(index / 8), col = index % 8;
          previousStates[index] = classifyCell(cells[index], (row + col) & 1, calibration.matcher);
        }
      }
      previousCells = cells;
    }
    frames.push(frameResult(entry, previousStates, calibration.orientation));
  }
  const recognizedFrames = frames.filter(frame => frame.status === 'recognized').length;
  const uncertainFrames = frames.length - recognizedFrames;
  if (frames.length === 0) throw new Error('The capture contains no saved frames to recognise.');
  const firstFrame = frames[0];
  if (firstFrame.status !== 'recognized' || firstFrame.placement !== INITIAL_PLACEMENT)
    throw new Error('Recognition of the first frame did not reproduce the verified initial placement.');
  const screenBoard = {
    x: manifest.region.x + board.x,
    y: manifest.region.y + board.y,
    width: board.width, height: board.height,
    squareSize: board.squareSize,
  };
  const result = {
    schema: RECOGNITION_SCHEMA,
    recognizer: RECOGNIZER_VERSION,
    createdAtUtc: new Date().toISOString(),
    scope: 'piece-placement-only',
    source: {
      sessionId,
      sessionSchema: manifest.schema,
      captureSource: manifest.source,
      region: manifest.region,
      intervalMs: manifest.intervalMs,
      sampleCount: manifest.sampleCount,
      changedFrameCount: manifest.frameCount,
    },
    calibration: {
      frame: firstEntry.file,
      sample: firstEntry.sample,
      offsetMs: firstEntry.offsetMs,
      orientation: calibration.orientation,
      orientationSource: calibration.orientationSource,
      board: { image: board, screen: screenBoard },
      palette: { parity0: calibration.palette[0], parity1: calibration.palette[1] },
      templateSize: calibration.size,
      templateCount: calibration.templates.length,
    },
    frames,
    summary: {
      changedFrames: frames.length,
      recognizedFrames,
      uncertainFrames,
      allChangedFramesRecognized: uncertainFrames === 0,
      sideToMove: null,
    },
  };
  const derivedDirectory = join(directory, 'derived');
  await mkdir(derivedDirectory, { recursive: true, mode: 0o700 });
  const outputPath = join(derivedDirectory, 'recognition-' + RECOGNIZER_VERSION + '.json');
  const temporary = outputPath + '.' + randomUUID();
  try {
    await writeFile(temporary, JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temporary, outputPath);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  return { ...result, outputPath };
}
