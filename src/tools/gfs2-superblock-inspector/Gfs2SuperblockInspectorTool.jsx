import { useRef, useState } from 'react';
import { createSample, parseSuperblock, readSuperblock } from './gfs2.utils.js';
import './gfs2.css';

/** Inspect an uploaded disk image or a synthetic sample locally. */
export default function Gfs2SuperblockInspectorTool() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(0);

  async function handleFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const current = ++request.current;
    setResult(null);
    setError('');
    try {
      const parsed = await readSuperblock(file);
      if (current === request.current) setResult(parsed);
    } catch (err) {
      if (current === request.current) setError(err.message);
    }
  }

  function handleSample() {
    request.current += 1;
    setResult(parseSuperblock(createSample()));
    setError('');
  }

  const rows = result && [
    ['Metadata format', result.metadataFormat],
    ['Filesystem format', result.format, result.warnings.format],
    ['Multihost format', result.multiformat, result.warnings.multiformat],
    ['Block size', `${result.blockSize} bytes`, result.warnings.blockSize],
    ['Block size shift', result.blockSizeShift],
    ['Master directory inode number', result.master.formal.toString()],
    ['Master directory block address', result.master.address.toString()],
    ['Root directory inode number', result.root.formal.toString()],
    ['Root directory block address', result.root.address.toString()],
    ['Lock protocol', result.lockProtocol],
    ['Lock table', result.lockTable],
    ['UUID', result.uuid],
  ];

  return (
    <section className="gfs2-tool" aria-label="GFS2 Superblock Inspector">
      <p>Inspect the primary superblock at byte offset 65536. Files stay in your browser.</p>
      <div className="gfs2-actions">
        <label htmlFor="gfs2-file">Disk image</label>
        <input id="gfs2-file" type="file" onChange={handleFile} />
        <button className="btn" type="button" onClick={handleSample}>Load sample</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows && (
        <dl className="gfs2-results">
          {rows.map(([label, value, warning]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {value === '' ? '—' : value}
                {warning && <p className="gfs2-warning">Warning: {warning}</p>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
