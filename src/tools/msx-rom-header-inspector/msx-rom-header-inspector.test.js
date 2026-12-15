import { describe, expect, it, vi } from 'vitest';
import { HEADER_OFFSETS, inspectRom, parseHeader } from './msx-rom-header-inspector.utils.js';

describe('MSX ROM headers', () => {
  it.each(HEADER_OFFSETS)('finds and decodes a header at offset %i', async (offset) => {
    const bytes = new Uint8Array(offset + 16);
    bytes.set([0x41, 0x42, (offset + 0x123) & 255, (offset + 0x123) >> 8], offset);
    const file = new Blob([bytes]);
    const slice = vi.spyOn(file, 'slice');
    const result = await inspectRom(file);
    const header = result.candidates.find((candidate) => candidate.offset === offset);
    expect(header.signature).toBe(true);
    expect(header.status).toBe('valid');
    expect(header.pointers.INIT).toEqual({ value: offset + 0x123, outsidePage: false });
    expect(header.reservedZero).toBe(true);
    expect(slice.mock.calls).toEqual(HEADER_OFFSETS.map((start) => [start, start + 16]));
  });

  it('reports missing signatures and truncated candidates', async () => {
    const result = await inspectRom(new Blob([new Uint8Array([0, 0, 1])]));
    expect(result.candidates.map(({ signature }) => signature)).toEqual([false, null, null]);
    expect(result.aligned8).toBe(false);
    expect(result.aligned16).toBe(false);
  });

  it('keeps incomplete fields unknown even after a valid signature', () => {
    const header = parseHeader(new Uint8Array([0x41, 0x42, 0x34]), 0);
    expect(header.pointers.INIT.value).toBeNull();
    expect(header.status).toBe('unknown');
    expect(header.reserved).toEqual([null, null, null, null, null, null]);
    expect(header.reservedZero).toBeNull();
  });

  it.each([
    [[0, 0, 0, 0, 0, 0, 0, 0], 'unusable'],
    [[0, 0, 0, 0, 0, 0, 0x34, 0x12], 'basic'],
    [[1, 0, 0, 0, 0, 0, 0, 0], 'valid'],
    [[0, 0, 0, 0, 0, 0, 0], 'unknown'],
  ])('classifies pointer bytes %j as %s', (pointerBytes, status) => {
    const header = parseHeader(new Uint8Array([0x41, 0x42, ...pointerBytes]), 0);
    expect(header.status).toBe(status);
  });

  it('distinguishes unused, in-page and out-of-page pointers', () => {
    const bytes = new Uint8Array(16);
    bytes.set([0x41, 0x42, 0, 0, 0xff, 0x3f, 0, 0x40, 0xff, 0x7f]);
    bytes[15] = 1;
    const header = parseHeader(bytes, 0x4000);
    expect(header.pointers.INIT).toEqual({ value: 0, outsidePage: null });
    expect(header.pointers.STATEMENT.outsidePage).toBe(true);
    expect(header.pointers.DEVICE.outsidePage).toBe(false);
    expect(header.pointers.TEXT.outsidePage).toBe(false);
    expect(header.reservedZero).toBe(false);
  });

  it('distinguishes 8 KiB and 16 KiB size alignment', async () => {
    const result = await inspectRom(new Blob([new Uint8Array(8192)]));
    expect(result.aligned8).toBe(true);
    expect(result.aligned16).toBe(false);
  });
});
