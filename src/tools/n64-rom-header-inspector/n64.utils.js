const FORMATS = {
  '80371240': { name: 'z64 (big-endian)', order: [0, 1, 2, 3] },
  '37804012': { name: 'v64 (byte-swapped)', order: [1, 0, 3, 2] },
  '40123780': { name: 'n64 (little-endian)', order: [3, 2, 1, 0] },
};

/** Parse a 64-byte Nintendo 64 ROM header after normalizing its byte order. */
export function parseHeader(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 64) {
    throw new Error('The file must contain at least 64 bytes for an N64 header.');
  }
  const input = new Uint8Array(buffer, 0, 64);
  const magic = Array.from(input.slice(0, 4), (byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const format = FORMATS[magic];
  if (!format) throw new Error('Unrecognized N64 ROM byte order.');
  const bytes = new Uint8Array(64);
  for (let i = 0; i < 64; i += 4) {
    format.order.forEach((offset, index) => { bytes[i + index] = input[i + offset]; });
  }
  const view = new DataView(bytes.buffer);
  const word = (offset) =>
    `0x${view.getUint32(offset).toString(16).toUpperCase().padStart(8, '0')}`;
  const character = (byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '');
  const text = (start, length) => Array.from(bytes.slice(start, start + length), character)
    .join('').trim();
  const code = (offset) => {
    const char = character(bytes[offset]);
    const hex = `0x${bytes[offset].toString(16).toUpperCase().padStart(2, '0')}`;
    return char ? `${char} (${hex})` : hex;
  };
  const regions = {
    0x37: 'Beta', 0x41: 'Asia', 0x42: 'Brazil', 0x43: 'China', 0x44: 'Germany',
    0x45: 'North America', 0x46: 'France', 0x49: 'Italy', 0x4a: 'Japan',
    0x4b: 'Korea', 0x50: 'Europe', 0x53: 'Spain', 0x55: 'Australia',
  };
  const region = regions[bytes[62]];
  return {
    Format: format.name,
    'Clock rate': word(4),
    'Boot address': word(8),
    'Libultra version': word(12),
    'Stored CRC1': word(16),
    'Stored CRC2': word(20),
    Title: text(32, 20) || '(empty)',
    Category: code(59),
    'Game ID': text(60, 2) || '(empty)',
    'Destination / region': `${code(62)}${region ? ` — ${region}` : ''}`,
    Version: code(63),
  };
}

/** Read just the header from a local file using FileReader. */
export function readHeader(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.onabort = () => reject(new Error('File read was aborted.'));
    reader.readAsArrayBuffer(file.slice(0, 64));
  });
}
