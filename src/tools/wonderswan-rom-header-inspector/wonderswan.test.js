import { describe, expect, it, vi } from 'vitest';
import { File } from 'node:buffer';
import { inspectRom } from './wonderswan.utils.js';

function fileFrom(bytes) {
  return new File([bytes], 'test.ws');
}

describe('WonderSwan footer inspector', () => {
  it('checks an independently calculated checksum vector and decodes flags', async () => {
    const bytes = new Uint8Array(128 * 1024);
    bytes.set([0xea, 0, 0, 0, 0, 0, 1, 1, 2, 0, 0, 0x10, 0x0f, 1, 0x0e, 0x01],
      bytes.length - 16);
    // EA + 01 + 01 + 02 + 10 + 0F + 01 = 10E (hex).
    const file = fileFrom(bytes);
    const slice = vi.spyOn(file, 'slice');
    const result = await inspectRom(file);
    expect(result.diagnostics).toEqual([]);
    expect(Object.fromEntries(result.fields)).toMatchObject({
      'Developer ID': '0x01', Color: 'Color', 'Save type': 'EEPROM, 128 bytes',
      Orientation: 'Vertical', 'ROM bus width': '8-bit', 'ROM speed': '1 cycle',
      'RTC flag': 'Set', Mapper: '2003',
      Checksum: '0x010E (calculated 0x010E)',
    });
    expect(slice.mock.calls[0]).toEqual([bytes.length - 16, bytes.length]);
    expect(slice.mock.calls.every(([start, end]) => end - start <= 1024 * 1024)).toBe(true);
  });

  it('reads the RTC flag from the byte after the configuration flags', async () => {
    const bytes = new Uint8Array(128 * 1024);
    bytes[bytes.length - 16] = 0xea;
    bytes[bytes.length - 3] = 1;
    bytes[bytes.length - 2] = 0xeb;
    const result = await inspectRom(fileFrom(bytes));
    expect(Object.fromEntries(result.fields)['RTC flag']).toBe('Set');
    expect(result.diagnostics).toEqual([]);
  });

  it('decodes cleared configuration bits and ignores RTC bit 1', async () => {
    const bytes = new Uint8Array(128 * 1024);
    bytes[bytes.length - 16] = 0xea;
    bytes[bytes.length - 3] = 2;
    bytes[bytes.length - 2] = 0xec;
    const result = await inspectRom(fileFrom(bytes));
    expect(Object.fromEntries(result.fields)).toMatchObject({
      'ROM bus width': '16-bit', 'ROM speed': '3 cycles (extra wait states)',
      'RTC flag': 'Not set',
    });
    expect(result.diagnostics).toEqual([]);
  });

  it('detects a mismatch using a fixed checksum vector across chunk boundaries', async () => {
    const bytes = new Uint8Array(2 * 1024 * 1024);
    bytes[0] = 255;
    bytes[1024 * 1024] = 2;
    bytes[bytes.length - 16] = 0xea;
    bytes[bytes.length - 6] = 4;
    // FF + 02 + EA + 04 = 1EF, deliberately stored as 1EE.
    bytes[bytes.length - 2] = 0xee;
    bytes[bytes.length - 1] = 1;
    const result = await inspectRom(fileFrom(bytes));
    expect(result.diagnostics).toContain('Checksum mismatch: stored 0x01EE, calculated 0x01EF.');
  });

  it('reports truncated input and unknown codes without throwing', async () => {
    expect((await inspectRom(fileFrom(new Uint8Array(15)))).diagnostics[0]).toMatch(/truncated/);
    const bytes = new Uint8Array(17);
    bytes[1] = 0xea;
    bytes[11] = 0xff;
    bytes[12] = 0xff;
    const { diagnostics } = await inspectRom(fileFrom(bytes));
    expect(diagnostics.join(' ')).toMatch(/not a power of two/);
    expect(diagnostics.join(' ')).toMatch(/Unknown ROM size code/);
    expect(diagnostics.join(' ')).toMatch(/Unknown save type code/);
    expect(diagnostics.join(' ')).toMatch(/Checksum mismatch/);
  });
});
