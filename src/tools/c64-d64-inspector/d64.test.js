import { describe, expect, it } from 'vitest';
import { inspectD64, sectorOffset, sectorsOnTrack } from './d64.js';

function disk(size = 174848) {
  const bytes = new Uint8Array(size);
  const bam = sectorOffset(18, 0);
  bytes.set([18, 1, 0x41], bam);
  bytes.fill(0xa0, bam + 0xa0, bam + 0xa2);
  bytes[bam + 0xa4] = 0xa0;
  bytes.set([0x32, 0x41], bam + 0xa5);
  bytes.fill(0xa0, bam + 0xa7, bam + 0xab);
  return bytes;
}

function nameAt(bytes, offset, name, length) {
  bytes.fill(0xa0, offset, offset + length);
  bytes.set(Array.from(name, (char) => char.charCodeAt(0)), offset);
}

describe('D64 parser', () => {
  it('reports duplicate raw PETSCII names and types across directory sectors', () => {
    const bytes = disk();
    const first = sectorOffset(18, 1);
    const second = sectorOffset(18, 2);
    bytes.set([18, 2], first);
    bytes[first + 2] = 0x82;
    nameAt(bytes, first + 5, 'SAME', 16);
    bytes[second + 2] = 0xc2;
    nameAt(bytes, second + 5, 'SAME', 16);
    bytes[second + 34] = 0x81;
    nameAt(bytes, second + 37, 'SAME', 16);
    bytes[second + 66] = 0x82;
    nameAt(bytes, second + 69, 'SAME', 16);
    bytes[second + 69] = 0xd3; // Renders as S, but is a different PETSCII byte.
    expect(inspectD64(bytes).directoryWarnings).toEqual([
      { kind: 'duplicate', indexes: [0, 1] },
    ]);
  });

  it('reports all unknown low-nibble type codes without rejecting the image', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    for (let code = 5; code <= 15; code += 1) {
      const sector = code < 13 ? entry : sectorOffset(18, 2);
      const slot = code < 13 ? code - 5 : code - 13;
      bytes[sector + slot * 32 + 2] = 0x80 | code;
      bytes[sector + slot * 32 + 5] = code;
    }
    bytes.set([18, 2], entry);
    const result = inspectD64(bytes);
    expect(result.files).toHaveLength(11);
    expect(result.directoryWarnings).toEqual(Array.from({ length: 11 }, (_, index) => ({
      kind: 'unknownType', index, code: index + 5,
    })));
  });

  it('accepts valid headers and extended BAM data on 40-track images', () => {
    expect(inspectD64(disk()).headerWarnings).toEqual([]);
    const bytes = disk(196608);
    bytes.fill(0x55, sectorOffset(18, 0) + 0xac, sectorOffset(18, 0) + 0xc0);
    expect(inspectD64(bytes).headerWarnings).toEqual([]);
  });

  it.each([
    ['DOS version', 0x02, [0x42], [0x41]],
    ['DOS type', 0xa5, [0x33, 0x41], [0x32, 0x41]],
    ['Disk name padding', 0xa0, [0, 0xa0], [0xa0, 0xa0]],
    ['Disk ID padding', 0xa4, [0], [0xa0]],
    ['DOS type padding', 0xa7, [0, 0xa0, 0xa0, 0xa0], [0xa0, 0xa0, 0xa0, 0xa0]],
    ['Directory start link', 0, [18, 2], [18, 1]],
  ])('reports an invalid %s without throwing', (field, offset, observed, expected) => {
    const bytes = disk();
    bytes.set(observed, sectorOffset(18, 0) + offset);
    expect(inspectD64(bytes).headerWarnings).toEqual([{ field, offset, observed, expected }]);
  });

  it('accepts only the four supported image sizes', () => {
    for (const size of [174848, 175531, 196608, 197376]) {
      expect(inspectD64(disk(size)).tracks).toBe(size < 196608 ? 35 : 40);
    }
    expect(() => inspectD64(disk(174849))).toThrow(/Unsupported D64 image size: 174849/);
  });

  it('computes sector offsets at every zone boundary and rejects invalid addresses', () => {
    expect([1, 17, 18, 24, 25, 30, 31, 40].map(sectorsOnTrack))
      .toEqual([21, 21, 19, 19, 18, 18, 17, 17]);
    expect([1, 18, 25, 31, 36, 40].map((track) => sectorOffset(track, 0)))
      .toEqual([0, 91392, 125440, 153088, 174848, 192256]);
    expect(sectorOffset(40, 16)).toBe(196352);
    expect(() => sectorOffset(18, 19)).toThrow(/Invalid/);
    expect(() => sectorOffset(36, 0, 35)).toThrow(/Invalid/);
  });

  it.each([[175531, 174848, 35], [197376, 196608, 40]])(
    'maps error bytes to sectors in a %i-byte image', (size, tableOffset, tracks) => {
      const bytes = disk(size);
      bytes.fill(1, tableOffset);
      const setError = (track, sector, code) => {
        bytes[tableOffset + sectorOffset(track, sector) / 256] = code;
      };
      setError(1, 0, 0x02);
      setError(18, 0, 0x05);
      setError(tracks, 16, 0x0b);
      expect(inspectD64(bytes).badSectors).toEqual([
        { track: 1, sector: 0, code: 2, name: 'header block not found' },
        { track: 18, sector: 0, code: 5, name: 'data checksum error' },
        { track: tracks, sector: 16, code: 11, name: 'disk ID mismatch' },
      ]);
    },
  );

  it('accepts both OK codes and reports unknown error codes', () => {
    const bytes = disk(175531);
    bytes.fill(1, 174848);
    bytes[174848] = 0;
    expect(inspectD64(bytes).badSectors).toEqual([]);
    bytes[174849] = 0xfe;
    expect(inspectD64(bytes).badSectors).toEqual([
      { track: 1, sector: 1, code: 0xfe, name: 'unknown' },
    ]);
    expect(inspectD64(disk()).badSectors).toEqual([]);
  });

  it('reads BAM fields and excludes track 18 from the free total', () => {
    const bytes = disk(197376);
    const bam = sectorOffset(18, 0);
    nameAt(bytes, bam + 0x90, 'DISK', 16);
    nameAt(bytes, bam + 0xa2, 'ID', 2);
    nameAt(bytes, bam + 0xa5, '2A', 2);
    bytes[bam + 4] = 12;
    bytes[bam + 4 + 17 * 4] = 7;
    bytes[bam + 4 + 34 * 4] = 3;
    const result = inspectD64(bytes);
    expect(result).toMatchObject({ name: 'DISK', id: 'ID', dosType: '2A', totalFree: 15,
      hasErrorBytes: true });
    expect(result.freeBlocks[17]).toEqual({ track: 18, free: 7 });
  });

  it('validates BAM counts using only bitmap bits for actual sectors', () => {
    const bytes = disk();
    const bam = sectorOffset(18, 0);
    for (const track of [1, 18, 25, 35]) {
      const offset = bam + 4 + (track - 1) * 4;
      bytes[offset] = sectorsOnTrack(track);
      bytes.fill(0xff, offset + 1, offset + 4);
    }
    expect(inspectD64(bytes)).toMatchObject({ bamMismatches: [], bamWarning: '' });
    bytes[bam + 4] = 20;
    const result = inspectD64(bytes);
    expect(result.bamMismatches).toEqual([
      { track: 1, free: 20, bitmapFree: 21, sectorCount: 21 },
    ]);
    expect(result.bamWarning).toMatch(/track\(s\): 1\./);
  });

  it('warns when a BAM count exceeds the number of sectors', () => {
    const bytes = disk();
    bytes[sectorOffset(18, 0) + 4 + 17 * 4] = 20;
    const result = inspectD64(bytes);
    expect(result.bamMismatches).toEqual([
      { track: 18, free: 20, bitmapFree: 0, sectorCount: 19 },
    ]);
    expect(result.bamWarning).toContain('18');
  });

  it('follows directory links and parses entry flags, names and little-endian blocks', () => {
    const bytes = disk();
    const first = sectorOffset(18, 1);
    const second = sectorOffset(18, 2);
    bytes[first] = 18;
    bytes[first + 1] = 2;
    bytes[first + 2] = 0xc2;
    bytes[first + 3] = 1;
    bytes[first + 4] = 3;
    nameAt(bytes, first + 5, 'HELLO', 16);
    bytes[first + 30] = 0x34;
    bytes[first + 31] = 0x12;
    bytes[second + 2] = 1;
    nameAt(bytes, second + 5, 'NEXT', 16);
    bytes[sectorOffset(1, 3) + 1] = 1;
    const result = inspectD64(bytes);
    expect(result.files).toHaveLength(2);
    expect(result.files[0]).toEqual({ name: 'HELLO', type: 'PRG', locked: true, closed: true,
      startTrack: 1, startSector: 3, blocks: 0x1234, chainBlocks: 1, byteSize: 0,
      chainWarning: null, loadAddress: null });
    expect(result.files[1]).toMatchObject({ name: 'NEXT', type: 'SEQ', closed: false });
    expect(result.directoryWarning).toBe('');
  });

  it('reads PRG load addresses only from valid readable data', () => {
    const bytes = disk(175531);
    bytes.fill(1, 174848);
    const directory = sectorOffset(18, 1);
    for (let index = 0; index < 6; index += 1) {
      const entry = directory + index * 32;
      bytes[entry + 2] = index === 2 ? 0x81 : 0x82;
      bytes[entry + 3] = 1;
      bytes[entry + 4] = index === 3 ? 21 : index;
      const sector = sectorOffset(1, index);
      bytes.set([0, index === 4 ? 2 : 3, 1, 8], sector);
    }
    bytes.set([0, 0xc0], sectorOffset(1, 1) + 2);
    bytes[174848 + 5] = 4;
    const files = inspectD64(bytes).files;
    expect(files.map((file) => file.loadAddress)).toEqual([0x0801, 0xc000, null, null, null, null]);
    expect(files[4].byteSize).toBe(1);
    expect(files[3].byteSize).toBeNull();
  });

  it('does not interpret a GEOS VLIR index as a PRG load address', () => {
    expect(inspectD64(vlirDisk()).files[0]).toMatchObject({ loadAddress: null });
  });

  it('counts complete file chains independently of declared blocks', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    bytes[entry + 4] = 0;
    bytes[entry + 30] = 2;
    bytes[sectorOffset(1, 1) + 1] = 42;
    bytes[sectorOffset(1, 0)] = 1;
    bytes[sectorOffset(1, 0) + 1] = 1;
    expect(inspectD64(bytes).files[0]).toMatchObject({
      blocks: 2, chainBlocks: 2, byteSize: 295, chainWarning: null,
    });
    bytes[entry + 30] = 3;
    expect(inspectD64(bytes).files[0]).toMatchObject({
      blocks: 3, chainBlocks: 2, chainWarning: null,
    });
  });

  it('inspects REL side sectors and includes them in BAM allocation checks', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x84;
    bytes[entry + 3] = 1;
    nameAt(bytes, entry + 5, 'RELFILE', 16);
    bytes[entry + 0x15] = 2;
    bytes[entry + 0x16] = 1;
    bytes[entry + 0x17] = 80;
    bytes[sectorOffset(2, 1)] = 2;
    bytes[sectorOffset(2, 1) + 1] = 2;
    const bam = sectorOffset(18, 0);
    bytes[bam + 8] = 1;
    bytes[bam + 9] = 4;
    const result = inspectD64(bytes);
    expect(result.files[0]).toMatchObject({ recordLength: 80, recordLengthWarning: null,
      sideSectorTrack: 2, sideSectorSector: 1, sideSectorBlocks: 2, sideSectorWarning: null });
    expect(result.freeChainSectors).toEqual([{ track: 2, sector: 2, files: ['RELFILE'] }]);
  });

  it('inspects REL metadata when the GEOS type byte is nonzero', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x84;
    bytes[entry + 3] = 1;
    bytes[entry + 0x15] = 2;
    bytes[entry + 0x16] = 1;
    bytes[entry + 0x17] = 80;
    bytes[entry + 0x18] = 6;
    bytes[sectorOffset(1, 0) + 1] = 1;
    const file = inspectD64(bytes).files[0];
    expect(file).toMatchObject({ type: 'REL', chainBlocks: 1, chainWarning: null,
      sideSectorTrack: 2, sideSectorSector: 1, recordLength: 80,
      sideSectorBlocks: 1, sideSectorWarning: null });
    expect(file).not.toHaveProperty('geos');
  });

  it('reports invalid REL links, loops and zero record lengths', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x84;
    bytes[entry + 0x15] = 36;
    expect(inspectD64(bytes).files[0]).toMatchObject({ recordLengthWarning:
      'Invalid REL record length 0.', sideSectorBlocks: null,
    sideSectorWarning: 'Invalid side-sector link 36/0.' });
    bytes[entry + 0x15] = 2;
    bytes[sectorOffset(2, 0)] = 2;
    expect(inspectD64(bytes).files[0].sideSectorWarning).toBe('Side-sector chain loop at 2/0.');
    bytes[entry + 0x15] = 0;
    expect(inspectD64(bytes).files[0].sideSectorWarning).toBe('Invalid side-sector link 0/0.');
  });

  it('detects a REL side sector shared with another file', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x84;
    nameAt(bytes, entry + 5, 'RELFILE', 16);
    bytes[entry + 0x15] = 2;
    bytes[entry + 0x17] = 10;
    bytes[entry + 34] = 0x82;
    bytes[entry + 35] = 2;
    nameAt(bytes, entry + 37, 'OTHER', 16);
    expect(inspectD64(bytes).crossLinkedSectors).toEqual([
      { track: 2, sector: 0, files: ['RELFILE', 'OTHER'] },
    ]);
  });

  it('reports every shared chain sector, including valid prefixes of broken chains', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    for (const [index, name, start] of [[0, 'FIRST', 0], [1, 'SECOND', 1]]) {
      const offset = entry + index * 32;
      bytes[offset + 2] = 0x82;
      bytes[offset + 3] = 1;
      bytes[offset + 4] = start;
      nameAt(bytes, offset + 5, name, 16);
    }
    bytes[sectorOffset(1, 0)] = 1;
    bytes[sectorOffset(1, 0) + 1] = 1;
    bytes[sectorOffset(1, 1)] = 1;
    bytes[sectorOffset(1, 1) + 1] = 2;
    bytes[sectorOffset(1, 2)] = 1;
    bytes[sectorOffset(1, 2) + 1] = 1;
    const result = inspectD64(bytes);
    expect(result.crossLinkedSectors).toEqual([
      { track: 1, sector: 1, files: ['FIRST', 'SECOND'] },
      { track: 1, sector: 2, files: ['FIRST', 'SECOND'] },
    ]);
    expect(result.freeChainSectors).toEqual([]);
  });

  it('detects BAM-free chain sectors but excludes track 18 and extended tracks', () => {
    const bytes = disk(196608);
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    bytes[entry + 4] = 9;
    nameAt(bytes, entry + 5, 'FILE', 16);
    bytes[sectorOffset(1, 9)] = 18;
    bytes[sectorOffset(1, 9) + 1] = 2;
    bytes[sectorOffset(18, 2)] = 36;
    bytes[sectorOffset(18, 2) + 1] = 0;
    const bam = sectorOffset(18, 0);
    bytes[bam + 4] = 1;
    bytes[bam + 6] = 2;
    bytes[bam + 4 + 17 * 4] = 1;
    bytes[bam + 5 + 17 * 4] = 4;
    const result = inspectD64(bytes);
    expect(result.bamWarning).toBe('');
    expect(result.crossLinkedSectors).toEqual([]);
    expect(result.freeChainSectors).toEqual([{ track: 1, sector: 9, files: ['FILE'] }]);
    bytes[bam + 6] = 0;
    expect(inspectD64(bytes).freeChainSectors).toEqual([]);
  });

  it('reports loops and invalid file links without throwing', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    const first = sectorOffset(1, 0);
    bytes[first] = 1;
    expect(inspectD64(bytes).files[0]).toMatchObject({
      chainBlocks: null, chainWarning: 'File chain loop at 1/0.',
    });
    bytes[first] = 36;
    expect(inspectD64(bytes).files[0]).toMatchObject({
      chainBlocks: null, chainWarning: 'Invalid file link 36/0.',
    });
    bytes[first] = 1;
    bytes[first + 1] = 21;
    expect(inspectD64(bytes).files[0].chainWarning).toBe('Invalid file link 1/21.');
  });

  function vlirDisk() {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    bytes[entry + 4] = 0;
    nameAt(bytes, entry + 5, 'GEOS', 16);
    bytes[entry + 21] = 1;
    bytes[entry + 22] = 1;
    bytes[entry + 23] = 1;
    bytes[entry + 24] = 6;
    bytes[entry + 30] = 4;
    const index = sectorOffset(1, 0);
    bytes[index + 2] = 1;
    bytes[index + 3] = 2;
    bytes[index + 5] = 255;
    bytes[sectorOffset(1, 2)] = 1;
    bytes[sectorOffset(1, 2) + 1] = 3;
    bytes[sectorOffset(1, 3) + 1] = 10;
    bytes[index + 1] = 1;
    return bytes;
  }

  it('validates final byte counts and allows a single empty block', () => {
    const bytes = disk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    const first = sectorOffset(1, 0);
    bytes[first + 1] = 255;
    expect(inspectD64(bytes).files[0]).toMatchObject({ byteSize: 254, chainWarning: null });
    bytes[first + 1] = 1;
    expect(inspectD64(bytes).files[0]).toMatchObject({ byteSize: 0, chainWarning: null });
    bytes[first + 1] = 0;
    expect(inspectD64(bytes).files[0]).toMatchObject({ byteSize: null,
      chainWarning: 'Invalid final sector byte count 0 at 1/0.' });
    bytes[first] = 1;
    bytes[first + 1] = 1;
    bytes[sectorOffset(1, 1) + 1] = 1;
    expect(inspectD64(bytes).files[0]).toMatchObject({ byteSize: null,
      chainWarning: 'Invalid final sector byte count 1 at 1/1.' });
  });

  it('sums VLIR record sizes and rejects a record with an invalid final count', () => {
    const bytes = vlirDisk();
    const index = sectorOffset(1, 0);
    bytes[index + 4] = 1;
    bytes[index + 5] = 4;
    bytes[sectorOffset(1, 4) + 1] = 21;
    expect(inspectD64(bytes).files[0]).toMatchObject({ byteSize: 283, chainWarning: null });
    bytes[sectorOffset(1, 4) + 1] = 0;
    expect(inspectD64(bytes).files[0]).toMatchObject({ byteSize: null,
      chainWarning: 'VLIR record 1: Invalid final sector byte count 0 at 1/4.' });
  });

  it('counts VLIR index, info and record sectors and checks their allocation', () => {
    const bytes = vlirDisk();
    const entry = sectorOffset(18, 1);
    const second = entry + 32;
    bytes[second + 2] = 0x82;
    bytes[second + 3] = 1;
    bytes[second + 4] = 1;
    nameAt(bytes, second + 5, 'OTHER', 16);
    bytes[sectorOffset(18, 0) + 5] = (1 << 1) | (1 << 3);
    const result = inspectD64(bytes);
    expect(result.files[0]).toMatchObject({
      geos: { type: 6, structure: 1, infoTrack: 1, infoSector: 1 },
      blocks: 4, chainBlocks: 4, chainWarning: null,
    });
    expect(result.crossLinkedSectors).toContainEqual({
      track: 1, sector: 1, files: ['GEOS', 'OTHER'],
    });
    expect(result.freeChainSectors).toContainEqual({ track: 1, sector: 3, files: ['GEOS'] });
    expect(result.freeChainSectors).toContainEqual({
      track: 1, sector: 1, files: ['GEOS', 'OTHER'],
    });
  });

  it('reports VLIR record loops and continues checking other records', () => {
    const bytes = vlirDisk();
    bytes[sectorOffset(1, 3)] = 1;
    bytes[sectorOffset(1, 3) + 1] = 2;
    const index = sectorOffset(1, 0);
    bytes[index + 4] = 1;
    bytes[index + 5] = 4;
    bytes[sectorOffset(18, 0) + 5] = 1 << 4;
    const result = inspectD64(bytes);
    expect(result.files[0].chainWarning).toMatch(/VLIR record 0: File chain loop at 1\/2/);
    expect(result.files[0].chainBlocks).toBeNull();
    expect(result.ownershipIncomplete).toBe(true);
    expect(result.orphanSectors).toEqual([]);
    expect(result.freeChainSectors).toContainEqual({ track: 1, sector: 4, files: ['GEOS'] });
  });

  it('detects record sectors shared with another file', () => {
    const bytes = vlirDisk();
    const second = sectorOffset(18, 1) + 32;
    bytes[second + 2] = 0x82;
    bytes[second + 3] = 1;
    bytes[second + 4] = 3;
    nameAt(bytes, second + 5, 'OTHER', 16);
    expect(inspectD64(bytes).crossLinkedSectors).toContainEqual({
      track: 1, sector: 3, files: ['GEOS', 'OTHER'],
    });
  });

  it('counts GEOS sequential data and its info block', () => {
    const bytes = vlirDisk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 23] = 0;
    bytes[entry + 30] = 2;
    expect(inspectD64(bytes).files[0]).toMatchObject({
      geos: { type: 6, structure: 0 }, chainBlocks: 2, chainWarning: null,
    });
  });

  it('reports out-of-range and invalid VLIR record links without throwing', () => {
    const bytes = vlirDisk();
    const index = sectorOffset(1, 0);
    bytes[index + 2] = 36;
    bytes[index + 4] = 0;
    bytes[index + 5] = 2;
    expect(inspectD64(bytes).files[0].chainWarning).toMatch(
      /VLIR record 0: Invalid file link 36\/2.*Invalid VLIR record 1 link 0\/2/,
    );
  });

  it('keeps non-GEOS entries as ordinary chains', () => {
    const bytes = vlirDisk();
    bytes[sectorOffset(18, 1) + 24] = 0;
    expect(inspectD64(bytes).files[0]).toMatchObject({ chainBlocks: 1, chainWarning: null });
    expect(inspectD64(bytes).files[0]).not.toHaveProperty('geos');
  });

  it('reports loops, invalid links, and chains longer than 18 sectors', () => {
    const bytes = disk();
    const first = sectorOffset(18, 1);
    bytes[first] = 18;
    bytes[first + 1] = 1;
    expect(inspectD64(bytes).directoryWarning).toMatch(/loop/);
    bytes[first + 1] = 19;
    expect(inspectD64(bytes).directoryWarning).toMatch(/Invalid directory link 18\/19/);
    bytes[first] = 36;
    bytes[first + 1] = 0;
    expect(inspectD64(bytes).directoryWarning).toMatch(/Invalid directory link 36\/0/);
    for (let sector = 1; sector <= 18; sector += 1) {
      const offset = sectorOffset(18, sector);
      bytes[offset] = sector === 18 ? 19 : 18;
      bytes[offset + 1] = sector === 18 ? 0 : sector + 1;
    }
    expect(inspectD64(bytes).directoryWarning).toMatch(/18-sector limit/);
  });
});

function emptyAllocatedDisk() {
  const bytes = disk();
  const bam = sectorOffset(18, 0);
  for (let track = 1; track <= 35; track += 1) {
    const offset = bam + 4 + (track - 1) * 4;
    bytes[offset] = sectorsOnTrack(track);
    for (let sector = 0; sector < sectorsOnTrack(track); sector += 1) {
      bytes[offset + 1 + Math.floor(sector / 8)] |= 1 << (sector % 8);
    }
  }
  return bytes;
}

function allocate(bytes, track, sector) {
  const offset = sectorOffset(18, 0) + 4 + (track - 1) * 4;
  bytes[offset] -= 1;
  bytes[offset + 1 + Math.floor(sector / 8)] &= ~(1 << (sector % 8));
}

describe('BAM orphan detection', () => {
  it('reports only unowned allocated sectors, excluding the directory and BAM', () => {
    const bytes = emptyAllocatedDisk();
    allocate(bytes, 18, 0);
    allocate(bytes, 18, 1);
    expect(inspectD64(bytes).orphanSectors).toEqual([]);
    allocate(bytes, 1, 4);
    expect(inspectD64(bytes).orphanSectors).toEqual([{ track: 1, sector: 4 }]);
  });

  it('suppresses orphan claims when a chain is broken or unsupported', () => {
    const bytes = emptyAllocatedDisk();
    allocate(bytes, 1, 4);
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    bytes[sectorOffset(1, 0)] = 36;
    expect(inspectD64(bytes)).toMatchObject({ orphanSectors: [], ownershipIncomplete: true });
    bytes[entry + 2] = 0x85;
    expect(inspectD64(bytes)).toMatchObject({ orphanSectors: [], ownershipIncomplete: true });
  });

  it('owns REL data and side sectors and GEOS info, index and record chains', () => {
    const bytes = emptyAllocatedDisk();
    const entry = sectorOffset(18, 1);
    bytes[entry + 2] = 0x84;
    bytes[entry + 3] = 1;
    bytes[entry + 0x15] = 2;
    bytes[entry + 0x17] = 80;
    const geos = entry + 32;
    bytes[geos + 2] = 0x83;
    bytes[geos + 3] = 3;
    bytes[geos + 0x15] = 4;
    bytes[geos + 0x17] = 1;
    bytes[geos + 0x18] = 6;
    bytes[sectorOffset(3, 0) + 2] = 5;
    bytes[sectorOffset(5, 0)] = 5;
    bytes[sectorOffset(5, 0) + 1] = 1;
    bytes[sectorOffset(1, 0) + 1] = 1;
    bytes[sectorOffset(5, 1) + 1] = 2;
    for (const [track, sector] of [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [5, 1]]) {
      allocate(bytes, track, sector);
    }
    expect(inspectD64(bytes)).toMatchObject({ orphanSectors: [], ownershipIncomplete: false });
  });
});
