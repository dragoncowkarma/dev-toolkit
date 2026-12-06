import { useRef, useState } from 'react';
import { parseHeader, readHeader } from './n64.utils.js';
import './n64.css';

/** Inspect a locally selected Nintendo 64 ROM header. */
export default function N64RomHeaderInspectorTool() {
  const [header, setHeader] = useState(null);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  async function handleFileChange(event) {
    const request = ++requestRef.current;
    const file = event.target.files?.[0];
    setHeader(null);
    setError('');
    if (!file) return;
    try {
      const buffer = await readHeader(file);
      if (request !== requestRef.current) return;
      setHeader(parseHeader(buffer));
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(err.message || 'Could not inspect the selected file.');
    }
  }

  return (
    <section className="n64-inspector" aria-label="Nintendo 64 ROM Header Inspector">
      <p>Select a ROM file to inspect its header locally. No file is uploaded.</p>
      <label htmlFor="n64-file">ROM file</label>
      <input id="n64-file" type="file" onChange={handleFileChange} />
      {error && <p className="n64-error" role="alert">{error}</p>}
      {header && (
        <dl className="n64-fields">
          {Object.entries(header).map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      )}
    </section>
  );
}
