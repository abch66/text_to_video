import { createHash } from 'node:crypto';
import { ImageStorage } from './image-storage.js';
import type { ImageGenAdapter, ImageGenRequest, ImageGenResult, ImageKind } from './types.js';

/**
 * Stub adapter cho test / preview offline. Sinh PNG đặc trống deterministic
 * (1x1 RGBA) trên đĩa từ hash của prompt + seed.
 *
 * Mục đích:
 *  - Unit-test KeyframeService không cần Internet / Playwright.
 *  - Cho phép developer demo flow UI trước khi adapter thật xong.
 */
export class BananaStubAdapter implements ImageGenAdapter {
  readonly provider = 'banana-stub';

  constructor(
    private readonly storage: ImageStorage,
    private readonly defaults: { seriesId: string; kind: ImageKind; ownerId: string },
  ) {}

  async generateImage(req: ImageGenRequest, _opts?: { outputPath: string }): Promise<ImageGenResult> {
    const seed = req.seed ?? this.deriveSeed(req.prompt);
    const png = makeSolidPng(seed);
    const imagePath = this.storage.write({
      seriesId: this.defaults.seriesId,
      kind: this.defaults.kind,
      ownerId: this.defaults.ownerId,
      data: png,
      ext: 'png',
    });
    return {
      imagePath,
      prompt: req.prompt,
      seed,
      provider: this.provider,
      cost: 0,
      metadata: { stub: true, aspectRatio: req.aspectRatio ?? '16:9' },
    };
  }

  private deriveSeed(prompt: string): number {
    const h = createHash('sha256').update(prompt).digest();
    return h.readUInt32BE(0);
  }
}

/**
 * Build PNG 1x1 với màu RGBA derived từ seed. Đủ cho test/preview, không
 * dùng external lib để package zero-dep ngoài stdlib.
 *
 * Spec: https://www.w3.org/TR/png/
 */
function makeSolidPng(seed: number): Buffer {
  const r = (seed >> 16) & 0xff;
  const g = (seed >> 8) & 0xff;
  const b = seed & 0xff;
  const a = 0xff;

  // PNG signature
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // IHDR chunk: 13 bytes data
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1, 0); // width
  ihdrData.writeUInt32BE(1, 4); // height
  ihdrData.writeUInt8(8, 8); // bit depth
  ihdrData.writeUInt8(6, 9); // color type RGBA
  ihdrData.writeUInt8(0, 10); // compression
  ihdrData.writeUInt8(0, 11); // filter
  ihdrData.writeUInt8(0, 12); // interlace

  const ihdr = makeChunk('IHDR', ihdrData);

  // IDAT: filter byte (0) + RGBA pixel, then zlib-compressed
  const raw = Buffer.from([0, r, g, b, a]);
  const idatData = zlibSync(raw);
  const idat = makeChunk('IDAT', idatData);

  const iend = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([sig, ihdr, idat, iend]);
}

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = crc32(crcInput);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

// Minimal zlib without bringing in node:zlib at parse-time (sync wrapper)
function zlibSync(input: Buffer): Buffer {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const zlib = require('node:zlib') as typeof import('node:zlib');
  return zlib.deflateSync(input);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
