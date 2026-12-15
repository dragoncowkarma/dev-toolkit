const IMAGE_SIZES = new Map([
  [174848, 35], [175531, 35], [196608, 40], [197376, 40],
]);
const FILE_TYPES = ['DEL', 'SEQ', 'PRG', 'USR', 'REL'];
const SECTOR_ERRORS = {
  0x02: 'header block not found',
  0x03: 'sync sequence not found',
  0x04: 'data block not found',
  0x05: 'data checksum error',
  0x06: 'write verify error on format',
  0x07: 'write verify error',
  0x08: 'write protect on',
  0x09: 'header checksum error',
  0x0a: 'write error',
  0x0b: 'disk ID mismatch',
  0x0f: 'drive not ready',
};

/** Return the number of sectors in a 1541 track. */
export function sectorsOnTrack(track) {
  if (!Number.isInteger(track) || track < 1 || track > 40) return 0;
  if (track <= 17) return 21;
  if (track <= 24) return 19;
  if (track <= 30) return 18;
  return 17;
}

/** Return the byte offset for a valid track and sector, or throw. */
export function sectorOffset(track, sector, tracks = 40) {
  if (!Number.isInteger(track) || track < 1 || track > tracks ||
      !Number.isInteger(sector) || sector < 0 || sector >= sectorsOnTrack(track)) {
    throw new Error(`Invalid track/sector ${track}/${sector}`);
  }
  let sectors = sector;
  for (let current = 1; current < track; current += 1) sectors += sectorsOnTrack(current);
  return sectors * 256;
}

// Render printable PETSCII characters; retain unfamiliar graphics as replacement characters.
function petscii(bytes) {
  return Array.from(bytes, (byte) => {
    if (byte === 0xa0 || byte === 0x20) return ' ';
    if (byte >= 0xc1 && byte <= 0xda) return String.fromCharCode(byte - 0x80);
    if (byte >= 0x20 && byte <= 0x5a) return String.fromCharCode(byte);
    if (byte === 0x5c) return '£';
    if (byte === 0x5e) return '↑';
    if (byte === 0x5f) return '←';
    return '�';
  }).join('').trimEnd();
}

function inspectHeader(bytes, bam) {
  const fields = [
    { field: 'Directory start link', offset: 0x00, expected: [18, 1] },
    { field: 'DOS version', offset: 0x02, expected: [0x41] },
    { field: 'Disk name padding', offset: 0xa0, expected: [0xa0, 0xa0] },
    { field: 'Disk ID padding', offset: 0xa4, expected: [0xa0] },
    { field: 'DOS type', offset: 0xa5, expected: [0x32, 0x41] },
    { field: 'DOS type padding', offset: 0xa7, expected: [0xa0, 0xa0, 0xa0, 0xa0] },
  ];
  return fields.flatMap(({ field, offset, expected }) => {
    const observed = Array.from(bytes.subarray(bam + offset, bam + offset + expected.length));
    return observed.some((value, index) => value !== expected[index])
      ? [{ field, offset, observed, expected }] : [];
  });
}

function inspectChain(bytes, tracks, startTrack, startSector, visitSector, countBytes = true) {
  const visited = new Set();
  const sectorLimit = (tracks === 35 ? 174848 : 196608) / 256;
  let track = startTrack;
  let sector = startSector;
  while (track !== 0) {
    let offset;
    try {
      offset = sectorOffset(track, sector, tracks);
    } catch {
      return { chainBlocks: null, byteSize: null,
        chainWarning: `Invalid file link ${track}/${sector}.` };
    }
    if (visited.has(offset)) {
      return { chainBlocks: null, byteSize: null,
        chainWarning: `File chain loop at ${track}/${sector}.` };
    }
    if (visited.size >= sectorLimit) {
      return { chainBlocks: null, byteSize: null,
        chainWarning: 'File chain exceeds the image sector count.' };
    }
    visited.add(offset);
    visitSector(track, sector);
    const nextTrack = bytes[offset];
    const nextSector = bytes[offset + 1];
    if (nextTrack === 0 && countBytes) {
      // Index 1 represents an empty file only when its chain has exactly one block.
      if (nextSector < 2 && !(nextSector === 1 && visited.size === 1)) {
        return { chainBlocks: visited.size, byteSize: null,
          chainWarning: `Invalid final sector byte count ${nextSector} at ${track}/${sector}.` };
      }
      return { chainBlocks: visited.size, byteSize: (visited.size - 1) * 254 + nextSector - 1,
        chainWarning: null };
    }
    track = nextTrack;
    sector = nextSector;
  }
  return { chainBlocks: visited.size, byteSize: countBytes ? null : undefined, chainWarning: null };
}

function inspectGeos(bytes, tracks, file, visitSector) {
  const warnings = [];
  let blocks = 0;
  let byteSize = 0;
  const visitBlock = (track, sector, label) => {
    try {
      const offset = sectorOffset(track, sector, tracks);
      visitSector(track, sector);
      blocks += 1;
      return offset;
    } catch {
      warnings.push(`Invalid ${label} ${track}/${sector}.`);
      return null;
    }
  };
  visitBlock(file.geos.infoTrack, file.geos.infoSector, 'GEOS info block');
  if (file.geos.structure === 1) {
    const index = visitBlock(file.startTrack, file.startSector, 'VLIR index block');
    if (index !== null) {
      for (let record = 0; record < 127; record += 1) {
        const track = bytes[index + 2 + record * 2];
        const sector = bytes[index + 3 + record * 2];
        if (track === 0) {
          if (sector !== 0 && sector !== 255) {
            warnings.push(`Invalid VLIR record ${record} link ${track}/${sector}.`);
          }
          continue;
        }
        const chain = inspectChain(bytes, tracks, track, sector, visitSector);
        if (chain.chainWarning) warnings.push(`VLIR record ${record}: ${chain.chainWarning}`);
        else {
          blocks += chain.chainBlocks;
          byteSize += chain.byteSize;
        }
      }
    }
  } else if (file.geos.structure === 0) {
    const chain = inspectChain(bytes, tracks, file.startTrack, file.startSector, visitSector);
    if (chain.chainWarning) warnings.push(chain.chainWarning);
    else {
      blocks += chain.chainBlocks;
      byteSize = chain.byteSize;
    }
  } else {
    warnings.push(`Unknown GEOS structure ${file.geos.structure}.`);
  }
  return { chainBlocks: warnings.length ? null : blocks,
    byteSize: warnings.length ? null : byteSize,
    chainWarning: warnings.join(' ') || null };
}

/** Inspect a D64 image and its optional trailing sector error bytes. */
export function inspectD64(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const tracks = IMAGE_SIZES.get(bytes.length);
  if (!tracks) throw new Error(`Unsupported D64 image size: ${bytes.length} bytes.`);
  const hasErrorBytes = bytes.length === 175531 || bytes.length === 197376;
  const badSectors = [];
  if (hasErrorBytes) {
    let errorOffset = tracks === 35 ? 174848 : 196608;
    for (let errorTrack = 1; errorTrack <= tracks; errorTrack += 1) {
      for (let errorSector = 0; errorSector < sectorsOnTrack(errorTrack); errorSector += 1) {
        const code = bytes[errorOffset++];
        if (code > 1) {
          badSectors.push({
            track: errorTrack, sector: errorSector, code, name: SECTOR_ERRORS[code] ?? 'unknown',
          });
        }
      }
    }
  }
  const bam = sectorOffset(18, 0, tracks);
  const freeBlocks = Array.from({ length: 35 }, (_, index) => ({
    track: index + 1, free: bytes[bam + 4 + index * 4],
  }));
  const bamMismatches = freeBlocks.flatMap(({ track, free }) => {
    const sectorCount = sectorsOnTrack(track);
    const bitmapOffset = bam + 5 + (track - 1) * 4;
    let bitmapFree = 0;
    for (let sector = 0; sector < sectorCount; sector += 1) {
      bitmapFree += (bytes[bitmapOffset + Math.floor(sector / 8)] >> (sector % 8)) & 1;
    }
    return free !== bitmapFree || free > sectorCount
      ? [{ track, free, bitmapFree, sectorCount }] : [];
  });
  const bamWarning = bamMismatches.length
    ? `BAM free counts disagree with allocation bitmaps on track(s): ${
      bamMismatches.map(({ track }) => track).join(', ')}.` : '';
  const totalFree = freeBlocks.reduce((sum, entry) => (
    entry.track === 18 ? sum : sum + entry.free
  ), 0);
  const files = [];
  const directoryWarnings = [];
  const namesByType = new Map();
  const sectorOwners = new Map();
  const visited = new Set();
  let ownershipIncomplete = badSectors.length > 0;
  let track = 18;
  let sector = 1;
  let directoryWarning = '';
  while (track !== 0) {
    let offset;
    try {
      offset = sectorOffset(track, sector, tracks);
    } catch {
      directoryWarning = `Invalid directory link ${track}/${sector}.`;
      break;
    }
    const key = `${track}/${sector}`;
    if (visited.has(key)) {
      directoryWarning = `Directory loop at ${key}.`;
      break;
    }
    if (visited.size >= 18) {
      directoryWarning = 'Directory exceeds the 18-sector limit.';
      break;
    }
    visited.add(key);
    for (let index = 0; index < 8; index += 1) {
      const entry = offset + index * 32;
      const type = bytes[entry + 2];
      if (type === 0) continue;
      const typeCode = type & 0x0f;
      const entryIndex = files.length;
      const nameBytes = bytes.subarray(entry + 5, entry + 21);
      const nameKey = `${typeCode}:${Array.from(nameBytes).join(',')}`;
      const previousIndexes = namesByType.get(nameKey) ?? [];
      for (const previousIndex of previousIndexes) {
        directoryWarnings.push({ kind: 'duplicate', indexes: [previousIndex, entryIndex] });
      }
      previousIndexes.push(entryIndex);
      namesByType.set(nameKey, previousIndexes);
      if (typeCode > 4) {
        directoryWarnings.push({ kind: 'unknownType', index: entryIndex, code: typeCode });
      }
      const file = {
        type: FILE_TYPES[type & 7] ?? `Unknown (${type & 7})`,
        locked: Boolean(type & 0x40), closed: Boolean(type & 0x80),
        startTrack: bytes[entry + 3], startSector: bytes[entry + 4],
        name: petscii(nameBytes),
        blocks: bytes[entry + 30] | (bytes[entry + 31] << 8),
      };
      const geosType = bytes[entry + 24];
      if (file.type !== 'REL' && geosType) {
        file.geos = {
          infoTrack: bytes[entry + 21], infoSector: bytes[entry + 22],
          structure: bytes[entry + 23], type: geosType,
        };
      }
      const recordSector = (chainTrack, chainSector) => {
        const key = `${chainTrack}/${chainSector}`;
        if (!sectorOwners.has(key)) {
          sectorOwners.set(key, { track: chainTrack, sector: chainSector, files: [] });
        }
        sectorOwners.get(key).files.push(file.name);
      };
      Object.assign(file, file.geos
        ? inspectGeos(bytes, tracks, file, recordSector)
        : inspectChain(bytes, tracks, file.startTrack, file.startSector, recordSector));
      file.loadAddress = null;
      if (typeCode === 2 && file.byteSize >= 2 && file.startTrack !== 0 &&
          (!file.geos || file.geos.structure === 0) &&
          !badSectors.some(({ track, sector }) => (
            track === file.startTrack && sector === file.startSector
          ))) {
        const data = sectorOffset(file.startTrack, file.startSector, tracks);
        file.loadAddress = bytes[data + 2] | (bytes[data + 3] << 8);
      }
      if (file.chainWarning || (type & 7) > 4) ownershipIncomplete = true;
      if (file.type === 'REL') {
        file.sideSectorTrack = bytes[entry + 0x15];
        file.sideSectorSector = bytes[entry + 0x16];
        file.recordLength = bytes[entry + 0x17];
        file.recordLengthWarning = file.recordLength === 0 ? 'Invalid REL record length 0.' : null;
        const sideChain = file.sideSectorTrack === 0
          ? { chainBlocks: null, chainWarning: 'Invalid side-sector link 0/' +
              `${file.sideSectorSector}.` }
          : inspectChain(
            bytes, tracks, file.sideSectorTrack, file.sideSectorSector, recordSector, false,
          );
        if (sideChain.chainWarning) ownershipIncomplete = true;
        file.sideSectorBlocks = sideChain.chainBlocks;
        file.sideSectorWarning = sideChain.chainWarning
          ?.replace('file link', 'side-sector link').replace('File chain', 'Side-sector chain')
          ?? null;
      }
      files.push(file);
    }
    track = bytes[offset];
    sector = bytes[offset + 1];
  }
  if (directoryWarning) ownershipIncomplete = true;
  const orphanSectors = [];
  if (!ownershipIncomplete) {
    for (let orphanTrack = 1; orphanTrack <= 35; orphanTrack += 1) {
      for (let orphanSector = 0; orphanSector < sectorsOnTrack(orphanTrack); orphanSector += 1) {
        const key = `${orphanTrack}/${orphanSector}`;
        const bitmap = bytes[bam + 5 + (orphanTrack - 1) * 4 + Math.floor(orphanSector / 8)];
        if (!(bitmap & (1 << (orphanSector % 8))) && key !== '18/0' &&
            !visited.has(key) && !sectorOwners.has(key)) {
          orphanSectors.push({ track: orphanTrack, sector: orphanSector });
        }
      }
    }
  }
  const crossLinkedSectors = [...sectorOwners.values()].filter((entry) => entry.files.length > 1);
  // The standard BAM has allocation bitmaps only for tracks 1–35.
  const freeChainSectors = [...sectorOwners.values()].filter(({ track, sector }) => (
    track !== 18 && track <= 35 &&
    (bytes[bam + 5 + (track - 1) * 4 + Math.floor(sector / 8)] & (1 << (sector % 8)))
  ));
  return {
    tracks, hasErrorBytes, badSectors,
    name: petscii(bytes.subarray(bam + 0x90, bam + 0xa0)),
    id: petscii(bytes.subarray(bam + 0xa2, bam + 0xa4)),
    dosType: petscii(bytes.subarray(bam + 0xa5, bam + 0xa7)),
    freeBlocks, totalFree, bamMismatches, bamWarning, headerWarnings: inspectHeader(bytes, bam),
    files, directoryWarning, directoryWarnings,
    crossLinkedSectors, freeChainSectors, orphanSectors, ownershipIncomplete,
  };
}
