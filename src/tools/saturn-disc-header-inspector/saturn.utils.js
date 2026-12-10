const MAGIC = 'SEGA SEGASATURN ';
const AREAS = {
  J: 'Japan', T: 'Asia NTSC', U: 'North America', B: 'Central and South America NTSC',
  K: 'Korea', A: 'Asia PAL', E: 'Europe', L: 'Central and South America PAL',
};
const PERIPHERALS = {
  J: 'Control pad', A: 'Analog controller', M: 'Mouse', K: 'Keyboard',
  S: 'Steering controller', E: 'Mission stick', T: 'Multitap', G: 'Gun',
};

function field(bytes, start, length) {
  let end = start + length;
  while (end > start && (bytes[end - 1] === 0x20 || bytes[end - 1] === 0)) end -= 1;
  const value = bytes.subarray(start, end);
  if (!value.length || value.some((byte) => byte < 0x20 || byte > 0x7e)) return 'Unknown';
  return String.fromCharCode(...value);
}

function decodeCodes(value, codes) {
  if (value === 'Unknown') return value;
  return [...value].filter((code) => code !== ' ').map((code) => (
    codes[code] ? `${code} (${codes[code]})` : `${code} (Unknown)`
  )).join(', ') || 'Unknown';
}

function validDate(value) {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function hex32(value) {
  return `0x${value.toString(16).padStart(8, '0')}`;
}

/** Parse a 256-byte Saturn IP.BIN header. */
export function parseSaturnHeader(bytes) {
  if (!bytes.length) throw new Error('The selected file is empty.');
  if (bytes.length < 256) throw new Error('The selected file must contain at least 256 bytes.');
  const magic = String.fromCharCode(...bytes.subarray(0, 16));
  if (magic !== MAGIC) {
    return {
      valid: false, magic: 'Unknown', maker: 'Unknown', product: 'Unknown',
      version: 'Unknown', date: 'Unknown', device: 'Unknown', area: 'Unknown',
      discNumber: 'Unknown', discCount: 'Unknown', peripherals: 'Unknown', title: 'Unknown',
      ipSize: 'Unknown', masterStack: 'Unknown', slaveStack: 'Unknown',
      firstReadAddress: 'Unknown', firstReadSize: 'Unknown',
    };
  }
  const date = field(bytes, 0x30, 8);
  const device = field(bytes, 0x38, 8);
  const disc = /^CD-(\d{1,2})\/(\d{1,2})$/.exec(device);
  const discNumber = disc ? Number(disc[1]) : 0;
  const discCount = disc ? Number(disc[2]) : 0;
  const validDisc = discNumber >= 1 && discCount >= 1 && discNumber <= discCount;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ipSize = view.getUint32(0xe0, false);
  // Accept up to 0x8000 bytes of IP data, in 0x800-byte sectors.
  const validIpSize = ipSize > 0 && ipSize <= 0x8000 && ipSize % 0x800 === 0;
  return {
    valid: true,
    magic: MAGIC.trimEnd(),
    maker: field(bytes, 0x10, 16),
    product: field(bytes, 0x20, 10),
    version: field(bytes, 0x2a, 6),
    date: validDate(date) ? date : 'Unknown',
    device,
    discNumber: validDisc ? discNumber : 'Unknown',
    discCount: validDisc ? discCount : 'Unknown',
    area: decodeCodes(field(bytes, 0x40, 16), AREAS),
    peripherals: decodeCodes(field(bytes, 0x50, 16), PERIPHERALS),
    title: field(bytes, 0x60, 112),
    ipSize: validIpSize ? hex32(ipSize) : 'Unknown',
    masterStack: hex32(view.getUint32(0xe4, false)),
    slaveStack: hex32(view.getUint32(0xe8, false)),
    firstReadAddress: hex32(view.getUint32(0xf0, false)),
    firstReadSize: hex32(view.getUint32(0xf4, false)),
  };
}

function readBytes(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsArrayBuffer(blob);
  });
}

/** Read only the sync prefix and the 256-byte user-data header from a file. */
export async function readSaturnHeader(file) {
  if (file.size === 0) throw new Error('The selected file is empty.');
  if (file.size < 256) throw new Error('The selected file must contain at least 256 bytes.');
  const prefix = await readBytes(file.slice(0, 16));
  const raw = prefix[0] === 0 && prefix[11] === 0 &&
    prefix.subarray(1, 11).every((byte) => byte === 0xff);
  const offset = raw ? 16 : 0;
  if (file.size < offset + 256) {
    throw new Error('The selected file must contain at least 256 bytes of header data.');
  }
  return parseSaturnHeader(await readBytes(file.slice(offset, offset + 256)));
}
