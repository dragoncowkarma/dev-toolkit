const MAGIC = 0xff744f63;
const FANOUT_BYTES = 256 * 4;
const TRAILER_BYTES = 40;
/** Maximum number of entries the inspector will decode for display. */
export const MAX_ENTRIES = 1000;

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Read an uploaded index as an ArrayBuffer. @param {File} file @returns {Promise<ArrayBuffer>} */
export function readIndexFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.onabort = () => reject(new Error('File read was aborted.'));
    reader.readAsArrayBuffer(file);
  });
}

/** Parse and verify a Git SHA-1 pack index without throwing on malformed input.
 * @param {ArrayBuffer} buffer Index contents.
 * @param {number} limit Maximum entries to display.
 * @returns {Promise<object>} Parsed index or an error.
 */
export async function parsePackIndex(buffer, limit = 100) {
  try {
    const view = new DataView(buffer);
    const size = view.byteLength;
    const requireBytes = (start, length) => {
      if (start < 0 || length < 0 || start + length > size) {
        throw new Error('Truncated or invalid index file.');
      }
    };
    requireBytes(0, 4);
    const first = view.getUint32(0);
    const isV2 = first === MAGIC;
    if (isV2) {
      requireBytes(0, 8);
      if (view.getUint32(4) !== 2) throw new Error('Unsupported index version.');
    } else if (first > Math.floor((size - FANOUT_BYTES - TRAILER_BYTES) / 24)) {
      throw new Error('Invalid index magic or legacy fanout.');
    }
    const fanoutStart = isV2 ? 8 : 0;
    requireBytes(fanoutStart, FANOUT_BYTES);
    const fanout = [];
    for (let i = 0; i < 256; i += 1) {
      const count = view.getUint32(fanoutStart + i * 4);
      if (i && count < fanout[i - 1]) throw new Error('Non-monotonic fanout table.');
      fanout.push(count);
    }
    const count = fanout[255];
    const tablesStart = fanoutStart + FANOUT_BYTES;
    const entries = [];
    if (isV2) {
      const crcStart = tablesStart + count * 20;
      const offsetStart = crcStart + count * 4;
      const largeStart = offsetStart + count * 4;
      requireBytes(tablesStart, count * 28 + TRAILER_BYTES);
      const largeBytes = size - TRAILER_BYTES - largeStart;
      if (largeBytes % 8 !== 0) throw new Error('Invalid large-offset table length.');
      const largeCount = largeBytes / 8;
      const displayCount = Math.min(count, MAX_ENTRIES,
        Number.isFinite(Number(limit)) ? Math.max(0, Math.floor(Number(limit))) : 0);
      for (let i = 0; i < count; i += 1) {
        const raw = view.getUint32(offsetStart + i * 4);
        const largeIndex = raw & 0x7fffffff;
        if (raw >= 0x80000000 && largeIndex >= largeCount) {
          throw new Error('Invalid large-offset table reference.');
        }
        if (i >= displayCount) continue;
        const offset = raw >= 0x80000000
          ? view.getBigUint64(largeStart + largeIndex * 8).toString()
          : String(raw);
        entries.push({
          sha1: hex(new Uint8Array(buffer, tablesStart + i * 20, 20)),
          crc32: view.getUint32(crcStart + i * 4).toString(16).padStart(8, '0'),
          offset,
        });
      }
    } else if (size !== tablesStart + count * 24 + TRAILER_BYTES) {
      throw new Error('Truncated or invalid legacy index file.');
    }
    requireBytes(size - TRAILER_BYTES, TRAILER_BYTES);
    const packChecksum = hex(new Uint8Array(buffer, size - 40, 20));
    const indexChecksum = hex(new Uint8Array(buffer, size - 20, 20));
    if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-1 is unavailable.');
    // Hash a zero-copy view so large indexes are not duplicated in memory.
    const hashed = new Uint8Array(buffer, 0, size - 20);
    const digest = await globalThis.crypto.subtle.digest('SHA-1', hashed);
    return {
      version: isV2 ? 2 : 1, fanout, count, entries, packChecksum, indexChecksum,
      checksumValid: hex(new Uint8Array(digest)) === indexChecksum,
    };
  } catch (error) {
    return { error: error.message || 'Invalid index file.' };
  }
}
