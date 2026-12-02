import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import GitPackIndexInspectorTool from './GitPackIndexInspectorTool.jsx';
import * as utils from './git-pack-index.utils.js';

vi.mock('./git-pack-index.utils.js', () => ({ readIndexFile: vi.fn(), parsePackIndex: vi.fn() }));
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
