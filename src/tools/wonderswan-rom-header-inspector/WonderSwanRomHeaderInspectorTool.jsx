import { useEffect, useRef, useState } from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback.js';
import { createSampleRom, inspectRom } from './wonderswan.utils.js';
import './wonderswan.css';

/** Inspect a local WonderSwan ROM without uploading it. */
export default function WonderSwanRomHeaderInspectorTool() {
  const [result, setResult] = useState(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, showCopied, dismissCopied] = useCopyFeedback({ initialValue: false });
  const request = useRef(0);
  const input = useRef(null);

  useEffect(() => () => { request.current += 1; }, []);

  async function load(file) {
    if (!file) return;
    const id = ++request.current;
    setName(file.name);
    setResult(null);
    setError('');
    dismissCopied();
    setLoading(true);
    try {
      const parsed = await inspectRom(file, () => request.current !== id);
      if (request.current === id) setResult(parsed);
    } catch (err) {
      if (request.current === id) setError(err.message || 'Failed to read the file.');
    } finally {
      if (request.current === id) setLoading(false);
    }
  }

  function clear() {
    request.current += 1;
    setLoading(false);
    setResult(null);
    setName('');
    setError('');
    dismissCopied();
    if (input.current) input.current.value = '';
  }

  async function copy() {
    const summary = [name, ...result.fields.map(([key, value]) => `${key}: ${value}`),
      ...result.diagnostics.map((item) => `Diagnostic: ${item}`)].join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      showCopied(true);
      setError('');
    } catch {
      setError('Failed to copy summary.');
    }
  }

  return (
    <section className="ws-inspector" aria-label="WonderSwan ROM inspector">
      <div className="ws-drop" onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); load(event.dataTransfer.files[0]); }}>
        <p>Drop a WonderSwan ROM here or choose a file. Files stay on your device.</p>
        <label>Choose ROM file <input ref={input} type="file" accept=".ws,.wsc"
          onChange={(event) => load(event.target.files[0])} /></label>
      </div>
      <div className="ws-actions">
        <button type="button" onClick={() => load(createSampleRom())}>Load sample ROM</button>
        <button type="button" onClick={clear}>Clear</button>
        <button type="button" disabled={!result?.fields} onClick={copy}>Copy Summary</button>
      </div>
      <div aria-live="polite">{copied ? 'Summary copied to clipboard.' : ''}</div>
      {name && <p>File: {name}</p>}
      {loading && <p role="status">Reading ROM and verifying checksum…</p>}
      {error && <p role="alert">{error}</p>}
      {result && <>
        <h2>Diagnostics</h2>
        {result.diagnostics.length ? <ul>{result.diagnostics.map((item) =>
          <li key={item}>{item}</li>)}</ul> : <p>No problems detected.</p>}
        {result.fields && <>
          <h2>Cartridge metadata</h2>
          <div className="ws-cards">{result.fields.map(([key, value]) =>
            <div className="ws-card" key={key}><strong>{key}</strong><span>{value}</span></div>)}
          </div>
          <h2>Raw footer</h2>
          <div className="ws-table"><table><thead><tr><th>Offset from end</th><th>Hex</th>
          </tr></thead><tbody>{result.footer.map((byte, index) =>
            <tr key={index}><td>-{16 - index}</td>
              <td>{byte.toString(16).toUpperCase().padStart(2, '0')}</td></tr>)}
          </tbody></table></div>
        </>}
      </>}
    </section>
  );
}
