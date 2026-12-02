import { createHash, webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { parsePackIndex } from './git-pack-index.utils.js';

beforeAll(() => Object.defineProperty(globalThis.crypto, 'subtle', {
  value: webcrypto.subtle, configurable: true,
}));

function fixture({ legacy = false, large = false } = {}) {
  const start = legacy ? 0 : 8;
  const data = new Uint8Array(start + 1024 + (legacy ? 24 : 28) + (large ? 8 : 0) + 40);
  const view = new DataView(data.buffer);
  if (!legacy) { view.setUint32(0, 0xff744f63); view.setUint32(4, 2); }
  for (let i = 0; i < 256; i += 1) view.setUint32(start + i * 4, 1);
  if (!legacy) {
    data.fill(0xab, start + 1024, start + 1044);
    view.setUint32(start + 1044, 0x12345678);
    view.setUint32(start + 1048, large ? 0x80000000 : 42);
    if (large) view.setBigUint64(start + 1052, 9007199254740993n);
  }
  data.fill(0xcd, data.length - 40, data.length - 20);
  seal(data);
  return data;
}
function seal(data) {
  data.set(createHash('sha1').update(data.subarray(0, -20)).digest(), data.length - 20);
}

describe('pack index parser', () => {
  it('parses and verifies v2 entries and checksums', async () => {
    const result = await parsePackIndex(fixture().buffer);
    expect(result).toMatchObject({ version: 2, count: 1, checksumValid: true,
      packChecksum: 'cd'.repeat(20), entries: [{ sha1: 'ab'.repeat(20),
        crc32: '12345678', offset: '42' }] });
    expect(result.fanout).toHaveLength(256);
  });
  it('recognizes v1 and only reports fanout', async () => {
    expect(await parsePackIndex(fixture({ legacy: true }).buffer)).toMatchObject({
      version: 1, count: 1, entries: [], checksumValid: true,
    });
  });
  it('rejects bad magic and unsupported versions', async () => {
    const data = fixture();
    data[0] = 0xfe;
    expect((await parsePackIndex(data.buffer)).error).toMatch(/invalid/i);
    const unsupported = fixture();
    new DataView(unsupported.buffer).setUint32(4, 3);
    expect((await parsePackIndex(unsupported.buffer)).error).toMatch(/version/i);
  });
  it('reports truncated tables without throwing', async () => {
    const data = fixture();
    expect((await parsePackIndex(data.buffer.slice(0, 100))).error).toMatch(/truncated/i);
    expect((await parsePackIndex(data.buffer.slice(0, -1))).error).toBeTruthy();
  });
  it('rejects non-monotonic fanout', async () => {
    const data = fixture();
    new DataView(data.buffer).setUint32(12, 0);
    expect((await parsePackIndex(data.buffer)).error).toMatch(/non-monotonic/i);
  });
  it('resolves 64-bit offsets without losing precision and validates references', async () => {
    const data = fixture({ large: true });
    expect((await parsePackIndex(data.buffer)).entries[0].offset).toBe('9007199254740993');
    new DataView(data.buffer).setUint32(8 + 1048, 0x80000001);
    expect((await parsePackIndex(data.buffer, 0)).error).toMatch(/reference/i);
  });
  it('reports checksum mismatches', async () => {
    const data = fixture();
    data[data.length - 1] ^= 1;
    expect((await parsePackIndex(data.buffer)).checksumValid).toBe(false);
  });
  it('limits displayed entries', async () => {
    expect((await parsePackIndex(fixture().buffer, 0)).entries).toEqual([]);
  });
});
