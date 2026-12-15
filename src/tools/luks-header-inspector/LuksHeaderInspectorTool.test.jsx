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

it('shows LUKS2 metadata tables and keeps them absent for LUKS1', async () => {
  const buffer = new ArrayBuffer(8192);
  new Uint8Array(buffer).set([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]);
  const view = new DataView(buffer);
  view.setUint16(6, 2);
  view.setBigUint64(8, 8192n);
  const metadata = {
    keyslots: { 0: { type: 'luks2', key_size: 64, area: { offset: '32768', size: '4096' },
      kdf: { type: 'argon2id' } } },
    segments: { 0: { type: 'crypt', offset: '16777216', size: 'dynamic',
      encryption: 'aes-xts-plain64', sector_size: 4096 } },
    digests: { 0: {} }, tokens: { 0: {}, 1: {} },
  };
  new Uint8Array(buffer).set(new TextEncoder().encode(JSON.stringify(metadata)), 4096);
  render(<LuksHeaderInspectorTool />);
  const input = screen.getByLabelText('Select file');
  fireEvent.change(input, { target: { files: [new File([buffer], 'luks2')] } });
  expect(await screen.findByText('argon2id')).toBeInTheDocument();
  expect(screen.getByText('aes-xts-plain64')).toBeInTheDocument();
  expect(screen.getByText('Digests: 1')).toBeInTheDocument();
  expect(screen.getByText('Tokens: 2')).toBeInTheDocument();
  expect(screen.getAllByRole('table')).toHaveLength(2);
  fireEvent.change(input, { target: { files: [new File([header()], 'luks1')] } });
  expect(await screen.findByText('LUKS1 header')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('keeps LUKS2 binary fields visible when JSON is malformed', async () => {
  const buffer = new ArrayBuffer(4100);
  new Uint8Array(buffer).set([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]);
  new DataView(buffer).setUint16(6, 2);
  new DataView(buffer).setBigUint64(8, 4100n);
  new Uint8Array(buffer).set(new TextEncoder().encode('{bad'), 4096);
  render(<LuksHeaderInspectorTool />);
  fireEvent.change(screen.getByLabelText('Select file'), {
    target: { files: [new File([buffer], 'bad-json')] },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(/invalid.*JSON/i);
  expect(screen.getByText('LUKS2 header')).toBeInTheDocument();
});
