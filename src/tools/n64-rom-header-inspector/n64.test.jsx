import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import N64RomHeaderInspectorTool from './N64RomHeaderInspectorTool.jsx';
import { parseHeader } from './n64.utils.js';

function header() {
  const bytes = new Uint8Array(64);
  const view = new DataView(bytes.buffer);
  [0x80371240, 0x12345678, 0x80000400, 0x01020304, 0xdeadbeef, 0xabcdef01]
    .forEach((value, index) => view.setUint32(index * 4, value));
  bytes.set(new TextEncoder().encode('SUPER MARIO 64'), 32);
  bytes.set([0x4e, 0x53, 0x4d, 0x45, 0x01], 59);
  return bytes;
}

function reorder(bytes, order) {
  const result = new Uint8Array(64);
  for (let i = 0; i < 64; i += 4) {
    order.forEach((offset, index) => { result[i + index] = bytes[i + offset]; });
  }
  return result.buffer;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('N64 header parsing', () => {
  it.each([
    ['z64', [0, 1, 2, 3]],
    ['v64', [1, 0, 3, 2]],
    ['n64', [3, 2, 1, 0]],
  ])('normalizes %s and reads every field', (format, order) => {
    expect(parseHeader(reorder(header(), order))).toEqual({
      Format: expect.stringContaining(format),
      'Clock rate': '0x12345678',
      'Boot address': '0x80000400',
      'Libultra version': '0x01020304',
      'Stored CRC1': '0xDEADBEEF',
      'Stored CRC2': '0xABCDEF01',
      Title: 'SUPER MARIO 64',
      Category: 'N (0x4E)',
      'Game ID': 'SM',
      'Destination / region': 'E (0x45) — North America',
      Version: '0x01',
    });
  });

  it('rejects short and unrecognized headers', () => {
    expect(() => parseHeader(new ArrayBuffer(63))).toThrow(/64 bytes/);
    expect(() => parseHeader(new ArrayBuffer(64))).toThrow(/byte order/);
  });
});

describe('file input', () => {
  it('reports a truncated file as an alert', async () => {
    render(<N64RomHeaderInspectorTool />);
    fireEvent.change(screen.getByLabelText('ROM file'), {
      target: { files: [new File(['short'], 'short.z64')] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 64 bytes');
  });

  it('ignores an older read that finishes after the latest selection', async () => {
    const readers = [];
    class MockReader {
      constructor() { readers.push(this); }
      readAsArrayBuffer() {}
    }
    vi.stubGlobal('FileReader', MockReader);
    render(<N64RomHeaderInspectorTool />);
    const input = screen.getByLabelText('ROM file');
    fireEvent.change(input, { target: { files: [new File(['a'], 'old.z64')] } });
    fireEvent.change(input, { target: { files: [new File(['b'], 'new.z64')] } });
    await act(async () => {
      readers[1].result = header().buffer;
      readers[1].onload();
    });
    await waitFor(() => expect(screen.getByText('SUPER MARIO 64')).toBeInTheDocument());
    await act(async () => { readers[0].onerror(); });
    expect(screen.getByText('SUPER MARIO 64')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
