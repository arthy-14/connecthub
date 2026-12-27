import zlib from 'zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates a clean RGBA gradient/geometric PNG image buffer in pure Node.js.
 */
export function generateGradientPng({
  width = 320,
  height = 320,
  topColor = [79, 70, 229],
  bottomColor = [14, 165, 233],
  accentColor = [245, 158, 11],
  variant = 0,
}) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    const ty = y / Math.max(1, height - 1);

    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const t = Math.min(1, Math.max(0, ty * 0.75 + tx * 0.25));

      let r = Math.round(topColor[0] * (1 - t) + bottomColor[0] * t);
      let g = Math.round(topColor[1] * (1 - t) + bottomColor[1] * t);
      let b = Math.round(topColor[2] * (1 - t) + bottomColor[2] * t);

      const dx = tx - (0.35 + (variant % 3) * 0.15);
      const dy = ty - (0.38 + (variant % 2) * 0.14);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 0.24) {
        const mix = Math.min(0.65, (0.24 - dist) * 2.2);
        r = Math.round(r * (1 - mix) + accentColor[0] * mix);
        g = Math.round(g * (1 - mix) + accentColor[1] * mix);
        b = Math.round(b * (1 - mix) + accentColor[2] * mix);
      }

      if (Math.abs(tx - ty + (variant % 5) * 0.08 - 0.15) < 0.025) {
        r = Math.min(255, r + 35);
        g = Math.min(255, g + 35);
        b = Math.min(255, b + 35);
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}
