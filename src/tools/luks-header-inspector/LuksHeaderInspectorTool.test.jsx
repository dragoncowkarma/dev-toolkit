import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import LuksHeaderInspectorTool from './LuksHeaderInspectorTool.jsx';

function header() {
  const buffer = new ArrayBuffer(592);
  new Uint8Array(buffer).set([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]);
  new DataView(buffer).setUint16(6, 1);
  return buffer;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('ignores old FileReader callbacks after a newer selection, clear, and unmount', () => {
  const readers = [];
  class Reader {
    constructor() { readers.push(this); }
    readAsArrayBuffer(blob) { this.blob = blob; }
    finish(buffer) { this.result = buffer; this.onload(); }
  }
  vi.stubGlobal('FileReader', Reader);
  const file = new File([header()], 'test.luks');
  const { unmount } = render(<LuksHeaderInspectorTool />);
  const input = screen.getByLabelText('Select file');
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.change(input, { target: { files: [file] } });
  act(() => readers[0].finish(header()));
  expect(screen.queryByText('LUKS1 header')).not.toBeInTheDocument();
  act(() => readers[1].finish(header()));
  expect(screen.getByText('LUKS1 header')).toBeInTheDocument();
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByText('Clear'));
  act(() => readers[2].finish(header()));
  expect(screen.queryByText('LUKS1 header')).not.toBeInTheDocument();
  fireEvent.change(input, { target: { files: [file] } });
  unmount();
  act(() => readers[3].finish(header()));
});

it('reads a selected file locally and reports invalid headers accessibly', async () => {
  render(<LuksHeaderInspectorTool />);
  const input = screen.getByLabelText('Select file');
  fireEvent.change(input, { target: { files: [new File([header()], 'valid.luks')] } });
  expect(await screen.findByText('LUKS1 header')).toBeInTheDocument();

  fireEvent.change(input, { target: { files: [new File([new Uint8Array(8)], 'bad.luks')] } });
  expect(await screen.findByRole('alert')).toHaveTextContent(/invalid LUKS magic/i);
  expect(screen.queryByText('LUKS1 header')).not.toBeInTheDocument();
});
