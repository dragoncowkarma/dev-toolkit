import { describe, expect, it } from 'vitest';
import { parseLuks2Metadata, parseLuksHeader } from './luks.utils.js';

function header(version, size = version === 1 ? 592 : 4096) {
  const buffer = new ArrayBuffer(size);
  new Uint8Array(buffer).set([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]);
  new DataView(buffer).setUint16(6, version);
  return buffer;
}

function writeText(buffer, offset, text) {
  new Uint8Array(buffer).set(new TextEncoder().encode(text), offset);
}

describe('LUKS header parser', () => {
  it('decodes a LUKS1 header and all eight slot states', () => {
    const buffer = header(1);
    const view = new DataView(buffer);
    writeText(buffer, 8, 'aes');
    writeText(buffer, 40, 'xts-plain64');
    writeText(buffer, 72, 'sha256');
    writeText(buffer, 168, 'uuid-1');
    view.setUint32(104, 4096);
    view.setUint32(108, 64);
    for (let i = 0; i < 8; i += 1) view.setUint32(208 + i * 48, 0xdead);
    view.setUint32(208, 0x00ac71f3);
    expect(parseLuksHeader(buffer)).toEqual({
      version: 1, cipherName: 'aes', cipherMode: 'xts-plain64', hashSpec: 'sha256',
      payloadOffset: 4096, keyBytes: 64, uuid: 'uuid-1',
      slots: ['Active', ...Array(7).fill('Disabled')],
    });
  });

  it('decodes LUKS2 fields without losing 64-bit precision', () => {
    const buffer = header(2);
    const view = new DataView(buffer);
    view.setBigUint64(8, 16384n);
    view.setBigUint64(16, 9007199254740993n);
    writeText(buffer, 24, 'label');
    writeText(buffer, 72, 'sha256');
    writeText(buffer, 168, 'uuid-2');
    expect(parseLuksHeader(buffer)).toEqual({
      version: 2, headerSize: 16384n, sequenceId: 9007199254740993n,
      label: 'label', checksumAlgorithm: 'sha256', uuid: 'uuid-2', jsonLength: 12288n,
    });
  });

  it('rejects bad magic, unsupported versions and truncated headers', () => {
    expect(() => parseLuksHeader(new ArrayBuffer(8))).toThrow(/magic/i);
    expect(() => parseLuksHeader(header(3))).toThrow(/unsupported/i);
    expect(() => parseLuksHeader(new ArrayBuffer(7))).toThrow(/short/i);
    expect(() => parseLuksHeader(header(1, 591))).toThrow(/truncated/i);
    expect(() => parseLuksHeader(header(2, 4095))).toThrow(/truncated/i);
    expect(() => parseLuksHeader(header(2))).toThrow(/header size/i);
  });
});

describe('LUKS2 metadata parser', () => {
  it('decodes UTF-8 JSON and strips NUL padding', () => {
    const buffer = header(2, 8192);
    const metadata = { keyslots: { 0: { type: 'luks2' } }, label: '암호' };
    writeText(buffer, 4096, JSON.stringify(metadata));
    expect(parseLuks2Metadata(buffer, 8192n)).toEqual(metadata);
  });

  it('rejects truncated and oversized metadata areas before reading', () => {
    const buffer = header(2);
    expect(() => parseLuks2Metadata(buffer, 8192n)).toThrow(/truncated/i);
    expect(() => parseLuks2Metadata(buffer, 4194305n)).toThrow(/4 MiB limit/i);
  });

  it('rejects malformed JSON', () => {
    const buffer = header(2, 4100);
    writeText(buffer, 4096, '{bad');
    expect(() => parseLuks2Metadata(buffer, 4100n)).toThrow(/invalid.*JSON/i);
  });
});
