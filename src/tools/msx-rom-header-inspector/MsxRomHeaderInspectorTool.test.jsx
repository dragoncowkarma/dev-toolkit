import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import MsxRomHeaderInspectorTool from './MsxRomHeaderInspectorTool.jsx';

afterEach(cleanup);

describe('MSX ROM header status', () => {
  it.each([
    [[0, 0, 0, 0, 0, 0, 0, 0], 'Unusable (no entry point)'],
    [[0, 0, 0, 0, 0, 0, 1, 0], 'BASIC-program ROM'],
    [[0, 0, 0, 0, 0, 0, 0], 'Unknown (incomplete entry point information)'],
  ])('announces the classification for pointer bytes %j', async (pointers, label) => {
    render(<MsxRomHeaderInspectorTool />);
    const file = new File([new Uint8Array([0x41, 0x42, ...pointers])], 'test.rom');
    fireEvent.change(screen.getByLabelText('ROM file'), { target: { files: [file] } });

    const heading = await screen.findByRole('heading', { name: 'Offset 0x0000' });
    const candidate = heading.closest('section');
    expect(within(candidate).getByText('AB signature: matched')).toBeInTheDocument();
    expect(within(candidate).getByRole('status')).toHaveTextContent(label);
  });
});
