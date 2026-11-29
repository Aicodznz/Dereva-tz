import zlib from 'zlib';
import QRCode from 'qrcode';

// Minimal crisp 5x7 uppercase/ASCII bitmap glyphs for server-rendered PNG receipts
const GLYPHS_5X7: Record<string, string[]> = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '00000', '00110', '00100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '/': ['00001', '00010', '00100', '00100', '01000', '10000', '00000'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '#': ['01010', '11111', '01010', '01010', '11111', '01010', '00000'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '>': ['10000', '01000', '00100', '00010', '00100', '01000', '10000'],
  '*': ['00000', '10101', '01110', '11111', '01110', '10101', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, pixels: Uint8Array): Buffer {
  const rowStride = width * 4 + 1;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0; // filter None
    const srcOffset = y * width * 4;
    raw.set(pixels.subarray(srcOffset, srcOffset + width * 4), rowOffset + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0))]);
}

type Rgb = [number, number, number];

function fillRect(pixels: Uint8Array, W: number, H: number, x: number, y: number, w: number, h: number, c: Rgb) {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.floor(x + w));
  const y1 = Math.min(H, Math.floor(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const idx = (py * W + px) * 4;
      pixels[idx] = c[0];
      pixels[idx + 1] = c[1];
      pixels[idx + 2] = c[2];
      pixels[idx + 3] = 255;
    }
  }
}

function fillRoundedRect(
  pixels: Uint8Array,
  W: number,
  H: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  c: Rgb
) {
  const rad = Math.min(r, w / 2, h / 2);
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.floor(x + w));
  const y1 = Math.min(H, Math.floor(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const dx = px < x + rad ? x + rad - px : px >= x + w - rad ? px - (x + w - rad - 1) : 0;
      const dy = py < y + rad ? y + rad - py : py >= y + h - rad ? py - (y + h - rad - 1) : 0;
      if (dx * dx + dy * dy <= rad * rad) {
        const idx = (py * W + px) * 4;
        pixels[idx] = c[0];
        pixels[idx + 1] = c[1];
        pixels[idx + 2] = c[2];
        pixels[idx + 3] = 255;
      }
    }
  }
}

function drawBitmapText(
  pixels: Uint8Array,
  W: number,
  H: number,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: Rgb,
  maxChars = 40
) {
  const clean = String(text || '')
    .toUpperCase()
    .replace(/[^\x20-\x7E]/g, ' ')
    .slice(0, maxChars);
  let cx = Math.floor(x);
  for (const ch of clean) {
    const glyph = GLYPHS_5X7[ch] || GLYPHS_5X7[' '];
    for (let row = 0; row < 7; row++) {
      const line = glyph[row];
      for (let col = 0; col < 5; col++) {
        if (line[col] === '1') {
          fillRect(pixels, W, H, cx + col * scale, y + row * scale, scale, scale, color);
        }
      }
    }
    cx += 6 * scale;
  }
}

export interface PapoPayVisualReceiptParams {
  refCode: string;
  title: string;
  amountTzs: number;
  feeTzs?: number;
  recipientLabel: string;
  senderLabel?: string;
  methodLabel?: string;
  verifyUrl: string;
  token?: string | null;
  statusText?: string;
  timestampIso?: string;
}

export async function renderPapoPayVisualReceiptPngBuffer(
  params: PapoPayVisualReceiptParams
): Promise<Buffer> {
  const W = 720;
  const H = 400;
  const pixels = new Uint8Array(W * H * 4);

  // Outer studio off-white background
  fillRect(pixels, W, H, 0, 0, W, H, [242, 246, 244]);
  // Inner crisp receipt card
  fillRoundedRect(pixels, W, H, 18, 16, W - 36, H - 32, 18, [255, 255, 255]);
  // Deep WhatsApp Emerald header banner
  fillRoundedRect(pixels, W, H, 18, 16, W - 36, 86, 18, [0, 128, 105]);
  fillRect(pixels, W, H, 18, 66, W - 36, 36, [0, 128, 105]);

  // Header brand + PAID status chip
  drawBitmapText(pixels, W, H, 'PAPOPAY E-RECEIPT', 42, 38, 3, [255, 255, 255], 24);
  drawBitmapText(pixels, W, H, `REF #${params.refCode}`, 42, 68, 2, [209, 250, 229], 28);

  const statusTag = (params.statusText || 'PAID').slice(0, 12);
  fillRoundedRect(pixels, W, H, W - 160, 38, 118, 36, 16, [31, 168, 85]);
  drawBitmapText(pixels, W, H, statusTag, W - 134, 49, 2, [255, 255, 255], 10);

  // Amount showcase
  drawBitmapText(pixels, W, H, 'JUMLA ILIYOLIPWA', 42, 124, 2, [100, 116, 139], 26);
  const amtText = `TZS ${Math.max(0, Math.round(Number(params.amountTzs || 0))).toLocaleString()}/=`;
  drawBitmapText(pixels, W, H, amtText, 42, 148, 4, [15, 23, 42], 20);

  // Hairline divider
  fillRect(pixels, W, H, 42, 194, 420, 2, [226, 232, 240]);

  // Metadata rows
  const cleanLine = (v: string, maxLen: number) =>
    String(v || '-')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  let rowY = 212;
  const rows: Array<[string, string]> = [
    ['HUDUMA:', cleanLine(params.title || 'Malipo ya PapoPay', 26)],
    ['MPOKEAJI:', cleanLine(params.recipientLabel || '-', 26)],
    ['NJIA:', cleanLine(params.methodLabel || 'PapoPay Wallet', 26)],
    [
      'ADA:',
      `TZS ${Math.max(0, Math.round(Number(params.feeTzs || 0))).toLocaleString()}/=`,
    ],
  ];
  if (params.token) {
    rows.push(['TOKEN:', cleanLine(params.token, 26)]);
  } else if (params.senderLabel) {
    rows.push(['MLIPAJI:', cleanLine(params.senderLabel, 26)]);
  }

  for (const [label, val] of rows.slice(0, 5)) {
    drawBitmapText(pixels, W, H, label, 42, rowY, 2, [100, 116, 139], 12);
    drawBitmapText(pixels, W, H, val, 174, rowY, 2, [15, 23, 42], 26);
    rowY += 26;
  }

  // Right-side QR Card Panel
  fillRoundedRect(pixels, W, H, 494, 122, 184, 210, 14, [248, 250, 252]);
  try {
    const qrObj = QRCode.create(params.verifyUrl || `https://dereva-tz.onrender.com/verify-receipt/${params.refCode}`, {
      errorCorrectionLevel: 'M',
    });
    const modCount = qrObj.modules.size;
    const targetSize = 152;
    const cellSize = Math.max(2, Math.floor(targetSize / modCount));
    const qrPxSize = cellSize * modCount;
    const qrStartX = Math.floor(494 + (184 - qrPxSize) / 2);
    const qrStartY = 136;

    fillRect(pixels, W, H, qrStartX - 6, qrStartY - 6, qrPxSize + 12, qrPxSize + 12, [255, 255, 255]);
    for (let r = 0; r < modCount; r++) {
      for (let c = 0; c < modCount; c++) {
        if (qrObj.modules.get(r, c)) {
          fillRect(pixels, W, H, qrStartX + c * cellSize, qrStartY + r * cellSize, cellSize, cellSize, [15, 23, 42]);
        }
      }
    }
  } catch {
    drawBitmapText(pixels, W, H, 'QR', 566, 200, 3, [0, 128, 105], 4);
  }
  drawBitmapText(pixels, W, H, 'SKANI KUHAKIKI', 506, 304, 2, [0, 128, 105], 16);

  // Bottom footer line
  fillRect(pixels, W, H, 42, 344, W - 84, 1, [226, 232, 240]);
  const stamp = (params.timestampIso || new Date().toISOString()).slice(0, 16).replace('T', ' ');
  drawBitmapText(pixels, W, H, `PAPO HAPO SUPER APP  -  ${stamp}`, 42, 356, 2, [100, 116, 139], 46);

  return encodeRgbaPng(W, H, pixels);
}

export async function renderPapoPayVisualReceiptDataUrl(
  params: PapoPayVisualReceiptParams
): Promise<string> {
  const buf = await renderPapoPayVisualReceiptPngBuffer(params);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

export interface BookingPassVisualParams {
  entityType: 'order' | 'ride' | 'ticket';
  bookingCode: string;
  title: string;
  amountTzs?: number;
  subtitle?: string;
  verifyUrl: string;
  statusText?: string;
  timestampIso?: string;
}

export async function renderBookingPassVisualPngBuffer(
  params: BookingPassVisualParams
): Promise<Buffer> {
  const W = 720;
  const H = 400;
  const pixels = new Uint8Array(W * H * 4);

  const cleanCode = String(params.bookingCode || 'PAPO')
    .replace(/^#/, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, 18) || 'PAPO';

  const cleanLine = (v: string, maxLen: number) =>
    String(v || '-')
      .replace(/➜|→|⇒/g, ' -> ')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  // Outer studio background + crisp white boarding pass card
  fillRect(pixels, W, H, 0, 0, W, H, [242, 246, 244]);
  fillRoundedRect(pixels, W, H, 18, 16, W - 36, H - 32, 18, [255, 255, 255]);

  // Deep WhatsApp Emerald header bar
  fillRoundedRect(pixels, W, H, 18, 16, W - 36, 86, 18, [0, 128, 105]);
  fillRect(pixels, W, H, 18, 66, W - 36, 36, [0, 128, 105]);

  const headerTitle =
    params.entityType === 'ride'
      ? 'PAPORIDE BOARDING PASS'
      : params.entityType === 'ticket'
      ? 'PAPO HAPO E-TICKET'
      : 'PAPO HAPO ORDER PASS';

  drawBitmapText(pixels, W, H, headerTitle, 42, 36, 3, [255, 255, 255], 24);
  drawBitmapText(pixels, W, H, `KODI YA SAFARI #${cleanCode}`, 42, 68, 2, [209, 250, 229], 32);

  // Top-right status pill inside banner
  const statusTag = cleanLine(params.statusText || 'ACTIVE', 10) || 'ACTIVE';
  fillRoundedRect(pixels, W, H, W - 166, 36, 124, 36, 16, [31, 168, 85]);
  drawBitmapText(pixels, W, H, statusTag, W - 146, 47, 2, [255, 255, 255], 10);

  // Left showcase section: Fare/Total OR Service Name
  const amt = Math.max(0, Math.round(Number(params.amountTzs || 0)));
  if (amt > 0) {
    drawBitmapText(
      pixels,
      W,
      H,
      params.entityType === 'ride' ? 'NAULI YA SAFARI' : 'JUMLA YA ODA',
      42,
      124,
      2,
      [100, 116, 139],
      28
    );
    drawBitmapText(pixels, W, H, `TZS ${amt.toLocaleString()}/=`, 42, 148, 4, [15, 23, 42], 19);
  } else {
    drawBitmapText(pixels, W, H, 'HUDUMA ILIYOTHIBITISHWA', 42, 124, 2, [100, 116, 139], 28);
    drawBitmapText(pixels, W, H, cleanLine(params.title || 'Papo Hapo', 18), 42, 148, 3, [15, 23, 42], 18);
  }

  // Hairline divider
  fillRect(pixels, W, H, 42, 194, 426, 2, [226, 232, 240]);

  // Structured details rows
  const rows: Array<[string, string]> = [
    ['HUDUMA:', cleanLine(params.title || 'Papo Hapo', 26)],
  ];

  const subRaw = String(params.subtitle || '').trim();
  const routeParts = subRaw.split(/\s*(?:➜|→|⇒|->)\s*/);
  if (routeParts.length >= 2 && params.entityType === 'ride') {
    rows.push(['KUTOKA:', cleanLine(routeParts[0], 26)]);
    rows.push(['KWENDA:', cleanLine(routeParts.slice(1).join(' -> '), 26)]);
  } else if (subRaw) {
    rows.push(['MAELEZO:', cleanLine(subRaw, 26)]);
    if (subRaw.length > 26) {
      rows.push(['', cleanLine(subRaw.slice(26), 26)]);
    }
  }
  rows.push(['NAMBA:', `#${cleanCode}`]);

  let rowY = 214;
  for (const [label, val] of rows.slice(0, 4)) {
    if (label) {
      drawBitmapText(pixels, W, H, label, 42, rowY, 2, [100, 116, 139], 10);
    }
    drawBitmapText(pixels, W, H, val, 158, rowY, 2, [15, 23, 42], 26);
    rowY += 28;
  }

  // Compact framed QR Code card on the right
  fillRoundedRect(pixels, W, H, 494, 122, 184, 210, 14, [248, 250, 252]);
  try {
    const qrObj = QRCode.create(params.verifyUrl, {
      errorCorrectionLevel: 'M',
    });
    const modCount = qrObj.modules.size;
    const targetSize = 152;
    const cellSize = Math.max(2, Math.floor(targetSize / modCount));
    const qrPxSize = cellSize * modCount;
    const qrStartX = Math.floor(494 + (184 - qrPxSize) / 2);
    const qrStartY = 136;

    fillRect(pixels, W, H, qrStartX - 6, qrStartY - 6, qrPxSize + 12, qrPxSize + 12, [255, 255, 255]);
    for (let r = 0; r < modCount; r++) {
      for (let c = 0; c < modCount; c++) {
        if (qrObj.modules.get(r, c)) {
          fillRect(pixels, W, H, qrStartX + c * cellSize, qrStartY + r * cellSize, cellSize, cellSize, [15, 23, 42]);
        }
      }
    }
  } catch {
    drawBitmapText(pixels, W, H, 'QR', 566, 200, 3, [0, 128, 105], 4);
  }
  const qrCaption = params.entityType === 'ride' ? 'SKANI KUFUATILIA' : 'SKANI KUHAKIKI';
  drawBitmapText(pixels, W, H, qrCaption, 500, 304, 2, [0, 128, 105], 16);

  // Bottom footer
  fillRect(pixels, W, H, 42, 344, W - 84, 1, [226, 232, 240]);
  const stamp = (params.timestampIso || new Date().toISOString()).slice(0, 16).replace('T', ' ');
  drawBitmapText(pixels, W, H, `PAPO HAPO SUPER APP  -  ${stamp}`, 42, 356, 2, [100, 116, 139], 46);

  return encodeRgbaPng(W, H, pixels);
}

export async function renderBookingPassVisualDataUrl(
  params: BookingPassVisualParams
): Promise<string> {
  const buf = await renderBookingPassVisualPngBuffer(params);
  return `data:image/png;base64,${buf.toString('base64')}`;
}
