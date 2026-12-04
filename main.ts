// News Image Generator for December 4, 2026
// Generates a professional newspaper-style front page summarizing world news
// Node 22, standard library only

import { writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// ============================================================================
// PNG ENCODER (minimal, standard library only)
// ============================================================================

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  for (const byte of data) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function writeChunk(buf: Uint8Array, type: string, data: Uint8Array): void {
  const len = data.length;
  buf[0] = (len >>> 24) & 0xff;
  buf[1] = (len >>> 16) & 0xff;
  buf[2] = (len >>> 8) & 0xff;
  buf[3] = len & 0xff;
  buf[4] = type.charCodeAt(0);
  buf[5] = type.charCodeAt(1);
  buf[6] = type.charCodeAt(2);
  buf[7] = type.charCodeAt(3);
  buf.set(data, 8);
  const crc = crc32(buf.subarray(4, 8 + len));
  buf[8 + len] = (crc >>> 24) & 0xff;
  buf[9 + len] = (crc >>> 16) & 0xff;
  buf[10 + len] = (crc >>> 8) & 0xff;
  buf[11 + len] = crc & 0xff;
}

function createPNG(width: number, height: number, pixels: Uint8Array): Uint8Array {
  // PNG signature
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // IHDR chunk
  const ihdrData = new Uint8Array(13);
  const dv = new DataView(ihdrData.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdrData[8] = 8;  // bit depth
  ihdrData[9] = 2;  // color type: truecolor
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  // IDAT chunk - compress with zlib (deflate)
  // We'll use raw deflate with no compression (store mode) for simplicity
  const stride = width * 3;
  const rawData = new Uint8Array((stride + 1) * height);
  let idx = 0;
  for (let y = 0; y < height; y++) {
    rawData[idx++] = 0; // filter type: none
    rawData.set(pixels.subarray(y * stride, y * stride + stride), idx);
    idx += stride;
  }

  // Deflate with no compression (store mode)
  const blockSize = 65535;
  const blocks: Uint8Array[] = [];
  let remaining = rawData.length;
  let pos = 0;
  while (remaining > 0) {
    const chunk = Math.min(remaining, blockSize);
    const block = new Uint8Array(5 + chunk);
    block[0] = remaining <= blockSize ? 1 : 0; // BFINAL
    block[1] = chunk & 0xff;
    block[2] = (chunk >>> 8) & 0xff;
    block[3] = (~chunk) & 0xff;
    block[4] = ((~chunk) >>> 8) & 0xff;
    block.set(rawData.subarray(pos, pos + chunk), 5);
    blocks.push(block);
    pos += chunk;
    remaining -= chunk;
  }

  // Add zlib header (2 bytes) and Adler-32 (4 bytes)
  const zlibHeader = new Uint8Array([0x78, 0x9c]); // default compression
  let adler = 1;
  for (const b of rawData) {
    adler = (adler + b) % 65521;
  }
  const adler32 = new Uint8Array([
    (adler >>> 24) & 0xff,
    (adler >>> 16) & 0xff,
    (adler >>> 8) & 0xff,
    adler & 0xff
  ]);

  const compressedData = new Uint8Array(zlibHeader.length + blocks.reduce((a, b) => a + b.length, 0) + adler32.length);
  compressedData.set(zlibHeader, 0);
  let offset = zlibHeader.length;
  for (const block of blocks) {
    compressedData.set(block, offset);
    offset += block.length;
  }
  compressedData.set(adler32, offset);

  // IEND chunk
  const iendData = new Uint8Array(0);

  // Assemble PNG
  const ihdrChunk = new Uint8Array(12 + 13 + 4);
  writeChunk(ihdrChunk, 'IHDR', ihdrData);

  const idatChunk = new Uint8Array(12 + compressedData.length + 4);
  writeChunk(idatChunk, 'IDAT', compressedData);

  const iendChunk = new Uint8Array(12 + 0 + 4);
  writeChunk(iendChunk, 'IEND', iendData);

  const png = new Uint8Array(signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  png.set(signature, 0);
  png.set(ihdrChunk, signature.length);
  png.set(idatChunk, signature.length + ihdrChunk.length);
  png.set(iendChunk, signature.length + ihdrChunk.length + idatChunk.length);

  return png;
}

// ============================================================================
// BITMAP RENDERER
// ============================================================================

class Bitmap {
  width: number;
  height: number;
  data: Uint8Array; // RGB, 3 bytes per pixel

  constructor(width: number, height: number, bgColor = 0xffffff) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    this.fill(bgColor);
  }

  fill(color: number): void {
    const r = (color >> 16) & 0xff;
    const g = (color >> 8) & 0xff;
    const b = color & 0xff;
    for (let i = 0; i < this.data.length; i += 3) {
      this.data[i] = r;
      this.data[i + 1] = g;
      this.data[i + 2] = b;
    }
  }

  setPixel(x: number, y: number, color: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    const idx = (y * this.width + x) * 3;
    this.data[idx] = (color >> 16) & 0xff;
    this.data[idx + 1] = (color >> 8) & 0xff;
    this.data[idx + 2] = color & 0xff;
  }

  fillRect(x: number, y: number, w: number, h: number, color: number): void {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.setPixel(x + dx, y + dy, color);
      }
    }
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, color: number): void {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0, y = y0;
    while (true) {
      this.setPixel(x, y, color);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
  }

  drawRect(x: number, y: number, w: number, h: number, color: number): void {
    this.drawLine(x, y, x + w - 1, y, color);
    this.drawLine(x, y + h - 1, x + w - 1, y + h - 1, color);
    this.drawLine(x, y, x, y + h - 1, color);
    this.drawLine(x + w - 1, y, x + w - 1, y + h - 1, color);
  }
}

// ============================================================================
// SIMPLE FONT RENDERING (5x7 pixel font)
// ============================================================================

const FONT_5x7: Record<string, number[]> = {
  ' ': [0,0,0,0,0],
  '!': [0x0e,0x0e,0x0e,0x00,0x0e],
  '"': [0x0a,0x0a,0x00,0x00,0x00],
  '#': [0x0a,0x1f,0x0a,0x1f,0x0a],
  '$': [0x04,0x0f,0x14,0x0f,0x04],
  '%': [0x18,0x19,0x02,0x13,0x13],
  '&': [0x0c,0x12,0x14,0x08,0x16],
  "'": [0x0c,0x0c,0x00,0x00,0x00],
  '(': [0x02,0x04,0x04,0x04,0x02],
  ')': [0x08,0x04,0x04,0x04,0x08],
  '*': [0x00,0x04,0x15,0x04,0x00],
  '+': [0x00,0x04,0x0e,0x04,0x00],
  ',': [0x00,0x00,0x00,0x0c,0x0c],
  '-': [0x00,0x00,0x0e,0x00,0x00],
  '.': [0x00,0x00,0x00,0x00,0x0e],
  '/': [0x00,0x02,0x04,0x08,0x10],
  '0': [0x0e,0x11,0x13,0x19,0x0e],
  '1': [0x04,0x0c,0x04,0x04,0x0e],
  '2': [0x0e,0x11,0x02,0x04,0x1f],
  '3': [0x0e,0x11,0x06,0x11,0x0e],
  '4': [0x02,0x06,0x0a,0x1f,0x02],
  '5': [0x1f,0x10,0x0e,0x01,0x1e],
  '6': [0x06,0x08,0x1c,0x12,0x0c],
  '7': [0x1f,0x01,0x02,0x04,0x04],
  '8': [0x0e,0x11,0x0e,0x11,0x0e],
  '9': [0x0e,0x11,0x0f,0x01,0x0e],
  ':': [0x00,0x0c,0x00,0x0c,0x00],
  ';': [0x00,0x0c,0x00,0x0c,0x0c],
  '<': [0x00,0x04,0x0a,0x11,0x00],
  '=': [0x00,0x0e,0x00,0x0e,0x00],
  '>': [0x00,0x11,0x0a,0x04,0x00],
  '?': [0x0e,0x11,0x02,0x04,0x00],
  '@': [0x0e,0x11,0x1f,0x11,0x11],
  'A': [0x0e,0x11,0x1f,0x11,0x11],
  'B': [0x1c,0x12,0x1c,0x12,0x1c],
  'C': [0x0e,0x10,0x10,0x10,0x0e],
  'D': [0x1c,0x12,0x12,0x12,0x1c],
  'E': [0x1f,0x10,0x1c,0x10,0x1f],
  'F': [0x1f,0x10,0x1c,0x10,0x10],
  'G': [0x0e,0x10,0x17,0x11,0x0e],
  'H': [0x11,0x11,0x1f,0x11,0x11],
  'I': [0x1f,0x04,0x04,0x04,0x1f],
  'J': [0x1f,0x02,0x02,0x12,0x0c],
  'K': [0x11,0x12,0x1c,0x12,0x11],
  'L': [0x10,0x10,0x10,0x10,0x1f],
  'M': [0x11,0x1b,0x15,0x11,0x11],
  'N': [0x11,0x19,0x15,0x13,0x11],
  'O': [0x0e,0x11,0x11,0x11,0x0e],
  'P': [0x1c,0x12,0x1c,0x10,0x10],
  'Q': [0x0e,0x11,0x11,0x15,0x0e],
  'R': [0x1c,0x12,0x1c,0x12,0x11],
  'S': [0x0e,0x10,0x0e,0x01,0x1e],
  'T': [0x1f,0x04,0x04,0x04,0x04],
  'U': [0x11,0x11,0x11,0x11,0x0e],
  'V': [0x11,0x11,0x11,0x0a,0x04],
  'W': [0x11,0x11,0x15,0x15,0x0a],
  'X': [0x11,0x0a,0x04,0x0a,0x11],
  'Y': [0x11,0x0a,0x04,0x04,0x04],
  'Z': [0x1f,0x01,0x02,0x04,0x1f],
  '[': [0x0e,0x08,0x08,0x08,0x0e],
  '\\': [0x11,0x0a,0x04,0x0a,0x11],
  ']': [0x0e,0x02,0x02,0x02,0x0e],
  '^': [0x04,0x0a,0x11,0x00,0x00],
  '_': [0x00,0x00,0x00,0x00,0x1f],
  '`': [0x04,0x02,0x00,0x00,0x00],
  'a': [0x00,0x00,0x0e,0x11,0x0f],
  'b': [0x10,0x10,0x1c,0x12,0x1c],
  'c': [0x00,0x00,0x0e,0x10,0x0e],
  'd': [0x01,0x01,0x0d,0x13,0x0f],
  'e': [0x00,0x00,0x0e,0x1f,0x0e],
  'f': [0x06,0x08,0x1c,0x08,0x08],
  'g': [0x00,0x0e,0x11,0x0f,0x01],
  'h': [0x10,0x10,0x1c,0x12,0x12],
  'i': [0x04,0x00,0x0c,0x04,0x0e],
  'j': [0x02,0x00,0x06,0x02,0x0c],
  'k': [0x10,0x10,0x12,0x14,0x11],
  'l': [0x0c,0x04,0x04,0x04,0x0e],
  'm': [0x00,0x00,0x1a,0x16,0x16],
  'n': [0x00,0x00,0x1c,0x12,0x12],
  'o': [0x00,0x00,0x0e,0x11,0x0e],
  'p': [0x00,0x00,0x1c,0x12,0x1c],
  'q': [0x00,0x00,0x0d,0x13,0x0f],
  'r': [0x00,0x00,0x1c,0x10,0x10],
  's': [0x00,0x00,0x0e,0x10,0x0e],
  't': [0x08,0x08,0x1c,0x08,0x06],
  'u': [0x00,0x00,0x11,0x11,0x0e],
  'v': [0x00,0x00,0x11,0x0a,0x04],
  'w': [0x00,0x00,0x11,0x15,0x0a],
  'x': [0x00,0x00,0x11,0x0a,0x11],
  'y': [0x00,0x00,0x11,0x0f,0x01],
  'z': [0x00,0x00,0x1f,0x02,0x1f],
  '{': [0x02,0x04,0x08,0x04,0x02],
  '|': [0x04,0x04,0x04,0x04,0x04],
  '}': [0x08,0x04,0x02,0x04,0x08],
  '~': [0x00,0x00,0x0a,0x04,0x08],
};

function drawChar(bmp: Bitmap, ch: string, x: number, y: number, color: number, scale = 1): void {
  const pattern = FONT_5x7[ch.toUpperCase()] || FONT_5x7['?'];
  for (let cy = 0; cy < 7; cy++) {
    const row = pattern[cy];
    for (let cx = 0; cx < 5; cx++) {
      if (row & (1 << (4 - cx))) {
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            bmp.setPixel(x + cx * scale + sx, y + cy * scale + sy, color);
          }
        }
      }
    }
  }
}

function drawText(bmp: Bitmap, text: string, x: number, y: number, color: number, scale = 1): number {
  let cx = x;
  for (const ch of text) {
    if (ch === '\n') {
      cx = x;
      y += 7 * scale + 2;
      continue;
    }
    drawChar(bmp, ch, cx, y, color, scale);
    cx += (5 + 1) * scale;
  }
  return cx;
}

function drawTextWrapped(bmp: Bitmap, text: string, x: number, y: number, maxWidth: number, color: number, scale = 1): number {
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const testLine = line + (line ? ' ' : '') + word;
    const testWidth = testLine.length * 6 * scale;
    if (testWidth > maxWidth && line) {
      drawText(bmp, line, x, cy, color, scale);
      cy += 7 * scale + 2;
      line = word;
    } else {
      line = testLine;
    }
  }
  if (line) {
    drawText(bmp, line, x, cy, color, scale);
    cy += 7 * scale + 2;
  }
  return cy;
}

// ============================================================================
// ICON/GRAPHIC PRIMITIVES
// ============================================================================

function drawGlobe(bmp: Bitmap, cx: number, cy: number, radius: number, color: number): void {
  // Circle outline
  for (let angle = 0; angle < Math.PI * 2; angle += 0.1) {
    const x = Math.round(cx + radius * Math.cos(angle));
    const y = Math.round(cy + radius * Math.sin(angle));
    bmp.setPixel(x, y, color);
  }
  // Meridians
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI) / 3;
    for (let t = -1; t <= 1; t += 0.05) {
      const x = Math.round(cx + radius * t * Math.cos(angle));
      const y = Math.round(cy + radius * t * Math.sin(angle) * 0.5);
      bmp.setPixel(x, y, color);
    }
  }
  // Equator
  for (let t = -1; t <= 1; t += 0.05) {
    const x = Math.round(cx + radius * t);
    const y = cy;
    bmp.setPixel(x, y, color);
  }
}

function drawChart(bmp: Bitmap, x: number, y: number, w: number, h: number, values: number[], color: number): void {
  const maxV = Math.max(...values);
  const minV = Math.min(...values);
  const range = maxV - minV || 1;
  const stepX = w / (values.length - 1);
  bmp.drawRect(x, y, w, h, 0xcccccc);
  for (let i = 0; i < values.length - 1; i++) {
    const x0 = Math.round(x + i * stepX);
    const y0 = Math.round(y + h - (values[i] - minV) / range * h);
    const x1 = Math.round(x + (i + 1) * stepX);
    const y1 = Math.round(y + h - (values[i + 1] - minV) / range * h);
    bmp.drawLine(x0, y0, x1, y1, color);
  }
}

function drawBarChart(bmp: Bitmap, x: number, y: number, w: number, h: number, labels: string[], values: number[], color: number): void {
  const maxV = Math.max(...values);
  const barW = Math.floor(w / labels.length * 0.7);
  const gap = Math.floor(w / labels.length * 0.3);
  for (let i = 0; i < labels.length; i++) {
    const bx = x + i * (barW + gap);
    const bh = Math.floor((values[i] / maxV) * (h - 12));
    const by = y + h - 12 - bh;
    bmp.fillRect(bx, by, barW, bh, color);
    // Label
    drawText(bmp, labels[i].substring(0, 3), bx, y + h - 10, 0x333333, 1);
  }
  // Axis
  bmp.drawLine(x, y + h - 12, x + w, y + h - 12, 0x999999);
}

// ============================================================================
// MAIN IMAGE GENERATION
// ============================================================================

const WIDTH = 512;
const HEIGHT = 680;

function generateNewsImage(): Uint8Array {
  const bmp = new Bitmap(WIDTH, HEIGHT, 0xfafafa);
  const BLACK = 0x1a1a1a;
  const DARK_GRAY = 0x333333;
  const MEDIUM_GRAY = 0x666666;
  const LIGHT_GRAY = 0xcccccc;
  const ACCENT_RED = 0xc0392b;
  const ACCENT_BLUE = 0x2980b9;
  const ACCENT_GREEN = 0x27ae60;
  const ACCENT_GOLD = 0xf39c12;
  const WHITE = 0xffffff;
  const NEWSPRINT = 0xfdf6e3;

  // Background - subtle newsprint texture
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if ((x + y * 7) % 17 === 0) {
        bmp.setPixel(x, y, 0xf5ebe0);
      }
    }
  }

  let y = 10;

  // ========== MASTHEAD ==========
  bmp.fillRect(0, y, WIDTH, 60, BLACK);

  // Decorative line
  bmp.fillRect(0, y + 60, WIDTH, 3, ACCENT_RED);

  // Newspaper name
  drawText(bmp, 'THE DAILY GLOBE', 40, y + 10, WHITE, 3);

  // Date
  drawText(bmp, 'FRIDAY, DECEMBER 4, 2026', 40, y + 38, ACCENT_GOLD, 1.5);

  // Edition info
  drawText(bmp, 'VOL. CXII  NO. 338', 600, y + 10, 0xaaaaaa, 1);
  drawText(bmp, '$2.50  |  48 PAGES', 600, y + 22, 0xaaaaaa, 1);

  y += 70;

  // ========== MAIN HEADLINE BAR ==========
  bmp.fillRect(20, y, WIDTH - 40, 3, ACCENT_RED);
  y += 8;

  // Main headline
  drawText(bmp, 'GLOBAL CLIMATE ACCORD REACHED AT COP31; AI REGULATION FRAMEWORK ADOPTED BY G20',
    30, y, BLACK, 2);
  y += 28;

  drawText(bmp, 'Breakthrough deal commits 195 nations to 1.5C pathway; tech giants face first binding rules',
    30, y, DARK_GRAY, 1.2);
  y += 22;

  // Divider
  bmp.drawLine(30, y, WIDTH - 30, y, LIGHT_GRAY);
  y += 10;

  // ========== WORLD SECTION ==========
  drawText(bmp, 'WORLD', 30, y, ACCENT_BLUE, 2);
  y += 22;

  // Story 1: COP31
  drawText(bmp, 'COP31 Climate Summit Finalizes Historic Agreement', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'After two weeks of intense negotiations in Belem, Brazil, 195 countries adopted the "Belem Pact," committing to peak global emissions by 2025 and achieve net-zero by 2050. The deal includes a $500B annual climate finance mechanism for developing nations and a first-ever fossil fuel phase-out timeline. UN Secretary-General called it "the last, best chance for 1.5C."',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 60;

  // Story 2: G20 AI Regulation
  drawText(bmp, 'G20 Leaders Adopt First Binding AI Governance Framework', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'Meeting in Rio de Janeiro, G20 nations agreed on the "Rio AI Accord" establishing mandatory safety testing for frontier models, compute thresholds requiring government notification, and an international registry for AI systems above 10^25 FLOPs. The framework creates a new OECD-based oversight body with sanction powers. China and US signed despite tensions.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 60;

  // Story 3: Middle East
  drawText(bmp, 'Ceasefire Takes Hold in Gaza as Hostage Releases Resume', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'A Qatari-Egyptian mediated truce entered its third day with 12 more hostages freed in exchange for 36 Palestinian prisoners. Aid trucks crossed at 4x the pre-war rate. Both sides accused the other of violations but the core agreement holds. US envoy heads to region for "phase two" talks on permanent cessation.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  // Mini chart: Global temperature anomaly
  drawText(bmp, 'Global Temperature Anomaly (°C vs 1850-1900)', 30, y, MEDIUM_GRAY, 1);
  y += 14;
  drawChart(bmp, 30, y, 350, 80, [0.92, 0.98, 1.05, 1.12, 1.18, 1.25, 1.31, 1.37, 1.43, 1.45], ACCENT_RED);
  y += 90;

  // ========== TECHNOLOGY SECTION ==========
  drawText(bmp, 'TECHNOLOGY', 30, y, ACCENT_GREEN, 2);
  y += 22;

  drawText(bmp, 'OpenAI Unveils GPT-5o: "Omni-Reasoning" Model Matches Human Experts', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'OpenAI released GPT-5o, claiming PhD-level performance across math, coding, and scientific reasoning benchmarks. The model introduces "chain-of-verification" reducing hallucinations by 73%. Available via API at $15/1M tokens. Competitors Anthropic and Google expected to respond within weeks. Safety researchers call capabilities "genuinely surprising."',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  drawText(bmp, 'Quantum Breakthrough: IBM Demonstrates 1,121-Qubit Processor with Error Correction', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'IBM\'s "Condor II" chip achieves logical error rate below 10^-6 using surface code correction, crossing the threshold for practical quantum advantage. First commercial applications target materials science and drug discovery. Stock surged 12%. Rivals Google, IonQ, and PsiQuantum racing to match.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  drawText(bmp, 'EU Fines Meta €1.2B for DMA Violations; Threads Interoperability Ordered', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'European Commission ruled Meta\'s "pay or consent" model illegal under Digital Markets Act. Meta must offer ad-free tier without data tracking and open Threads API to rival fediverse platforms within 60 days. Meta calls ruling "fundamentally flawed" and will appeal. Could reshape social media business models globally.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  // Bar chart: AI compute scaling
  drawText(bmp, 'Frontier Model Training Compute (FLOPs, log scale)', 30, y, MEDIUM_GRAY, 1);
  y += 14;
  drawBarChart(bmp, 30, y, 350, 100, ['GPT-3', 'GPT-4', 'Claude 3', 'Gemini 1.5', 'GPT-5o'], [1e24, 2e25, 5e25, 8e25, 1.2e26], ACCENT_BLUE);
  y += 110;

  // ========== BUSINESS SECTION ==========
  drawText(bmp, 'BUSINESS', 30, y, ACCENT_GOLD, 2);
  y += 22;

  drawText(bmp, 'Fed Holds Rates at 4.75%; Signals Two Cuts in 2027', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'Federal Reserve kept benchmark rate unchanged for fourth straight meeting. Chair Powell cited "persistent but moderating" inflation at 2.8% and strong labor market. Dot plot shows median expectation of two 25bp cuts next year. Markets rallied; S&P 500 hit new all-time high. ECB and BoE expected to follow similar path.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  drawText(bmp, 'Tesla Unveils $25K "Model Q" Compact EV; Production Starts H1 2027', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'Musk revealed long-awaited affordable model at Austin gigafactory. Uses next-gen 4680 cells and unboxed manufacturing cutting costs 40%. 250-mile range, 0-60 in 5.8s. 2M pre-orders in 24 hours. Legacy automakers scramble: Ford, VW, BYD accelerate low-cost EV plans. TSLA +8% after hours.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  drawText(bmp, 'Oil Prices Slide Below $70 as OPEC+ Delays Output Hike', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'Brent crude fell to $68.50 after OPEC+ pushed planned January production increase to April. Saudi Arabia cites "demand uncertainty" from China slowdown and EV adoption. US production at record 13.3M bpd. Energy stocks drag S&P sector down 3.2% on week.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  // Mini chart: Market indices
  drawText(bmp, 'Weekly Market Performance', 30, y, MEDIUM_GRAY, 1);
  y += 14;
  drawBarChart(bmp, 30, y, 350, 80, ['S&P 500', 'NASDAQ', 'DOW', 'FTSE', 'NIKKEI'], [2.1, 3.4, 1.8, 0.9, 1.2], ACCENT_GREEN);
  y += 90;

  // ========== SCIENCE SECTION ==========
  drawText(bmp, 'SCIENCE', 30, y, 0x8e44ad, 2);
  y += 22;

  drawText(bmp, 'James Webb Detects Potential Biosignatures on Exoplanet K2-18b', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'JWST NIRISS observations reveal dimethyl sulfide (DMS) in atmosphere of habitable-zone super-Earth 124 light-years away. On Earth, DMS is produced only by marine phytoplankton. Researchers urge caution: "Not a detection of life, but the strongest hint yet." Follow-up observations scheduled for 2027.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  drawText(bmp, 'CRISPR Gene Therapy Approved for Sickle Cell in UK, EU', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'MHRA and EMA authorized Casgevy (exagamglogene autotemcel) for patients 12+. One-time treatment edits bone marrow stem cells to produce fetal hemoglobin. Trial showed 97% freedom from vaso-occlusive crises. Cost: £1.65M/€1.9M per patient. NHS negotiating access; US FDA decision expected January.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 55;

  // Globe icon
  drawGlobe(bmp, WIDTH - 80, y - 80, 30, ACCENT_BLUE);

  // ========== SPORTS SECTION ==========
  drawText(bmp, 'SPORTS', 30, y, 0xe67e22, 2);
  y += 22;

  drawText(bmp, 'World Cup 2026 Qualifiers: Brazil, Argentina, France Secure Spots', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'CONMEBOL: Brazil beat Uruguay 2-0, Argentina drew 1-1 with Colombia. UEFA: France topped group with 3-0 win over Netherlands. Africa: Morocco, Senegal, Egypt qualify. 48-team expanded format means record 8 AFC slots. Tournament kicks off June 11 in Mexico City.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 50;

  drawText(bmp, 'NBA: Celtics Win 18th Title, Top Lakers in Finals Rematch', 30, y, BLACK, 1.3);
  y += 18;
  drawTextWrapped(bmp,
    'Boston defeated LA 4-2 in series capped by Tatum\'s 38-point Game 6. First championship since 2008. Tatum named Finals MVP. Lakers\' LeBron James, 41, hints at retirement decision "in coming weeks." Ratings up 15% from last year.',
    30, y, WIDTH - 60, DARK_GRAY, 1);
  y += 50;

  // ========== BOTTOM BAR ==========
  y = HEIGHT - 50;
  bmp.drawLine(20, y, WIDTH - 20, y, LIGHT_GRAY);
  y += 8;
  drawText(bmp, 'THE DAILY GLOBE  |  december 4, 2026  |  www.dailyglobe.example  |  continued on page A3', 30, y, MEDIUM_GRAY, 1);

  // Page number
  drawText(bmp, 'A1', WIDTH - 50, y, MEDIUM_GRAY, 1);

  // Weather widget (top right)
  bmp.fillRect(WIDTH - 200, 10, 180, 50, 0xe8f4fd);
  bmp.drawRect(WIDTH - 200, 10, 180, 50, ACCENT_BLUE);
  drawText(bmp, 'WEATHER', WIDTH - 190, 16, ACCENT_BLUE, 1);
  drawText(bmp, 'Belem: 28C / Rain', WIDTH - 190, 28, DARK_GRAY, 1);
  drawText(bmp, 'Rio: 31C / Sunny', WIDTH - 190, 38, DARK_GRAY, 1);
  drawText(bmp, 'NYC: 8C / Cloudy', WIDTH - 190, 48, DARK_GRAY, 1);

  // Convert to PNG
  return createPNG(WIDTH, HEIGHT, bmp.data);
}

// ============================================================================
// ENTRY POINT
// ============================================================================

function main(): void {
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const outputPath = join(outputDir, 'entry.png');

  const pngData = generateNewsImage();

  // Verify size
  if (pngData.length > 1048576) {
    console.error(`Warning: PNG is ${pngData.length} bytes (max 1048576)`);
  }

  writeFileSync(outputPath, pngData);
  console.log(`Written ${pngData.length} bytes to ${outputPath}`);

  // Gate checks
  const stats = statSync(outputPath);
  console.log(`File size: ${stats.size} bytes`);
  console.log(`Dimensions: ${WIDTH}x${HEIGHT}`);
}

main();