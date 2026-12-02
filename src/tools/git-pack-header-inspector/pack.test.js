import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inspectPack } from './pack.utils.js';

function pack(version, entries = []) {
  const header = Buffer.alloc(12);
  header.write('PACK');
  header.writeUInt32BE(version, 4);
  header.writeUInt32BE(entries.length, 8);
  return Buffer.concat([header, ...entries, Buffer.alloc(20, 0xab)]);
}

function object(header, body = '', base = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from([header]), base, deflateSync(body)]);
}

function inspect(bytes, limit) {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return inspectPack(buffer, limit);
}

describe('inspectPack', () => {
  it.each([2, 3])('reads a version %i pack and object headers', (version) => {
    const result = inspect(pack(version, [object(0x33, 'abc'), object(0x10)]));
    expect(result.version).toBe(version);
    expect(result.count).toBe(2);
    expect(result.entries.map(({ type, size }) => [type, size])).toEqual([
      ['blob', '3'], ['commit', '0'],
    ]);
    expect(result.checksum).toBe('ab'.repeat(20));
    expect(inspect(pack(version, [object(0x30), object(0x20)]), 1).entries).toHaveLength(1);
  });

  it('rejects an invalid signature and unsupported version', () => {
    const invalid = pack(2);
    invalid[0] = 0;
    expect(() => inspect(invalid)).toThrow(/signature/i);
    expect(() => inspect(pack(4))).toThrow(/unsupported/i);
  });

  it('rejects truncated inputs and compressed objects', () => {
    expect(() => inspect(Buffer.from('PAC'))).toThrow(/truncated/i);
    expect(() => inspect(pack(2).subarray(0, 20))).toThrow(/truncated/i);
    const broken = pack(2, [Buffer.from([0x30, 0x78])]);
    expect(() => inspect(broken)).toThrow(/truncated/i);
  });

  it('reads offset and reference delta bases across compressed entries', () => {
    const first = object(0x30);
    const offset = 12 + first.length;
    const ref = Buffer.alloc(20, 0xcd);
    const result = inspect(pack(2, [first, object(0x60, '', Buffer.from([offset - 12])),
      object(0x70, '', ref)]));
    expect(result.entries[1]).toMatchObject({ type: 'ofs-delta', base: '12' });
    expect(result.entries[2]).toMatchObject({ type: 'ref-delta', base: 'cd'.repeat(20) });
  });
});
