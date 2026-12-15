import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import C64D64InspectorTool from './C64D64InspectorTool.jsx';
import { sectorOffset } from './d64.js';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('renders duplicate and unknown type directory warnings as alerts', async () => {
  const bytes = disk();
  const entry = sectorOffset(18, 1);
  bytes[entry + 2] = 0x82;
  bytes[entry + 34] = 0xc2;
  bytes[entry + 66] = 0x8f;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  const duplicate = await screen.findByText(
    'Duplicate name and type at directory entry indexes 0 and 1.',
  );
  expect(duplicate).toHaveAttribute('role', 'alert');
  expect(duplicate).toHaveClass('d64-error');
  expect(screen.getByText('Unknown file type code 15 at directory entry index 2.'))
    .toHaveAttribute('role', 'alert');
});

function disk() {
  const bytes = new Uint8Array(174848);
  const bam = sectorOffset(18, 0);
  bytes.set([18, 1, 0x41], bam);
  bytes.fill(0xa0, bam + 0xa0, bam + 0xa2);
  bytes[bam + 0xa4] = 0xa0;
  bytes.set([0x32, 0x41], bam + 0xa5);
  bytes.fill(0xa0, bam + 0xa7, bam + 0xab);
  return bytes;
}

it('renders PRG load addresses in the directory', async () => {
  const bytes = disk();
  const entry = sectorOffset(18, 1);
  bytes.set([0x82, 1, 0], entry + 2);
  bytes.set([0, 3, 1, 8], sectorOffset(1, 0));
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  expect(await screen.findByRole('columnheader', { name: 'Load address' })).toBeInTheDocument();
  expect(screen.getByText('$0801 (BASIC start)')).toBeInTheDocument();
});

it('renders a header warning with observed and expected values', async () => {
  const bytes = disk();
  bytes[sectorOffset(18, 0) + 2] = 0x42;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  expect(await screen.findByText(
    'DOS version: observed 0x42; expected 0x41.',
  )).toHaveAttribute('role', 'alert');
  expect(screen.getByText(/BAM-allocated sectors with no owner/)).toHaveAttribute('role', 'alert');
});

it('shows REL metadata and errors without a spurious block mismatch', async () => {
  const bytes = disk();
  const entry = sectorOffset(18, 1);
  bytes[entry + 2] = 0x84;
  bytes[entry + 3] = 1;
  bytes[entry + 0x15] = 2;
  bytes[entry + 30] = 2;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  expect(await screen.findByText('Record length: 0; side sectors: 1')).toBeInTheDocument();
  expect(screen.getByText('Invalid REL record length 0.')).toHaveAttribute('role', 'alert');
});

it('displays GEOS metadata and a VLIR record warning in the directory', async () => {
  const bytes = disk();
  const entry = sectorOffset(18, 1);
  bytes[entry + 2] = 0x82;
  bytes[entry + 3] = 1;
  bytes.fill(0xa0, entry + 5, entry + 21);
  bytes.set([71, 69, 79, 83], entry + 5);
  bytes[entry + 21] = 1;
  bytes[entry + 22] = 1;
  bytes[entry + 23] = 1;
  bytes[entry + 24] = 6;
  bytes[sectorOffset(1, 0) + 2] = 36;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  const row = (await screen.findByText('GEOS')).closest('tr');
  expect(within(row).getByText('VLIR')).toBeInTheDocument();
  expect(within(row).getByText('6')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('VLIR record 0: Invalid file link 36/0');
});

it('renders cross-linked and BAM-free chain sector warnings', async () => {
  const bytes = disk();
  const directory = sectorOffset(18, 1);
  for (const [index, name] of [[0, 'FIRST'], [1, 'SECOND']]) {
    const entry = directory + index * 32;
    bytes[entry + 2] = 0x82;
    bytes[entry + 3] = 1;
    bytes[entry + 30] = 1;
    bytes.fill(0xa0, entry + 5, entry + 21);
    bytes.set(Array.from(name, (char) => char.charCodeAt(0)), entry + 5);
  }
  const bam = sectorOffset(18, 0);
  bytes[bam + 4] = 1;
  bytes[bam + 5] = 1;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  expect(await screen.findByText('Cross-linked sector 1/0: FIRST, SECOND.')).toBeInTheDocument();
  expect(screen.getByText('Chain sector 1/0 is marked free in the BAM: FIRST, SECOND.'))
    .toBeInTheDocument();
});

it('shows a BAM warning for inconsistent free counts', async () => {
  const bytes = disk();
  bytes[sectorOffset(18, 0) + 4] = 1;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  expect(await screen.findByText(/BAM free counts/)).toHaveTextContent('track(s): 1');
});

it('shows warnings for mismatched and broken file chains', async () => {
  const bytes = disk();
  const entry = sectorOffset(18, 1);
  bytes[entry + 2] = 0x82;
  bytes[entry + 3] = 1;
  bytes[entry + 30] = 2;
  bytes[sectorOffset(1, 0) + 1] = 2;
  bytes[entry + 34] = 0x82;
  bytes[entry + 35] = 2;
  bytes[entry + 37] = 65;
  bytes[sectorOffset(2, 0)] = 36;
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  const alerts = await screen.findAllByRole('alert');
  expect(alerts).toHaveLength(2);
  expect(alerts[0]).toHaveTextContent('File chain contains 1 blocks; directory declares 2.');
  expect(alerts[1]).toHaveTextContent('Invalid file link 36/0.');
});

it('loads a directory and clears old results on a new invalid inspection', async () => {
  const bytes = disk();
  const entry = sectorOffset(18, 1);
  bytes[entry + 2] = 0x82;
  bytes.fill(0xa0, entry + 5, entry + 21);
  bytes.set([71, 65, 77, 69], entry + 5);
  render(<C64D64InspectorTool />);
  const input = screen.getByLabelText('Choose a D64 image');
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File([bytes], 'disk.d64')] } });
  });
  expect(await screen.findByText('GAME')).toBeInTheDocument();
  expect(screen.getByText('PRG')).toBeInTheDocument();
  fireEvent.change(input, { target: { files: [new File(['bad'], 'bad.d64')] } });
  expect(screen.queryByText('GAME')).not.toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('Unsupported D64 image size');
});

it('ignores an older read that finishes after a newer selection', async () => {
  const readers = [];
  class FakeReader {
    constructor() { readers.push(this); }
    readAsArrayBuffer() {}
  }
  vi.stubGlobal('FileReader', FakeReader);
  render(<C64D64InspectorTool />);
  const input = screen.getByLabelText('Choose a D64 image');
  fireEvent.change(input, { target: { files: [new File(['a'], 'old.d64')] } });
  fireEvent.change(input, { target: { files: [new File(['b'], 'new.d64')] } });
  await act(async () => {
    readers[1].result = new ArrayBuffer(3);
    readers[1].onload();
    readers[0].result = new ArrayBuffer(174848);
    readers[0].onload();
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Unsupported D64 image size');
  expect(screen.queryByText('Disk information')).not.toBeInTheDocument();
  vi.unstubAllGlobals();
});

it('renders a bounded orphan summary', async () => {
  const bytes = new Uint8Array(174848);
  render(<C64D64InspectorTool />);
  fireEvent.change(screen.getByLabelText('Choose a D64 image'), {
    target: { files: [new File([bytes], 'disk.d64')] },
  });
  expect(await screen.findByText(/BAM-allocated sectors with no owner: 681/))
    .toHaveTextContent('1/0, 1/1, 1/2, 1/3, 1/4, 1/5, 1/6, 1/7, 1/8, 1/9, …');
});
