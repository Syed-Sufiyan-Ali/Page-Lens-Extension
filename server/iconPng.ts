import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp Crimson Burgundy & Cream Ivory PageLens aperture PNG icon
 * at the requested square size with zero external native image dependencies.
 */
export function generatePageLensIconPng(size: number): Buffer {
  const rowSize = size * 4 + 1;
  const raw = Buffer.alloc(rowSize * size);

  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const half = size / 2;
  const cornerRadius = size * 0.22;

  const setPixel = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const idx = y * rowSize + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  };

  for (let y = 0; y < size; y++) {
    raw[y * rowSize] = 0; // filter byte: None
    for (let x = 0; x < size; x++) {
      const qx = Math.abs(x - cx) - (half - cornerRadius);
      const qy = Math.abs(y - cy) - (half - cornerRadius);
      const distBox =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cornerRadius;

      if (distBox > 0.7) {
        setPixel(x, y, 0, 0, 0, 0);
        continue;
      }

      const bgAlpha = Math.max(0, Math.min(1, 0.7 - distBox));
      // Deep Burgundy gradient (#3B0A16 -> #6B152B) matching the Chrome Web Store icon
      const gradT = Math.max(0, Math.min(1, (x + y) / (2 * size)));
      let r = Math.round(59 + (107 - 59) * gradT);
      let g = Math.round(10 + (21 - 10) * gradT);
      let b = Math.round(22 + (43 - 22) * gradT);

      const dx = (x - cx) / half;
      const dy = (y - cy) / half;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      // Subtle rose-ivory outer rim border
      if (distBox > -Math.max(1.2, size * 0.025)) {
        r = Math.round(r * 0.3 + 235 * 0.7);
        g = Math.round(g * 0.3 + 216 * 0.7);
        b = Math.round(b * 0.3 + 221 * 0.7);
      }

      // Outer white aperture ring + 6 interlocking shutter blades
      const bladePhase = ((angle + Math.PI) / (2 * Math.PI)) * 6;
      const bladeFrac = bladePhase - Math.floor(bladePhase);
      const gapEdge = 0.09 + (dist - 0.28) * 0.16;
      const outerRing = dist >= 0.61 && dist <= 0.70;
      const innerRing = dist >= 0.21 && dist <= 0.27;
      const shutterBlade = dist >= 0.27 && dist <= 0.62 && bladeFrac > gapEdge && bladeFrac < 0.86;

      if (outerRing || innerRing || shutterBlade) {
        r = 255;
        g = 255;
        b = 255;
      } else if (dist < 0.16) {
        // Warm orange aperture center dot (#F97316) matching the extension logo
        r = 249;
        g = 115;
        b = 22;
      }

      setPixel(x, y, r, g, b, Math.round(bgAlpha * 255));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
