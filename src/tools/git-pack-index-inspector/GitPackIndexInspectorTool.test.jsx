import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import GitPackIndexInspectorTool from './GitPackIndexInspectorTool.jsx';
import * as utils from './git-pack-index.utils.js';

vi.mock('./git-pack-index.utils.js', () => ({
  MAX_ENTRIES: 7, readIndexFile: vi.fn(), parsePackIndex: vi.fn(),
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('ignores an older file read that finishes after a newer selection', async () => {
  let resolveOld;
  const oldRead = new Promise((resolve) => { resolveOld = resolve; });
  utils.readIndexFile.mockReturnValueOnce(oldRead).mockResolvedValueOnce(new ArrayBuffer(1));
  utils.parsePackIndex.mockResolvedValue({ error: 'New file result' });
  render(<GitPackIndexInspectorTool />);
  const input = screen.getByLabelText('Index file');
  fireEvent.change(input, { target: { files: [new File(['a'], 'old.idx')] } });
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(['b'], 'new.idx')] } });
  });
  await act(async () => { resolveOld(new ArrayBuffer(2)); });
  expect(screen.getByText('File: new.idx')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('New file result');
  expect(utils.parsePackIndex).toHaveBeenCalledTimes(1);
});

it('uses the shared MAX_ENTRIES constant for the input cap and clamping', async () => {
  utils.readIndexFile.mockResolvedValue(new ArrayBuffer(1));
  utils.parsePackIndex.mockResolvedValue({ error: 'parsed' });
  render(<GitPackIndexInspectorTool />);
  const limitInput = screen.getByLabelText(/Entries to show/);
  expect(limitInput).toHaveAttribute('max', String(utils.MAX_ENTRIES));
  expect(screen.getByText(/maximum 7/)).toBeInTheDocument();
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Index file'),
      { target: { files: [new File(['a'], 'a.idx')] } });
  });
  await act(async () => { fireEvent.change(limitInput, { target: { value: '5000' } }); });
  expect(limitInput).toHaveValue(utils.MAX_ENTRIES);
  expect(utils.parsePackIndex).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), 7);
});
