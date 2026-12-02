import { useEffect, useRef, useState } from 'react';
import { parseLuksHeader } from './luks.utils.js';
import './luks.css';

/** Render the local LUKS header inspector. */
export default function LuksHeaderInspector() {
  const [header, setHeader] = useState(null);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const inputRef = useRef(null);
  const requestRef = useRef(0);

  useEffect(() => () => { requestRef.current += 1; }, []);

  function clear() {
    requestRef.current += 1;
    setHeader(null);
    setError('');
    setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  }

  function selectFile(event) {
    const request = ++requestRef.current;
    const file = event.target.files?.[0];
    setHeader(null);
    setError('');
    setFileName(file?.name || '');
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (request !== requestRef.current) return;
      try {
        const result = parseLuksHeader(reader.result);
        if (result.version === 2 && result.headerSize > BigInt(file.size)) {
          throw new Error('LUKS2 header is truncated.');
        }
        setHeader(result);
      } catch (err) {
        setError(err.message);
      }
    };
    reader.onerror = () => {
      if (request === requestRef.current) setError('Unable to read the selected file.');
    };
    reader.readAsArrayBuffer(file.slice(0, 4096));
  }

  const fields = header && (header.version === 1 ? [
    ['Cipher name', header.cipherName], ['Cipher mode', header.cipherMode],
    ['Hash specification', header.hashSpec],
    ['Payload offset (512-byte sectors)', header.payloadOffset],
    ['Key bytes', header.keyBytes], ['UUID', header.uuid],
    ...header.slots.map((slot, index) => [`Key slot ${index}`, slot]),
  ] : [
    ['Header size (bytes)', header.headerSize], ['Sequence ID', header.sequenceId],
    ['Label', header.label], ['Checksum algorithm', header.checksumAlgorithm],
    ['UUID', header.uuid], ['JSON area length (bytes)', header.jsonLength],
  ]);

  return (
    <section className="luks-inspector" aria-label="LUKS Header Inspector">
      <p>Choose a LUKS volume or header file. Data stays in your browser.</p>
      <div className="luks-actions">
        <label htmlFor="luks-file">Select file</label>
        <input id="luks-file" ref={inputRef} type="file" onChange={selectFile} />
        <button type="button" onClick={clear}>Clear</button>
      </div>
      {fileName && <p>File: {fileName}</p>}
      {error && <p className="luks-error" role="alert">{error}</p>}
      {header && (
        <div className="luks-results">
          <h2>LUKS{header.version} header</h2>
          <dl>
            {fields.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{String(value) || '—'}</dd></div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
