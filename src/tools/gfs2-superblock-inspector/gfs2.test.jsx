import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
      master: { formal: 9007199254740993n, address: 128n },
      root: { formal: 2n, address: 129n },
      lockProtocol: 'lock_dlm', lockTable: 'cluster:example',
      uuid: '12345678-1234-5678-9abc-def012345678',
    });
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
