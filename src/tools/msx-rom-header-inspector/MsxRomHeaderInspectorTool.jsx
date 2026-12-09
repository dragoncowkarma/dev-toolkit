import { useRef, useState } from 'react';
import { inspectRom } from './msx-rom-header-inspector.utils.js';
import './msx-rom-header-inspector.css';

const hex = (value, width = 4) => `0x${value.toString(16).toUpperCase().padStart(width, '0')}`;
const STATUS_LABELS = {
  unknown: 'Unknown (incomplete entry point information)',
  unusable: 'Unusable (no entry point)',
  basic: 'BASIC-program ROM',
  valid: 'Valid cartridge header',
};

/** Render an MSX ROM header inspection workspace.
 * @returns {React.JSX.Element} Inspector UI.
 */
export default function MsxRomHeaderInspectorTool() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(0);

  async function handleFile(event) {
    const file = event.target.files?.[0];
    const id = ++request.current;
    setResult(null);
    setError('');
    if (!file) return;
    try {
      const inspection = await inspectRom(file);
      if (request.current === id) setResult({ ...inspection, name: file.name });
    } catch {
      if (request.current === id) setError('Failed to read the selected file.');
    }
  }

  return (
    <section className="msx-inspector" aria-label="MSX ROM Header Inspector">
      <p>Select a ROM to inspect its candidate headers locally in your browser.</p>
      <label htmlFor="msx-rom-file">ROM file</label>
      <input id="msx-rom-file" type="file" onChange={handleFile} />
      {error && <p role="alert">{error}</p>}
      {result && (
        <div aria-live="polite">
          <p>{result.name}: {result.size.toLocaleString()} bytes</p>
          {(!result.aligned8 || !result.aligned16) && (
            <p role="status">
              Warning: file size is not a multiple of
              {!result.aligned8 && ' 8 KiB'}
              {!result.aligned8 && !result.aligned16 && ' or'}
              {!result.aligned16 && ' 16 KiB'}.
            </p>
          )}
          {result.candidates.map((header) => (
            <section key={header.offset} className="msx-inspector__header">
              <h3>Offset {hex(header.offset)}</h3>
              <p>AB signature: {header.signature === null ? 'unknown' :
                header.signature ? 'matched' : 'not matched'}</p>
              {header.signature && (
                <>
                  <p role="status">Header status: {STATUS_LABELS[header.status]}</p>
                  <dl>
                    {Object.entries(header.pointers).map(([name, pointer]) => (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>{pointer.value === null ? 'unknown' : pointer.value === 0 ?
                          '0x0000 (unused)' : `${hex(pointer.value)}${pointer.outsidePage ?
                            ' (outside header page)' : ''}`}</dd>
                      </div>
                    ))}
                  </dl>
                  <p>Reserved bytes: {header.reserved.map((byte) =>
                    byte === null ? 'unknown' : hex(byte, 2)).join(' ')}</p>
                  <p>Reserved bytes all zero: {header.reservedZero === null ? 'unknown' :
                    header.reservedZero ? 'yes' : 'no'}</p>
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
