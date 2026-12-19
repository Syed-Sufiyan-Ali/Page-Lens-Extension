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
      // Warm Sunset Orange -> Amber gradient (#B4340A -> #F97316 -> #F59E0B)
      const gradT = Math.max(0, Math.min(1, (x + y) / (2 * size)));
      let r = Math.round(180 + (245 - 180) * gradT);
      let g = Math.round(52 + (158 - 52) * gradT);
      let b = Math.round(10 + (11 - 10) * gradT);

      const dx = (x - cx) / half;
      const dy = (y - cy) / half;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      // Subtle warm peach rim border
      if (distBox > -1.35) {
        r = 254;
        g = 215;
        b = 170;
      }

      // Outer aperture ring with 5 interlocking blade arcs
      const bladePhase = ((angle + Math.PI) / (2 * Math.PI)) * 5;
      const bladeIdx = Math.floor(bladePhase) % 5;
      const bladeFrac = bladePhase - Math.floor(bladePhase);
      const gapEdge = 0.08 + (dist - 0.34) * 0.22;

      if (dist >= 0.34 && dist <= 0.76 && bladeFrac > gapEdge && bladeFrac < 0.94) {
        // Alternate Crisp White (#FFFFFF) and Soft Cream Apricot (#FFEDD5)
        const useApricot = bladeIdx === 1 || bladeIdx === 3;
        if (useApricot) {
          r = 255;
          g = 237;
          b = 213;
        } else {
          r = 255;
          g = 255;
          b = 255;
        }
      } else if (dist >= 0.16 && dist < 0.31) {
        // Warm peach inner bezel
        r = 254;
        g = 226;
        b = 196;
      } else if (dist < 0.16) {
        // Deep burnt orange lens center
        r = 124;
        g = 45;
        b = 18;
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
