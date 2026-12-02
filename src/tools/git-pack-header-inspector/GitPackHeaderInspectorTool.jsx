import { useRef, useState } from 'react';
import { inspectPack } from './pack.utils.js';
import './pack.css';

/** Render the local Git packfile inspector. */
export default function GitPackHeaderInspectorTool() {
  const [file, setFile] = useState(null);
  const [limit, setLimit] = useState('200');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);

  async function handleInspect(event) {
    event.preventDefault();
    const count = Number(limit);
    if (!file || !Number.isSafeInteger(count) || count < 1) {
      setError('Choose a file and enter a positive whole number of entries.');
      return;
    }
    const id = ++request.current;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = inspectPack(buffer, count);
      if (request.current === id) setResult(parsed);
    } catch (err) {
      if (request.current === id) setError(err.message || 'Unable to read the file.');
    } finally {
      if (request.current === id) setBusy(false);
    }
  }

  return (
    <section className="pack-inspector" aria-label="Git Pack Header Inspector">
      <p>Inspect a SHA-1 Git packfile in your browser. The file stays on your device.</p>
      <form onSubmit={handleInspect}>
        <label htmlFor="pack-file">Packfile</label>
        <input id="pack-file" type="file" accept=".pack" onChange={(event) => {
          request.current += 1;
          setBusy(false);
          setFile(event.target.files?.[0] || null);
          setResult(null);
          setError('');
        }} />
        <label htmlFor="pack-limit">Maximum entries</label>
        <input id="pack-limit" type="number" min="1" step="1" value={limit}
          onChange={(event) => setLimit(event.target.value)} />
        <button type="submit" disabled={busy}>Inspect</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Reading packfile…</p>}
      {result && <div role="status">
        <p>Version: {result.version} · Objects: {result.count}</p>
        <p className="pack-checksum">Trailing SHA-1 checksum: {result.checksum}</p>
        <p>Showing {result.entries.length} of {result.count} entries. Checksum is not verified.</p>
        <details open>
          <summary>Object entries</summary>
          <div className="pack-table-wrap">
            <table>
              <thead><tr><th scope="col">Offset</th><th scope="col">Type</th>
                <th scope="col">Size</th><th scope="col">Delta base</th></tr></thead>
              <tbody>{result.entries.map((entry) => <tr key={entry.offset}>
                <td>{entry.offset}</td><td>{entry.type}</td><td>{entry.size}</td>
                <td>{entry.base || '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      </div>}
    </section>
  );
}
