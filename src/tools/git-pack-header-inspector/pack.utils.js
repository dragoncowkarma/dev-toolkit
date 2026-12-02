import * as zlib from 'pako/lib/zlib/inflate.js';
import ZStream from 'pako/lib/zlib/zstream.js';
import { Z_OK, Z_STREAM_END } from 'pako/lib/zlib/constants.js';

const TYPES = { 1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag', 6: 'ofs-delta', 7: 'ref-delta' };
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Parse a SHA-1 Git pack and inspect at most limit entries without retaining object contents. */
export function inspectPack(buffer, limit = 200) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4) throw new Error('Truncated packfile signature.');
  if (hex(bytes.subarray(0, 4)) !== '5041434b') throw new Error('Invalid PACK signature.');
  if (bytes.length < 32) throw new Error('Truncated packfile header or checksum.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(4);
  if (version !== 2 && version !== 3) throw new Error(`Unsupported pack version: ${version}.`);
  const count = view.getUint32(8);
  const end = bytes.length - 20;
  const entries = [];
  let offset = 12;
  const read = () => {
    if (offset >= end) throw new Error('Truncated object entry.');
    return bytes[offset++];
  };
  for (let index = 0; index < Math.min(count, limit); index += 1) {
    const start = offset;
    let byte = read();
    const type = TYPES[(byte >> 4) & 7];
    if (!type) throw new Error(`Invalid object type at offset ${start}.`);
    let size = BigInt(byte & 15);
    let shift = 4n;
    while (byte & 128) {
      byte = read();
      size |= BigInt(byte & 127) << shift;
      shift += 7n;
      if (shift > 67n) throw new Error('Object size is too large.');
    }
    let base = '';
    if (type === 'ofs-delta') {
      byte = read();
      let distance = BigInt(byte & 127);
      while (byte & 128) {
        byte = read();
        distance = ((distance + 1n) << 7n) | BigInt(byte & 127);
        if (distance > BigInt(start)) throw new Error('Invalid delta base offset.');
      }
      if (distance === 0n || distance > BigInt(start - 12)) {
        throw new Error('Invalid delta base offset.');
      }
      base = String(BigInt(start) - distance);
    } else if (type === 'ref-delta') {
      if (offset + 20 > end) throw new Error('Truncated delta base reference.');
      base = hex(bytes.subarray(offset, offset + 20));
      offset += 20;
    }
    const stream = new ZStream();
    zlib.inflateInit(stream);
    stream.input = bytes.subarray(offset, end);
    stream.avail_in = stream.input.length;
    let inflatedSize = 0n;
    let status = Z_OK;
    while (status === Z_OK) {
      stream.output = new Uint8Array(16384);
      stream.next_out = 0;
      stream.avail_out = stream.output.length;
      status = zlib.inflate(stream, 0);
      inflatedSize += BigInt(stream.next_out);
      if (inflatedSize > size) break;
    }
    const consumed = stream.next_in;
    zlib.inflateEnd(stream);
    if (status !== Z_STREAM_END) {
      throw new Error(`Truncated or invalid compressed object at offset ${start}.`);
    }
    if (inflatedSize !== size) throw new Error(`Object size mismatch at offset ${start}.`);
    offset += consumed;
    entries.push({ offset: start, type, size: size.toString(), base });
  }
  if (entries.length === count && offset !== end) {
    throw new Error('Invalid packfile length or object count.');
  }
  return { version, count, checksum: hex(bytes.subarray(end)), entries };
}
