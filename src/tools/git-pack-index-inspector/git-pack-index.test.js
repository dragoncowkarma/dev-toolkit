import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_ENTRIES, parsePackIndex } from './git-pack-index.utils.js';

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
afterEach(() => { vi.restoreAllMocks(); });

function bulkFixture(count) {
  const data = new Uint8Array(8 + 1024 + count * 28 + 40);
  const view = new DataView(data.buffer);
  view.setUint32(0, 0xff744f63);
  view.setUint32(4, 2);
  for (let i = 0; i < 256; i += 1) view.setUint32(8 + i * 4, count);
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
  it('caps displayed entries at the exported MAX_ENTRIES', async () => {
    expect(MAX_ENTRIES).toBe(1000);
    const result = await parsePackIndex(bulkFixture(MAX_ENTRIES + 1).buffer, MAX_ENTRIES + 50);
    expect(result.count).toBe(MAX_ENTRIES + 1);
    expect(result.entries).toHaveLength(MAX_ENTRIES);
  });
  it('hashes a zero-copy view of the buffer instead of slicing it', async () => {
    const data = fixture();
    const sliceSpy = vi.spyOn(ArrayBuffer.prototype, 'slice');
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, 'digest');
    expect((await parsePackIndex(data.buffer)).checksumValid).toBe(true);
    expect(sliceSpy).not.toHaveBeenCalled();
    const [algorithm, hashed] = digestSpy.mock.calls[0];
    expect(algorithm).toBe('SHA-1');
    expect(hashed).toBeInstanceOf(Uint8Array);
    expect(hashed.buffer).toBe(data.buffer);
    expect(hashed.byteOffset).toBe(0);
    expect(hashed.byteLength).toBe(data.length - 20);
    data[data.length - 30] ^= 1;
    expect((await parsePackIndex(data.buffer)).checksumValid).toBe(false);
    expect(sliceSpy).not.toHaveBeenCalled();
  });
});
