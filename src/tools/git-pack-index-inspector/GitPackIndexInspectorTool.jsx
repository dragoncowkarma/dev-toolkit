import { useEffect, useRef, useState } from 'react';
import { MAX_ENTRIES, parsePackIndex, readIndexFile } from './git-pack-index.utils.js';
import './git-pack-index.css';

/** Render the local Git pack index inspector. @returns {React.JSX.Element} Inspector UI. */
export default function GitPackIndexInspectorTool() {
  const [result, setResult] = useState(null);
  const [name, setName] = useState('');
  const [limit, setLimit] = useState(100);
  const [buffer, setBuffer] = useState(null);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const limitRef = useRef(100);

  useEffect(() => () => { request.current += 1; }, []);

  async function inspect(data, count, id) {
    const parsed = await parsePackIndex(data, count);
    if (request.current !== id) return;
    setResult(parsed);
    setLoading(false);
  }

  async function handleFile(event) {
    const id = ++request.current;
    const file = event.target.files?.[0];
    setResult(null);
    setBuffer(null);
    setName(file?.name || '');
    setLoading(Boolean(file));
    if (!file) return;
    try {
      const data = await readIndexFile(file);
      if (request.current !== id) return;
      setBuffer(data);
      await inspect(data, limitRef.current, id);
    } catch (error) {
      if (request.current !== id) return;
      setResult({ error: error.message });
      setLoading(false);
    }
  }

  function handleLimit(event) {
    const next = Math.min(MAX_ENTRIES, Math.max(0, Number(event.target.value) || 0));
    setLimit(next);
    limitRef.current = next;
    if (buffer) {
      const id = ++request.current;
      setLoading(true);
      inspect(buffer, next, id);
    }
  }

  return (
    <section className="pack-index-tool" aria-label="Git Pack Index Inspector">
      <p>Inspect a Git SHA-1 pack index locally. Your file stays in your browser.</p>
      <label>Index file <input type="file" accept=".idx" onChange={handleFile} /></label>
      <label>Entries to show (maximum {MAX_ENTRIES})
        <input type="number" min="0" max={MAX_ENTRIES} value={limit} onChange={handleLimit} />
      </label>
      {name && <p>File: {name}</p>}
      {loading && <p role="status">Reading and verifying index…</p>}
      {result?.error && <p className="pack-index-error" role="alert">{result.error}</p>}
      {result && !result.error && !loading && (
        <>
          <p>Version: {result.version === 1 ? '1 (legacy, fanout only)' : '2'}</p>
          <p>Objects: {result.count}</p>
          <p className="pack-index-hash">Pack checksum: {result.packChecksum}</p>
          <p className="pack-index-hash">Index checksum: {result.indexChecksum}</p>
          <p role={result.checksumValid ? 'status' : 'alert'}>
            Index SHA-1: {result.checksumValid ? 'verified' : 'checksum mismatch'}
          </p>
          <details>
            <summary>Fanout table (256 entries)</summary>
            <div className="pack-index-table"><table><thead><tr><th>Byte</th><th>Count</th>
            </tr></thead><tbody>{result.fanout.map((count, i) => (
              <tr key={i}><td>{i.toString(16).padStart(2, '0')}</td><td>{count}</td></tr>
            ))}</tbody></table></div>
          </details>
          {result.version === 2 && <div className="pack-index-table">
            <p>Showing {result.entries.length} of {result.count} objects</p>
            <table><thead><tr><th>SHA-1</th><th>CRC32</th><th>Offset</th></tr></thead>
              <tbody>{result.entries.map((entry, i) => <tr key={i}>
                <td>{entry.sha1}</td><td>{entry.crc32}</td><td>{entry.offset}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </>
      )}
    </section>
  );
}
