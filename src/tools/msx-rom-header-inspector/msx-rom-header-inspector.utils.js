export const HEADER_OFFSETS = [0x0000, 0x4000, 0x8000];
const POINTER_NAMES = ['INIT', 'STATEMENT', 'DEVICE', 'TEXT'];
const HEADER_SIZE = 16;
const PAGE_SIZE = 0x4000;

/** Parse a candidate header without inferring missing bytes.
 * @param {Uint8Array} bytes - At most 16 header bytes.
 * @param {number} offset - Header position in the file.
 * @returns {object} Candidate signature and decoded fields.
 */
export function parseHeader(bytes, offset) {
  const signature = bytes.length < 2 ? null : bytes[0] === 0x41 && bytes[1] === 0x42;
  const pointers = Object.fromEntries(POINTER_NAMES.map((name, index) => {
    const position = 2 + index * 2;
    const value = signature && bytes.length > position + 1
      ? bytes[position] | (bytes[position + 1] << 8) : null;
    return [name, {
      value,
      outsidePage: value === null || value === 0 ? null
        : value < offset || value >= offset + PAGE_SIZE,
    }];
  }));
  const reserved = signature
    ? Array.from({ length: 6 }, (_, index) => bytes[10 + index] ?? null) : null;
  const reservedZero = reserved === null || reserved.includes(null)
    ? null : reserved.every((byte) => byte === 0);
  const values = POINTER_NAMES.map((name) => pointers[name].value);
  let status = 'unknown';
  if (signature && values.every((value) => value !== null)) {
    if (values.every((value) => value === 0)) status = 'unusable';
    else if (values.slice(0, 3).every((value) => value === 0)) status = 'basic';
    else status = 'valid';
  }
  return { offset, signature, pointers, reserved, reservedZero, status };
}

function readSlice(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.onabort = () => reject(new Error('File reading was aborted.'));
    reader.readAsArrayBuffer(blob);
  });
}

/** Inspect only the candidate header slices of a ROM.
 * @param {Blob} file - Selected ROM.
 * @returns {Promise<object>} File size, alignment and candidate headers.
 */
export async function inspectRom(file) {
  const candidates = await Promise.all(HEADER_OFFSETS.map(async (offset) => {
    const bytes = await readSlice(file.slice(offset, offset + HEADER_SIZE));
    return parseHeader(bytes, offset);
  }));
  return {
    size: file.size,
    aligned8: file.size % 8192 === 0,
    aligned16: file.size % 16384 === 0,
    candidates,
  };
}
