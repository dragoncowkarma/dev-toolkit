import { useRef, useState } from 'react';
import { inspectD64 } from './d64.js';
import './c64-d64-inspector.css';

const formatBytes = (bytes) => bytes.map((byte) => (
  `0x${byte.toString(16).padStart(2, '0').toUpperCase()}`
)).join(' ');

/** Render a local D64 image inspector. */
export default function C64D64InspectorTool() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const request = useRef(0);

  function handleFile(event) {
    const file = event.target.files?.[0];
    const current = ++request.current;
    setResult(null);
    setError('');
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (current !== request.current) return;
      try {
        setResult(inspectD64(reader.result));
      } catch (err) {
        setError(err.message);
      }
    };
    reader.onerror = () => {
      if (current === request.current) setError('Could not read the selected file.');
    };
    reader.readAsArrayBuffer(file);
  }

  return (
    <section className="d64-tool" aria-label="C64 D64 Disk Image Inspector">
      <p>Inspect a 1541 disk image locally in your browser.</p>
      <label htmlFor="d64-file">Choose a D64 image</label>
      <input id="d64-file" type="file" accept=".d64" onChange={handleFile} />
      {error && <p className="d64-error" role="alert">{error}</p>}
      {result && <>
        <h2>Disk information</h2>
        <dl className="d64-details">
          <dt>Disk name</dt><dd>{result.name || '—'}</dd>
          <dt>Disk ID</dt><dd>{result.id || '—'}</dd>
          <dt>DOS type</dt><dd>{result.dosType || '—'}</dd>
          <dt>Image</dt>
          <dd>{result.tracks} tracks{result.hasErrorBytes && ', with error bytes'}</dd>
          <dt>Blocks free</dt><dd>{result.totalFree} (excluding track 18)</dd>
        </dl>
        {result.orphanSectors.length > 0 && <p className="d64-error" role="alert">
          BAM-allocated sectors with no owner: {result.orphanSectors.length} ({
            result.orphanSectors.slice(0, 10).map(({ track, sector }) => `${track}/${sector}`)
              .join(', ')}{result.orphanSectors.length > 10 ? ', …' : ''}).
        </p>}
        {result.ownershipIncomplete &&
          <p>Orphan detection unavailable: ownership is incomplete.</p>}
        {result.bamWarning && <p className="d64-error" role="alert">{result.bamWarning}</p>}
        {result.headerWarnings.map(({ field, offset, observed, expected }) => (
          <p className="d64-error" role="alert" key={offset}>
            {field}: observed {formatBytes(observed)}; expected {formatBytes(expected)}.
          </p>
        ))}
        {result.tracks === 40 && <p>Free counts cover the standard BAM tracks 1–35.</p>}
        <details>
          <summary>Free blocks per track</summary>
          <div className="d64-table"><table>
            <thead><tr><th>Track</th><th>Free blocks</th></tr></thead>
            <tbody>{result.freeBlocks.map(({ track, free }) => (
              <tr key={track}><td>{track}</td><td>{free}</td></tr>
            ))}</tbody>
          </table></div>
        </details>
        {result.hasErrorBytes && <>
          <h2>Sector errors</h2>
          <p>Bad sectors: {result.badSectors.length}</p>
          {result.badSectors.length > 0 && <div className="d64-table"><table>
            <thead><tr><th>Track</th><th>Sector</th><th>Code</th><th>Error</th></tr></thead>
            <tbody>{result.badSectors.map(({ track, sector, code, name }) => (
              <tr key={`${track}/${sector}`}>
                <td>{track}</td><td>{sector}</td>
                <td>0x{code.toString(16).padStart(2, '0').toUpperCase()}</td><td>{name}</td>
              </tr>
            ))}</tbody>
          </table></div>}
        </>}
        <h2>Directory</h2>
        {result.directoryWarning && <p className="d64-error" role="alert">
          {result.directoryWarning}
        </p>}
        {result.directoryWarnings.map((warning) => (
          <p className="d64-error" role="alert" key={warning.kind === 'duplicate'
            ? `duplicate-${warning.indexes.join('-')}` : `type-${warning.index}`}>
            {warning.kind === 'duplicate'
              ? 'Duplicate name and type at directory entry indexes ' +
                `${warning.indexes.join(' and ')}.`
              : `Unknown file type code ${warning.code} at directory entry index ${warning.index}.`}
          </p>
        ))}
        {result.crossLinkedSectors.map(({ track, sector, files }) => (
          <p className="d64-error" role="alert" key={`cross-${track}/${sector}`}>
            Cross-linked sector {track}/{sector}: {files.join(', ')}.
          </p>
        ))}
        {result.freeChainSectors.map(({ track, sector, files }) => (
          <p className="d64-error" role="alert" key={`free-${track}/${sector}`}>
            Chain sector {track}/{sector} is marked free in the BAM: {files.join(', ')}.
          </p>
        ))}
        {result.files.length === 0 ? <p>No directory entries.</p> : <div className="d64-table">
          <table>
            <thead><tr><th>Name</th><th>Type</th><th>Flags</th><th>Start T/S</th>
              <th>GEOS type</th><th>GEOS structure</th><th>Blocks</th><th>Bytes</th>
              <th>Load address</th></tr></thead>
            <tbody>{result.files.map((file, index) => <tr key={index}>
              <td>{file.name}</td><td>{file.type}</td>
              <td>{file.closed ? 'Closed' : 'Open'}{file.locked ? ', locked' : ''}</td>
              <td>{file.startTrack}/{file.startSector}</td>
              <td>{file.geos?.type ?? '—'}</td>
              <td>{file.geos ? (['Sequential', 'VLIR'][file.geos.structure] ??
                `Unknown (${file.geos.structure})`) : '—'}</td><td>{file.blocks}
                {file.type === 'REL' && <>
                  <p>Record length: {file.recordLength}; side sectors: {
                    file.sideSectorBlocks ?? 'unknown'}</p>
                  {file.recordLengthWarning && <p className="d64-error" role="alert">
                    {file.recordLengthWarning}
                  </p>}
                  {file.sideSectorWarning && <p className="d64-error" role="alert">
                    {file.sideSectorWarning}
                  </p>}
                </>}
                {(file.chainWarning || (file.chainBlocks !== null &&
                  file.sideSectorBlocks !== null &&
                  file.chainBlocks + (file.sideSectorBlocks ?? 0) !== file.blocks)) && (
                  <p className="d64-error" role="alert">
                    {file.chainWarning || `File chain contains ${
                      file.chainBlocks + (file.sideSectorBlocks ?? 0)} blocks; ` +
                      `directory declares ${file.blocks}.`}
                  </p>
                )}
              </td><td>{file.byteSize ?? '—'}</td>
              <td>{file.loadAddress === null ? 'unknown' :
                `$${file.loadAddress.toString(16).padStart(4, '0').toUpperCase()}${
                  file.loadAddress === 0x0801 ? ' (BASIC start)' : ''}`}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </>}
    </section>
  );
}
