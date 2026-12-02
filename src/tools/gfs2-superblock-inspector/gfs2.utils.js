export const SUPERBLOCK_OFFSET = 65536;
export const SUPERBLOCK_SIZE = 272;

/** Parse the GFS2 on-disk superblock structure, whose integers are big-endian. */
export function parseSuperblock(buffer) {
  if (buffer.byteLength < SUPERBLOCK_SIZE) {
    throw new Error('Truncated input: the GFS2 superblock is incomplete.');
  }
  const view = new DataView(buffer);
  if (view.getUint32(0) !== 0x01161970) throw new Error('Bad GFS2 magic.');
  if (view.getUint32(4) !== 1) throw new Error('Wrong metadata type: expected a superblock.');
  const stringAt = (offset) => {
    const bytes = new Uint8Array(buffer, offset, 64);
    const end = bytes.indexOf(0);
    return new TextDecoder().decode(end === -1 ? bytes : bytes.subarray(0, end));
  };
  const inodeAt = (offset) => ({
    formal: view.getBigUint64(offset),
    address: view.getBigUint64(offset + 8),
  });
  const hex = Array.from(new Uint8Array(buffer, 256, 16), (byte) =>
    byte.toString(16).padStart(2, '0')).join('');
  const blockSize = view.getUint32(36);
  const blockSizeShift = view.getUint32(40);
  const format = view.getUint32(24);
  const multiformat = view.getUint32(28);
  const warnings = {};
  if (format !== 1801 && format !== 1802) {
    warnings.format = 'Unknown filesystem format.';
  }
  if (multiformat !== 1900) {
    warnings.multiformat = 'Unknown multihost format.';
  }
  if (blockSize < 512 || blockSize > 65536 || !Number.isInteger(Math.log2(blockSize)) ||
      blockSize !== 2 ** blockSizeShift) {
    warnings.blockSize = 'Inconsistent block size: expected a power of two from 512 to ' +
      '65536 bytes matching 2 raised to the block size shift.';
  }
  return {
    metadataFormat: view.getUint32(16),
    format,
    multiformat,
    blockSize,
    blockSizeShift,
    warnings,
    master: inodeAt(48),
    root: inodeAt(80),
    lockProtocol: stringAt(96),
    lockTable: stringAt(160),
    uuid: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-` +
      `${hex.slice(16, 20)}-${hex.slice(20)}`,
  };
}

/** Read only the primary superblock structure from a disk image. */
export function readSuperblock(file) {
  const region = file.slice(SUPERBLOCK_OFFSET, SUPERBLOCK_OFFSET + SUPERBLOCK_SIZE);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(parseSuperblock(reader.result));
      } catch (error) {
        reject(error);
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsArrayBuffer(region);
  });
}

/** Create a synthetic superblock for exploring the inspector. */
export function createSample() {
  const buffer = new ArrayBuffer(SUPERBLOCK_SIZE);
  const view = new DataView(buffer);
  view.setUint32(0, 0x01161970);
  view.setUint32(4, 1);
  view.setUint32(16, 100);
  view.setUint32(24, 1802);
  view.setUint32(28, 1900);
  view.setUint32(36, 4096);
  view.setUint32(40, 12);
  view.setBigUint64(48, 1n);
  view.setBigUint64(56, 128n);
  view.setBigUint64(80, 2n);
  view.setBigUint64(88, 129n);
  const bytes = new Uint8Array(buffer);
  bytes.set(new TextEncoder().encode('lock_dlm'), 96);
  bytes.set(new TextEncoder().encode('cluster:example'), 160);
  bytes.set([0x12, 0x34, 0x56, 0x78, 0x12, 0x34, 0x56, 0x78,
    0x9a, 0xbc, 0xde, 0xf0, 0x12, 0x34, 0x56, 0x78], 256);
  return buffer;
}
