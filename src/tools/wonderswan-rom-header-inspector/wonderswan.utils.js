const ROM_SIZES = [128, 256, 512, 1024, 2048, 3072, 4096, 6144, 8192, 16384, 32768, 65536];
const SAVES = {
  0x00: 'None', 0x01: 'SRAM, 8 KiB', 0x02: 'SRAM, 32 KiB',
  0x03: 'SRAM, 128 KiB', 0x04: 'SRAM, 256 KiB', 0x05: 'SRAM, 512 KiB',
  0x10: 'EEPROM, 128 bytes', 0x20: 'EEPROM, 2 KiB', 0x50: 'EEPROM, 1 KiB',
};
const CHUNK_SIZE = 1024 * 1024;
const hex = (value, width = 2) => `0x${value.toString(16).toUpperCase().padStart(width, '0')}`;

/** Inspect a file using a bounded footer read and bounded checksum reads. */
export async function inspectRom(file, isCancelled = () => false) {
  const diagnostics = [];
  if (file.size < 16) return { diagnostics: ['File is truncated: fewer than 16 bytes.'] };
  const footer = new Uint8Array(await file.slice(file.size - 16, file.size).arrayBuffer());
  if (footer.length !== 16) throw new Error('Could not read the complete footer.');
  const romKiB = ROM_SIZES[footer[10]];
  const save = SAVES[footer[11]];
  if (footer[0] !== 0xea) diagnostics.push('Boot jump opcode is not 0xEA.');
  if (!Number.isInteger(Math.log2(file.size))) diagnostics.push('File size is not a power of two.');
  if (romKiB === undefined) diagnostics.push(`Unknown ROM size code: ${hex(footer[10])}.`);
  else if (romKiB * 1024 !== file.size) {
    diagnostics.push(`ROM size code indicates ${romKiB} KiB, but file has ${file.size} bytes.`);
  }
  if (save === undefined) diagnostics.push(`Unknown save type code: ${hex(footer[11])}.`);
  let checksum = 0;
  for (let start = 0; start < file.size - 2; start += CHUNK_SIZE) {
    if (isCancelled()) return null;
    const end = Math.min(start + CHUNK_SIZE, file.size - 2);
    const chunk = new Uint8Array(await file.slice(start, end).arrayBuffer());
    if (chunk.length !== end - start) throw new Error('Could not read the complete ROM.');
    for (const byte of chunk) checksum = (checksum + byte) & 0xffff;
  }
  if (isCancelled()) return null;
  const stored = footer[14] | (footer[15] << 8);
  if (checksum !== stored) {
    diagnostics.push(
      `Checksum mismatch: stored ${hex(stored, 4)}, calculated ${hex(checksum, 4)}.`,
    );
  }
  const fields = [
    ['File size', `${file.size} bytes`],
    ['Boot jump', Array.from(footer.slice(0, 5), (byte) => hex(byte)).join(' ')],
    ['Maintenance', hex(footer[5])], ['Developer ID', hex(footer[6])],
    ['Color', footer[7] & 1 ? 'Color' : 'Monochrome'],
    ['Cartridge ID', hex(footer[8])], ['Game version', hex(footer[9])],
    ['ROM size', romKiB === undefined ? `Unknown (${hex(footer[10])})` : `${romKiB} KiB`],
    ['Save type', save ?? `Unknown (${hex(footer[11])})`],
    ['Orientation', footer[12] & 1 ? 'Vertical' : 'Horizontal'],
    ['ROM bus width', footer[12] & 4 ? '8-bit' : '16-bit'],
    ['ROM speed', footer[12] & 8 ? '1 cycle' : '3 cycles (extra wait states)'],
    ['Mapper', (footer[13] & 15) === 0 ? '2001' : (footer[13] & 15) === 1 ? '2003' :
      `Unknown (${hex(footer[13] & 15)})`],
    ['RTC flag', footer[13] & 0x01 ? 'Set' : 'Not set'],
    ['Checksum', `${hex(stored, 4)} (calculated ${hex(checksum, 4)})`],
  ];
  return { footer: Array.from(footer), fields, diagnostics };
}

/** Create a small synthetic, valid 128 KiB sample ROM. */
export function createSampleRom() {
  const bytes = new Uint8Array(128 * 1024);
  bytes[bytes.length - 16] = 0xea;
  bytes[bytes.length - 2] = 0xea;
  return new File([bytes], 'sample.ws', { type: 'application/octet-stream' });
}
