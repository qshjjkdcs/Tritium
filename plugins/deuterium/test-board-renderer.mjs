// SPDX-License-Identifier: GPL-3.0-only
// Deterministic synthetic board fixture renderer for Deuterium recognition
// tests. This file is not part of the shipped runtime.
import { encodePngRgba } from './png.mjs';

const STYLES = {
  classic: {
    whiteFill: [247, 245, 235], blackFill: [35, 35, 42],
    whiteOutline: [30, 26, 24], blackOutline: [225, 222, 215], stroke: 0.018,
  },
  alternate: {
    whiteFill: [205, 220, 240], blackFill: [60, 38, 72],
    whiteOutline: [20, 30, 50], blackOutline: [235, 225, 245], stroke: 0.034,
  },
  colored: {
    whiteFill: [100, 140, 200], blackFill: [190, 130, 100],
    whiteOutline: [20, 26, 38], blackOutline: [38, 26, 22], stroke: 0.018,
  },
};

const THEMES = {
  brown: { light: [240, 217, 181], dark: [181, 136, 99], border: [92, 64, 45], grid: [150, 112, 80] },
  green: { light: [238, 238, 210], dark: [118, 150, 86], border: [50, 76, 42], grid: [95, 123, 68] },
  slate: { light: [222, 227, 230], dark: [140, 162, 173], border: [64, 81, 90], grid: [117, 139, 151] },
};

const SHAPES = {
  p: [
    { kind: 'circle', cx: 0.5, cy: 0.34, r: 0.125 },
    { kind: 'ellipse', cx: 0.5, cy: 0.50, rx: 0.17, ry: 0.14 },
    { kind: 'poly', points: [[0.36, 0.47], [0.64, 0.47], [0.73, 0.87], [0.27, 0.87]] },
    { kind: 'rect', x1: 0.23, y1: 0.87, x2: 0.77, y2: 0.97 },
  ],
  r: [
    { kind: 'rect', x1: 0.30, y1: 0.30, x2: 0.70, y2: 0.46 },
    { kind: 'rect', x1: 0.28, y1: 0.23, x2: 0.40, y2: 0.36 },
    { kind: 'rect', x1: 0.44, y1: 0.23, x2: 0.56, y2: 0.36 },
    { kind: 'rect', x1: 0.60, y1: 0.23, x2: 0.72, y2: 0.36 },
    { kind: 'rect', x1: 0.34, y1: 0.44, x2: 0.66, y2: 0.87 },
    { kind: 'rect', x1: 0.23, y1: 0.87, x2: 0.77, y2: 0.97 },
  ],
  n: [
    {
      kind: 'poly', points: [
        [0.37, 0.88], [0.67, 0.88], [0.69, 0.70], [0.77, 0.52], [0.67, 0.36],
        [0.55, 0.23], [0.43, 0.22], [0.34, 0.32], [0.45, 0.38], [0.34, 0.43],
        [0.44, 0.51], [0.38, 0.57], [0.48, 0.65], [0.38, 0.73],
      ],
    },
    { kind: 'rect', x1: 0.23, y1: 0.87, x2: 0.77, y2: 0.97 },
  ],
  b: [
    { kind: 'circle', cx: 0.5, cy: 0.24, r: 0.05 },
    { kind: 'ellipse', cx: 0.5, cy: 0.37, rx: 0.115, ry: 0.145 },
    { kind: 'poly', points: [[0.36, 0.87], [0.64, 0.87], [0.59, 0.57], [0.55, 0.45], [0.5, 0.4], [0.45, 0.45], [0.41, 0.57]] },
    { kind: 'rect', x1: 0.23, y1: 0.87, x2: 0.77, y2: 0.97 },
  ],
  q: [
    {
      kind: 'poly', points: [
        [0.28, 0.58], [0.20, 0.31], [0.35, 0.44], [0.43, 0.25], [0.50, 0.43],
        [0.57, 0.25], [0.65, 0.44], [0.80, 0.31], [0.72, 0.58],
      ],
    },
    { kind: 'circle', cx: 0.20, cy: 0.29, r: 0.04 },
    { kind: 'circle', cx: 0.43, cy: 0.23, r: 0.04 },
    { kind: 'circle', cx: 0.57, cy: 0.23, r: 0.04 },
    { kind: 'circle', cx: 0.80, cy: 0.29, r: 0.04 },
    { kind: 'rect', x1: 0.35, y1: 0.55, x2: 0.65, y2: 0.87 },
    { kind: 'rect', x1: 0.23, y1: 0.87, x2: 0.77, y2: 0.97 },
  ],
  k: [
    { kind: 'rect', x1: 0.46, y1: 0.18, x2: 0.54, y2: 0.45 },
    { kind: 'rect', x1: 0.35, y1: 0.28, x2: 0.65, y2: 0.36 },
    { kind: 'rect', x1: 0.31, y1: 0.45, x2: 0.69, y2: 0.58 },
    { kind: 'poly', points: [[0.35, 0.55], [0.65, 0.55], [0.72, 0.87], [0.28, 0.87]] },
    { kind: 'rect', x1: 0.23, y1: 0.87, x2: 0.77, y2: 0.97 },
  ],
};

function fillRect(data, width, height, x, y, w, h, rgb) {
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(width, x + w), y1 = Math.min(height, y + h);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const i = (py * width + px) * 4;
      data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255;
    }
  }
}

function insidePrimitive(u, v, p) {
  if (p.kind === 'rect') return u >= p.x1 && u <= p.x2 && v >= p.y1 && v <= p.y2;
  if (p.kind === 'circle') {
    const dx = u - p.cx, dy = v - p.cy;
    return dx * dx + dy * dy <= p.r * p.r;
  }
  if (p.kind === 'ellipse') {
    const dx = (u - p.cx) / p.rx, dy = (v - p.cy) / p.ry;
    return dx * dx + dy * dy <= 1;
  }
  let inside = false;
  for (let i = 0, j = p.points.length - 1; i < p.points.length; j = i++) {
    const [xi, yi] = p.points[i];
    const [xj, yj] = p.points[j];
    if (((yi > v) !== (yj > v)) && u < (xj - xi) * (v - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function dilate(mask, size, radius) {
  if (radius <= 0) return mask.slice();
  const horizontal = new Uint8Array(size * size);
  const prefix = new Uint32Array(size + 1);
  for (let y = 0; y < size; y++) {
    let sum = 0;
    for (let x = 0; x < size; x++) { sum += mask[y * size + x]; prefix[x + 1] = sum; }
    for (let x = 0; x < size; x++) {
      const lo = Math.max(0, x - radius), hi = Math.min(size - 1, x + radius);
      horizontal[y * size + x] = prefix[hi + 1] - prefix[lo] > 0 ? 1 : 0;
    }
  }
  const out = new Uint8Array(size * size);
  for (let x = 0; x < size; x++) {
    let sum = 0;
    for (let y = 0; y < size; y++) { sum += horizontal[y * size + x]; prefix[y + 1] = sum; }
    for (let y = 0; y < size; y++) {
      const lo = Math.max(0, y - radius), hi = Math.min(size - 1, y + radius);
      out[y * size + x] = prefix[hi + 1] - prefix[lo] > 0 ? 1 : 0;
    }
  }
  return out;
}

function drawPiece(data, imageWidth, imageHeight, x0, y0, squareSize, type, color, style) {
  const shape = SHAPES[type];
  if (!shape) throw new Error('Unknown piece type: ' + type);
  const fill = color === 'w' ? style.whiteFill : style.blackFill;
  const line = color === 'w' ? style.whiteOutline : style.blackOutline;
  const supersample = 3;
  const size = squareSize * supersample;
  const inside = new Uint8Array(size * size);
  for (let py = 0; py < size; py++) {
    const v = (py + 0.5) / size;
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      for (const p of shape) {
        if (insidePrimitive(u, v, p)) { inside[py * size + px] = 1; break; }
      }
    }
  }
  const radius = Math.max(1, Math.round(style.stroke * squareSize * supersample));
  const dilated = dilate(inside, size, radius);
  const outline = new Uint8Array(size * size);
  for (let i = 0; i < inside.length; i++) outline[i] = dilated[i] && !inside[i] ? 1 : 0;
  const samples = supersample * supersample;
  for (let py = 0; py < squareSize; py++) {
    for (let px = 0; px < squareSize; px++) {
      let fillCount = 0, outlineCount = 0;
      for (let sy = 0; sy < supersample; sy++) {
        for (let sx = 0; sx < supersample; sx++) {
          const index = (py * supersample + sy) * size + px * supersample + sx;
          fillCount += inside[index];
          outlineCount += outline[index];
        }
      }
      if (fillCount === 0 && outlineCount === 0) continue;
      const gx = x0 + px, gy = y0 + py;
      if (gx < 0 || gy < 0 || gx >= imageWidth || gy >= imageHeight) continue;
      const i = (gy * imageWidth + gx) * 4;
      const coverage = (fillCount + outlineCount) / samples;
      const fillShare = fillCount / samples, outlineShare = outlineCount / samples;
      for (let c = 0; c < 3; c++) {
        data[i + c] = Math.round(data[i + c] * (1 - coverage) + fill[c] * fillShare + line[c] * outlineShare);
      }
    }
  }
}

export function renderBoardRgba(game, {
  orientation = 'w', squareSize = 56, marginX = 64, marginY = 64,
  theme = 'brown', style = 'classic', gridLines = true, borderWidth = 4,
  pageColor = [31, 34, 42],
} = {}) {
  if (orientation !== 'w' && orientation !== 'b') throw new Error('orientation must be w or b');
  if (!Number.isInteger(squareSize) || squareSize < 24 || squareSize > 256)
    throw new Error('squareSize must be an integer in 24..256');
  if (!Number.isInteger(marginX) || !Number.isInteger(marginY) || marginX < 0 || marginY < 0)
    throw new Error('Invalid margin');
  const themeValue = typeof theme === 'string' ? THEMES[theme] : theme;
  const styleValue = typeof style === 'string' ? STYLES[style] : style;
  if (!themeValue || !styleValue) throw new Error('Unknown theme or piece style');
  const boardPixels = squareSize * 8;
  const width = boardPixels + marginX * 2;
  const height = boardPixels + marginY * 2;
  const boardX = marginX, boardY = marginY;
  if (width > 4000 || height > 4000) throw new Error('Synthetic image is too large');
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = pageColor[0]; data[i * 4 + 1] = pageColor[1]; data[i * 4 + 2] = pageColor[2]; data[i * 4 + 3] = 255;
  }
  if (borderWidth > 0) {
    fillRect(data, width, height, boardX - borderWidth, boardY - borderWidth,
      boardPixels + borderWidth * 2, boardPixels + borderWidth * 2, themeValue.border);
  }
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const color = ((row + col) & 1) === 0 ? themeValue.light : themeValue.dark;
      fillRect(data, width, height, boardX + col * squareSize, boardY + row * squareSize,
        squareSize, squareSize, color);
    }
  }
  if (gridLines) {
    for (let k = 1; k < 8; k++) {
      fillRect(data, width, height, boardX + k * squareSize - 1, boardY, 1, boardPixels, themeValue.grid);
      fillRect(data, width, height, boardX, boardY + k * squareSize - 1, boardPixels, 1, themeValue.grid);
    }
  }
  const board = game.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (!piece) continue;
      const displayRow = orientation === 'w' ? row : 7 - row;
      const displayCol = orientation === 'w' ? col : 7 - col;
      drawPiece(data, width, height,
        boardX + displayCol * squareSize, boardY + displayRow * squareSize, squareSize,
        piece.type, piece.color, styleValue);
    }
  }
  return {
    width, height, data,
    board: { x: boardX, y: boardY, squareSize, width: boardPixels, height: boardPixels },
    orientation,
    placement: game.fen().split(' ')[0],
  };
}

export function renderBoardPng(game, options = {}) {
  const image = renderBoardRgba(game, options);
  return { ...image, png: encodePngRgba(image.width, image.height, image.data, { filterType: options.filterType ?? 0 }) };
}

export { STYLES as PIECE_STYLES, THEMES as BOARD_THEMES };
