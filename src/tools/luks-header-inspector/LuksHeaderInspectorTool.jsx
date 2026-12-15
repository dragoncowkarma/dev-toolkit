import { useEffect, useRef, useState } from 'react';
import { MAX_LUKS2_HEADER_SIZE, parseLuks2Metadata, parseLuksHeader } from './luks.utils.js';
import './luks.css';

function entries(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
}

function MetadataTable({ title, rows, columns }) {
  return (
    <div className="luks-table-wrap">
      <h3>{title}</h3>
      <table>
        <thead><tr>{columns.map(([label]) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{rows.map(([id, item]) => (
          <tr key={id}>{columns.map(([label, get]) => (
            <td key={label}>{String(get(id, item) ?? '—')}</td>
          ))}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Render the local LUKS header inspector. */
export default function LuksHeaderInspector() {
  const [header, setHeader] = useState(null);
  const [error, setError] = useState('');
  const [metadata, setMetadata] = useState(null);
  const [metadataError, setMetadataError] = useState('');
  const [fileName, setFileName] = useState('');
  const inputRef = useRef(null);
  const requestRef = useRef(0);

  useEffect(() => () => { requestRef.current += 1; }, []);

  function clear() {
    requestRef.current += 1;
    setHeader(null);
    setError('');
    setMetadata(null);
    setMetadataError('');
    setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  }

  function selectFile(event) {
    const request = ++requestRef.current;
    const file = event.target.files?.[0];
    setHeader(null);
    setError('');
    setMetadata(null);
    setMetadataError('');
    setFileName(file?.name || '');
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (request !== requestRef.current) return;
      try {
        const result = parseLuksHeader(reader.result);
        setHeader(result);
        if (result.version === 2) {
          try {
            setMetadata(parseLuks2Metadata(reader.result, result.headerSize));
          } catch (err) {
            setMetadataError(err.message);
          }
        }
      } catch (err) {
        setError(err.message);
      }
    };
    reader.onerror = () => {
      if (request === requestRef.current) setError('Unable to read the selected file.');
    };
    reader.readAsArrayBuffer(file.slice(0, MAX_LUKS2_HEADER_SIZE));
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
          {metadataError && <p className="luks-error" role="alert">{metadataError}</p>}
          {header.version === 2 && metadata && (
            <>
              <MetadataTable title="Keyslots" rows={entries(metadata.keyslots)} columns={[
                ['ID', id => id], ['Type', (_, item) => item?.type],
                ['Key size', (_, item) => item?.key_size],
                ['Area offset', (_, item) => item?.area?.offset],
                ['Area size', (_, item) => item?.area?.size],
                ['KDF type', (_, item) => item?.kdf?.type],
              ]} />
              <MetadataTable title="Segments" rows={entries(metadata.segments)} columns={[
                ['ID', id => id], ['Type', (_, item) => item?.type],
                ['Offset', (_, item) => item?.offset], ['Size', (_, item) => item?.size],
                ['Encryption', (_, item) => item?.encryption],
                ['Sector size', (_, item) => item?.sector_size],
              ]} />
              <p>Digests: {entries(metadata.digests).length}</p>
              <p>Tokens: {entries(metadata.tokens).length}</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
