import { createHash } from 'node:crypto';

/**
 * Build a minimal ISOBMFF (.mp4) file as a Buffer. The file contains the
 * required `ftyp` + `moov` + `free` + `mdat` boxes; it is *not* playable in
 * browsers (no real H264 frames), but is large enough for FS / hashing tests
 * and parseable by isobmff inspectors.
 *
 * The bytes inside `mdat` are derived deterministically from the input
 * `seed` so two stub calls with different seeds produce different files
 * (matches BananaStubAdapter behaviour).
 */
export function buildStubMp4(seed: number, payloadSize = 256): Buffer {
  // ftyp box
  const ftyp = box('ftyp', Buffer.concat([
    Buffer.from('isom', 'ascii'), // major brand
    u32(0x200), // minor version
    Buffer.from('isomiso2mp41', 'ascii'), // compatible brands (12 bytes = 3 brands)
  ]));

  // free box (padding) — small placeholder
  const free = box('free', Buffer.alloc(8));

  // mdat box — deterministic bytes from seed
  const mdat = box('mdat', deterministicBytes(seed, payloadSize));

  // moov box — minimal mvhd only (no real tracks). isobmff parsers may complain
  // but the file is structurally a valid box stream.
  const mvhd = buildMvhd();
  const moov = box('moov', mvhd);

  return Buffer.concat([ftyp, moov, free, mdat]);
}

function box(type: string, body: Buffer): Buffer {
  if (type.length !== 4) throw new Error('box type must be 4 chars');
  const size = 8 + body.length;
  const head = Buffer.alloc(8);
  head.writeUInt32BE(size, 0);
  head.write(type, 4, 'ascii');
  return Buffer.concat([head, body]);
}

function u32(v: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(v >>> 0, 0);
  return b;
}

function buildMvhd(): Buffer {
  // version 0 mvhd: full box header + creation/mod time + timescale + duration
  // + rate + volume + reserved + matrix + pre_defined + next_track_ID
  const fullbox = Buffer.alloc(4); // version=0, flags=0
  const times = Buffer.alloc(8); // creation_time (4) + modification_time (4)
  const ts = u32(1000); // timescale
  const dur = u32(0); // duration
  const rate = u32(0x00010000); // 1.0
  const volume = Buffer.from([0x01, 0x00]);
  const reserved = Buffer.alloc(2 + 8); // 2 bytes + 2x4 bytes
  // identity matrix
  const matrix = Buffer.from([
    0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0x00, 0x00, 0x00,
  ]);
  const preDefined = Buffer.alloc(24); // 6x4 bytes
  const nextTrackId = u32(2);
  const body = Buffer.concat([
    fullbox,
    times,
    ts,
    dur,
    rate,
    volume,
    reserved,
    matrix,
    preDefined,
    nextTrackId,
  ]);
  return box('mvhd', body);
}

function deterministicBytes(seed: number, n: number): Buffer {
  // SHA-256 a counter+seed and concatenate hashes until we have n bytes.
  const out = Buffer.alloc(n);
  let pos = 0;
  let i = 0;
  while (pos < n) {
    const h = createHash('sha256').update(`stub:${seed}:${i++}`).digest();
    h.copy(out, pos, 0, Math.min(h.length, n - pos));
    pos += h.length;
  }
  return out;
}

export function seedFromString(s: string): number {
  // Fast 32-bit hash; identical pattern to imagegen's hashSeed.
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
