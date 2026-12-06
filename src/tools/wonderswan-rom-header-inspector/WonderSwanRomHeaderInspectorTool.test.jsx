import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import WonderSwanRomHeaderInspectorTool from './WonderSwanRomHeaderInspectorTool.jsx';
import { inspectRom } from './wonderswan.utils.js';

vi.mock('./wonderswan.utils.js', () => ({
  createSampleRom: () => ({ name: 'sample.ws' }),
  inspectRom: vi.fn(),
}));

describe('WonderSwan inspector', () => {
  it('cancels an in-flight read on unmount', () => {
    inspectRom.mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = render(<WonderSwanRomHeaderInspectorTool />);
    fireEvent.click(screen.getByRole('button', { name: 'Load sample ROM' }));
    const isCancelled = inspectRom.mock.calls.at(-1)[1];
    expect(isCancelled()).toBe(false);
    unmount();
    expect(isCancelled()).toBe(true);
  });

  it('clears loading and ignores a read that completes after clearing', async () => {
    let finish;
    inspectRom.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    render(<WonderSwanRomHeaderInspectorTool />);
    fireEvent.click(screen.getByRole('button', { name: 'Load sample ROM' }));
    expect(screen.getByRole('status').textContent).toMatch(/Reading/);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('status')).toBeNull();
    finish({ fields: [['Cartridge ID', 'old']], diagnostics: [], footer: [] });
    await Promise.resolve();
    expect(screen.queryByText('old')).toBeNull();
  });
});
