import { describe, expect, it, vi } from 'vitest';
import { parseSaturnHeader, readSaturnHeader } from './saturn.utils.js';

function fixture(size = 2048, offset = 0) {
  const bytes = new Uint8Array(size);
  bytes.fill(0x20, offset, offset + 256);
  const write = (at, value) => {
    [...value].forEach((character, index) => {
      bytes[offset + at + index] = character.charCodeAt(0);
    });
  };
  write(0, 'SEGA SEGASATURN ');
  write(0x10, 'SEGA');
  write(0x20, 'T-12345');
  write(0x2a, 'V1.000');
  write(0x30, '19961122');
  write(0x38, 'CD-1/1');
  write(0x40, 'JUE');
  write(0x50, 'JM');
  write(0x60, 'SATURN GAME');
  if (offset) bytes.set([0, ...Array(10).fill(255), 0], 0);
  return bytes;
}

describe('Saturn header', () => {
  it('decodes big-endian boot fields from a header view', () => {
    const bytes = fixture(272, 16).subarray(16);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    [[0xe0, 0x8000], [0xe4, 0x06001234], [0xe8, 0xfedcba98],
      [0xf0, 0x06004000], [0xf4, 0x12345678]].forEach(([offset, value]) => {
      view.setUint32(offset, value, false);
    });
    expect(parseSaturnHeader(bytes)).toMatchObject({
      ipSize: '0x00008000', masterStack: '0x06001234', slaveStack: '0xfedcba98',
      firstReadAddress: '0x06004000', firstReadSize: '0x12345678',
    });
  });

  it.each([0, 1, 0x801, 0x8800, 0xffffffff])('rejects invalid IP size %i', (size) => {
    const bytes = fixture();
    new DataView(bytes.buffer).setUint32(0xe0, size, false);
    expect(parseSaturnHeader(bytes).ipSize).toBe('Unknown');
  });

  it('accepts the smallest IP size', () => {
    const bytes = fixture();
    new DataView(bytes.buffer).setUint32(0xe0, 0x800, false);
    expect(parseSaturnHeader(bytes).ipSize).toBe('0x00000800');
  });
  it.each([
    ['CD-1/1', 1, 1],
    ['CD-2/4', 2, 4],
    ['CD-10/12', 10, 12],
    ['CD-3/2', 'Unknown', 'Unknown'],
    ['CD-0/1', 'Unknown', 'Unknown'],
    ['CD-1/0', 'Unknown', 'Unknown'],
    ['DVD-1/1', 'Unknown', 'Unknown'],
    ['CD-1/1X', 'Unknown', 'Unknown'],
  ])('decodes device %s', (device, discNumber, discCount) => {
    const bytes = fixture();
    bytes.fill(0x20, 0x38, 0x40);
    bytes.set(new TextEncoder().encode(device), 0x38);
    expect(parseSaturnHeader(bytes)).toMatchObject({ device, discNumber, discCount });
  });

  it('accepts mixed trailing space and NUL padding in the device field', () => {
    const bytes = fixture();
    bytes[0x3e] = 0;
    expect(parseSaturnHeader(bytes)).toMatchObject({
      device: 'CD-1/1', discNumber: 1, discCount: 1,
    });
  });
  it.each([
    ['19961122', '19961122'],
    ['19951399', 'Unknown'],
    ['19960001', 'Unknown'],
    ['19961100', 'Unknown'],
    ['19960431', 'Unknown'],
    ['19960231', 'Unknown'],
    ['19960229', '19960229'],
    ['19950229', 'Unknown'],
    ['19000229', 'Unknown'],
    ['20000229', '20000229'],
    ['1996AB22', 'Unknown'],
  ])('validates release date %s', (date, expected) => {
    const bytes = fixture();
    bytes.set(new TextEncoder().encode(date), 0x30);
    expect(parseSaturnHeader(bytes).date).toBe(expected);
  });

  it('reads fields from a cooked image without reading beyond the header', async () => {
    const file = new File([fixture()], 'cooked.iso');
    const slice = vi.spyOn(file, 'slice');
    const result = await readSaturnHeader(file);
    expect(slice.mock.calls).toEqual([[0, 16], [0, 256]]);
    expect(result).toMatchObject({
      valid: true, magic: 'SEGA SEGASATURN', maker: 'SEGA', product: 'T-12345', version: 'V1.000',
      date: '19961122', device: 'CD-1/1', title: 'SATURN GAME',
      area: 'J (Japan), U (North America), E (Europe)',
      peripherals: 'J (Control pad), M (Mouse)',
    });
  });

  it('reads the user data of a raw sector', async () => {
    const file = new File([fixture(2352, 16)], 'raw.bin');
    const slice = vi.spyOn(file, 'slice');
    expect((await readSaturnHeader(file)).title).toBe('SATURN GAME');
    expect(slice.mock.calls).toEqual([[0, 16], [16, 272]]);
  });

  it('does not decode fields when the hardware ID is invalid', () => {
    const bytes = fixture(256);
    bytes[15] = 0;
    expect(parseSaturnHeader(bytes)).toEqual({
      valid: false, magic: 'Unknown', maker: 'Unknown', product: 'Unknown',
      version: 'Unknown', date: 'Unknown', device: 'Unknown', area: 'Unknown',
      discNumber: 'Unknown', discCount: 'Unknown', peripherals: 'Unknown', title: 'Unknown',
      ipSize: 'Unknown', masterStack: 'Unknown', slaveStack: 'Unknown',
      firstReadAddress: 'Unknown', firstReadSize: 'Unknown',
    });
  });

  it('reports invalid codes and non-ASCII text in a valid header', () => {
    const bytes = fixture();
    bytes[0x40] = 0x5a;
    bytes[0x50] = 0x5a;
    bytes[0x60] = 0x80;
    const result = parseSaturnHeader(bytes);
    expect(result.valid).toBe(true);
    expect(result.area).toContain('Z (Unknown)');
    expect(result.peripherals).toContain('Z (Unknown)');
    expect(result.title).toBe('Unknown');
  });

  it('decodes every area and trims mixed space and NUL padding', () => {
    const bytes = fixture();
    bytes.set(new TextEncoder().encode('JTUBKAEL'), 0x40);
    bytes[0x14] = 0;
    bytes[0x15] = 0x20;
    const result = parseSaturnHeader(bytes);
    expect(result.maker).toBe('SEGA');
    expect(result.area).toBe([
      'J (Japan)', 'T (Asia NTSC)', 'U (North America)',
      'B (Central and South America NTSC)', 'K (Korea)', 'A (Asia PAL)',
      'E (Europe)', 'L (Central and South America PAL)',
    ].join(', '));
  });

  it('rejects empty and short input, including truncated raw headers', async () => {
    await expect(readSaturnHeader(new File([], 'empty'))).rejects.toThrow(/empty/i);
    await expect(readSaturnHeader(new File([new Uint8Array(255)], 'short')))
      .rejects.toThrow(/256/);
    const raw = fixture(260, 16);
    await expect(readSaturnHeader(new File([raw], 'short.raw'))).rejects.toThrow(/256/);
  });
});
