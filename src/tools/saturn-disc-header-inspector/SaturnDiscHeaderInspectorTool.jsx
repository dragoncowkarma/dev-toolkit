import { useRef, useState } from 'react';
import { readSaturnHeader } from './saturn.utils.js';
import './saturn.css';

const LABELS = {
  magic: 'System identifier', maker: 'Maker ID', product: 'Product number',
  version: 'Version', date: 'Release date (YYYYMMDD)', device: 'Device information',
  disc: 'Disc', area: 'Area symbols', peripherals: 'Peripheral codes', title: 'Game title',
  ipSize: 'IP size', masterStack: 'Master stack', slaveStack: 'Slave stack',
  firstReadAddress: '1st read address', firstReadSize: '1st read size',
};

/** Render a local Saturn disc header inspector. */
export default function SaturnDiscHeaderInspectorTool() {
  const [header, setHeader] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(0);

  async function handleFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const id = ++request.current;
    setHeader(null);
    setError('');
    try {
      const result = await readSaturnHeader(file);
      if (id === request.current) setHeader(result);
    } catch (err) {
      if (id === request.current) setError(err.message);
    }
  }

  return (
    <section className="saturn-tool" aria-label="Saturn disc header inspector">
      <p>Select a disc image or IP.BIN file. Your file stays in your browser.</p>
      <label htmlFor="saturn-file">Select file</label>
      <input id="saturn-file" type="file" onChange={handleFile} />
      {error && <p className="saturn-error" role="alert">{error}</p>}
      {header && !header.valid && (
        <p className="saturn-error" role="alert">This is not a Sega Saturn disc header.</p>
      )}
      {header && (
        <dl className="saturn-results">
          {Object.entries(LABELS).map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{key === 'disc' && header.discNumber !== 'Unknown'
                ? `Disc ${header.discNumber} of ${header.discCount}`
                : key === 'disc' ? 'Unknown' : header[key]}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
