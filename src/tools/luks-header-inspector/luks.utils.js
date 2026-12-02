const MAGIC = [0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe];
const LUKS1_SIZE = 592;
const LUKS2_SIZE = 4096;
export const MAX_LUKS2_HEADER_SIZE = 4 * 1024 * 1024;

function readString(bytes, offset, length) {
  const field = bytes.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end < 0 ? field : field.subarray(0, end));
}

/** Parse the fixed binary portion of a LUKS header.
 * @param {ArrayBuffer} buffer Header bytes.
 * @returns {object} Decoded header fields.
 */
export function parseLuksHeader(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8) throw new Error('File is too short to contain a LUKS header.');
  if (!MAGIC.every((byte, index) => bytes[index] === byte)) {
    throw new Error('Invalid LUKS magic.');
  }
  const view = new DataView(buffer);
  const version = view.getUint16(6, false);
  if (version !== 1 && version !== 2) throw new Error(`Unsupported LUKS version: ${version}.`);
  const minimum = version === 1 ? LUKS1_SIZE : LUKS2_SIZE;
  if (bytes.length < minimum) throw new Error(`LUKS${version} header is truncated.`);
  if (version === 1) {
    const slots = Array.from({ length: 8 }, (_, index) => {
      const state = view.getUint32(208 + index * 48, false);
      if (state === 0x00ac71f3) return 'Active';
      if (state === 0x0000dead) return 'Disabled';
      return `Unknown (0x${state.toString(16).padStart(8, '0')})`;
    });
    return {
      version, cipherName: readString(bytes, 8, 32), cipherMode: readString(bytes, 40, 32),
      hashSpec: readString(bytes, 72, 32), payloadOffset: view.getUint32(104, false),
      keyBytes: view.getUint32(108, false), uuid: readString(bytes, 168, 40), slots,
    };
  }
  const headerSize = view.getBigUint64(8, false);
  if (headerSize < BigInt(LUKS2_SIZE)) throw new Error('Invalid LUKS2 header size.');
  return {
    version, headerSize, sequenceId: view.getBigUint64(16, false),
    label: readString(bytes, 24, 48), checksumAlgorithm: readString(bytes, 72, 32),
    uuid: readString(bytes, 168, 40), jsonLength: headerSize - BigInt(LUKS2_SIZE),
  };
}

/** Parse the bounded JSON metadata area of a LUKS2 header. */
export function parseLuks2Metadata(buffer, headerSize) {
  if (headerSize > BigInt(MAX_LUKS2_HEADER_SIZE)) {
    throw new Error('LUKS2 header size exceeds the 4 MiB limit.');
  }
  if (headerSize > BigInt(buffer.byteLength)) {
    throw new Error('LUKS2 JSON area is truncated.');
  }
  if (headerSize < BigInt(LUKS2_SIZE)) throw new Error('Invalid LUKS2 header size.');
  const bytes = new Uint8Array(buffer, LUKS2_SIZE, Number(headerSize) - LUKS2_SIZE);
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end -= 1;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
    const metadata = JSON.parse(json);
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      throw new Error('Metadata must be an object.');
    }
    return metadata;
  } catch {
    throw new Error('Invalid LUKS2 JSON metadata.');
  }
}
