import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import SaturnDiscHeaderInspectorTool from './SaturnDiscHeaderInspectorTool.jsx';

afterEach(cleanup);

describe('Saturn disc header inspector', () => {
  it('shows a local header as a description list and reports empty files', async () => {
    render(<SaturnDiscHeaderInspectorTool />);
    const bytes = new Uint8Array(256).fill(0x20);
    bytes.set(new TextEncoder().encode('SEGA SEGASATURN '));
    bytes.set(new TextEncoder().encode('CD-2/4'), 0x38);
    bytes.set(new TextEncoder().encode('MY GAME'), 0x60);
    const view = new DataView(bytes.buffer);
    [[0xe0, 0x800], [0xe4, 0x06001234], [0xe8, 0x06005678],
      [0xf0, 0x06004000], [0xf4, 0x1234]].forEach(([offset, value]) => {
      view.setUint32(offset, value, false);
    });
    const input = screen.getByLabelText('Select file');
    fireEvent.change(input, { target: { files: [new File([bytes], 'game.bin')] } });
    expect(await screen.findByText('MY GAME')).toBeInTheDocument();
    expect(screen.getByText('Game title').closest('dl')).toBeInTheDocument();
    expect(screen.getByText('Disc 2 of 4')).toBeInTheDocument();
    expect(screen.getByText('0x00000800')).toBeInTheDocument();
    expect(screen.getByText('0x06001234')).toBeInTheDocument();
    expect(screen.getByText('0x06005678')).toBeInTheDocument();
    expect(screen.getByText('0x06004000')).toBeInTheDocument();
    expect(screen.getByText('0x00001234')).toBeInTheDocument();

    fireEvent.change(input, { target: { files: [new File([], 'empty.bin')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/empty/i);
    expect(screen.queryByText('MY GAME')).not.toBeInTheDocument();
  });

  it('warns when a file is not a Saturn header without displaying its metadata', async () => {
    render(<SaturnDiscHeaderInspectorTool />);
    const bytes = new Uint8Array(256).fill(0x20);
    bytes.set(new TextEncoder().encode('MY GAME'), 0x60);
    fireEvent.change(screen.getByLabelText('Select file'), {
      target: { files: [new File([bytes], 'invalid.bin')] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/not a Sega Saturn disc header/i);
    expect(screen.queryByText('MY GAME')).not.toBeInTheDocument();
    expect(screen.getAllByText('Unknown')).toHaveLength(15);
  });
});
