import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Tool from './Gfs2SuperblockInspectorTool.jsx';
import { createSample, parseSuperblock, readSuperblock } from './gfs2.utils.js';

describe('GFS2 superblock inspector', () => {
  it('parses the sample and preserves 64-bit inode values', () => {
    const sample = createSample();
    new DataView(sample).setBigUint64(48, 9007199254740993n);
    expect(parseSuperblock(sample)).toMatchObject({
      metadataFormat: 100, format: 1802, multiformat: 1900,
      blockSize: 4096, blockSizeShift: 12,
      warnings: {},
      master: { formal: 9007199254740993n, address: 128n },
      root: { formal: 2n, address: 129n },
      lockProtocol: 'lock_dlm', lockTable: 'cluster:example',
      uuid: '12345678-1234-5678-9abc-def012345678',
    });
  });

  it.each([1801, 1802])('accepts filesystem format %i and multihost format 1900', (format) => {
    const sample = createSample();
    new DataView(sample).setUint32(24, format);
    expect(parseSuperblock(sample).warnings).toEqual({});
  });

  it.each([
    [0, 1900, 'format'],
    [1803, 1900, 'format'],
    [1802, 0, 'multiformat'],
    [1802, 1901, 'multiformat'],
  ])('warns for unknown formats %i and %i', (format, multiformat, field) => {
    const sample = createSample();
    const view = new DataView(sample);
    view.setUint32(24, format);
    view.setUint32(28, multiformat);
    const result = parseSuperblock(sample);
    expect(result).toMatchObject({ format, multiformat });
    expect(Object.keys(result.warnings)).toEqual([field]);
    expect(result.warnings[field]).toMatch(/Unknown .* format/);
  });

  it('shows both unknown format warnings next to their values', async () => {
    const sample = createSample();
    const view = new DataView(sample);
    view.setUint32(24, 1803);
    view.setUint32(28, 1901);
    const file = new File([new Uint8Array(65536), sample], 'unknown.img');
    const { unmount } = render(<Tool />);
    fireEvent.change(screen.getByLabelText('Disk image'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/Unknown filesystem format/)).toBeInTheDocument());
    const filesystem = screen.getByText('Filesystem format').nextElementSibling;
    const multihost = screen.getByText('Multihost format').nextElementSibling;
    expect(filesystem).toHaveTextContent('1803');
    expect(within(filesystem).getByText(/Warning: Unknown filesystem format/)).toBeInTheDocument();
    expect(multihost).toHaveTextContent('1901');
    expect(within(multihost).getByText(/Warning: Unknown multihost format/)).toBeInTheDocument();
    unmount();
  });

  it.each([
    [4096, 13], [3000, 12], [256, 8], [131072, 17], [0, 0], [4096, 0xffffffff],
  ])('warns for inconsistent block size %i and shift %i', (size, shift) => {
    const sample = createSample();
    const view = new DataView(sample);
    view.setUint32(36, size);
    view.setUint32(40, shift);
    const result = parseSuperblock(sample);
    expect(result.warnings.blockSize).toMatch(/Inconsistent block size/);
    expect(result.lockTable).toBe('cluster:example');
  });

  it.each([[512, 9], [65536, 16]])('accepts boundary block size %i', (size, shift) => {
    const sample = createSample();
    new DataView(sample).setUint32(36, size);
    new DataView(sample).setUint32(40, shift);
    expect(parseSuperblock(sample).warnings).toEqual({});
  });

  it('shows a field warning and retains other fields for an inconsistent image', async () => {
    const sample = createSample();
    new DataView(sample).setUint32(40, 13);
    const file = new File([new Uint8Array(65536), sample], 'inconsistent.img');
    const { unmount } = render(<Tool />);
    fireEvent.change(screen.getByLabelText('Disk image'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/Warning: Inconsistent block size/))
      .toBeInTheDocument());
    expect(screen.getByText('cluster:example')).toBeInTheDocument();
    expect(screen.getByText('4096 bytes')).toBeInTheDocument();
    unmount();
  });

  it('rejects truncation, bad magic and wrong metadata type', () => {
    expect(() => parseSuperblock(new ArrayBuffer(271))).toThrow(/Truncated/);
    const sample = createSample();
    const view = new DataView(sample);
    view.setUint32(0, 0);
    expect(() => parseSuperblock(sample)).toThrow(/magic/);
    view.setUint32(0, 0x01161970);
    view.setUint32(4, 2);
    expect(() => parseSuperblock(sample)).toThrow(/metadata type/);
  });

  it('reads only the bounded superblock slice', async () => {
    const image = new File([new Uint8Array(65536), createSample()], 'disk.img');
    const slice = vi.spyOn(image, 'slice');
    expect((await readSuperblock(image)).blockSize).toBe(4096);
    expect(slice).toHaveBeenCalledWith(65536, 65808);
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it('shows the sample and reports malformed files as alerts', async () => {
    render(<Tool />);
    fireEvent.click(screen.getByRole('button', { name: 'Load sample' }));
    expect(screen.getByText('cluster:example')).toBeInTheDocument();
    const file = new File([new Uint8Array(65536), new Uint8Array(272)], 'bad.img');
    fireEvent.change(screen.getByLabelText('Disk image'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Bad GFS2 magic/));
    fireEvent.change(screen.getByLabelText('Disk image'), {
      target: { files: [new File(['short'], 'short.img')] },
    });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Truncated/));
  });
});
