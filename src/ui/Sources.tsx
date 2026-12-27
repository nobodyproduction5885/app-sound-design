import { h, useState } from './react.js';
import { type SourceRecord } from '../core/index.js';
import { Field, type InputEvent, type SelectEvent } from './controls.js';
import { Icon } from './icons.js';
export function SourceRow({ source, onAttach, onRights, disabled }: {
    source: SourceRecord;
    onAttach: () => void;
    onRights: (rights: SourceRecord['rights']) => void;
    disabled: boolean;
}): JSX.Element {
    const [status, setStatus] = useState(source.rights.status), [note, setNote] = useState(source.rights.note);
    return <article className="source-row"><div className="section-heading"><div><h3>{source.name}</h3><p className="muted small">{(source.frames / 48000).toFixed(2)} s · {source.channels === 1 ? 'Mono' : 'Stereo'} · 48 kHz / PCM16 · {source.origin}</p></div><button disabled={disabled} onClick={onAttach}><Icon name="plus" size={14}/>Add to recipe</button></div><code className="hash">SHA-256 {source.hash}</code><div className="control-grid"><Field label="Source rights"><select disabled={disabled} value={status} onChange={(e: SelectEvent) => setStatus(e.currentTarget.value as SourceRecord['rights']['status'])}><option value="unknown">Unknown — review needed</option><option value="owned">I own this recording</option><option value="licensed">Licensed for this use</option></select></Field><Field label="Source / license note"><input maxLength={1000} disabled={disabled} value={note} onChange={(e: InputEvent) => setNote(e.currentTarget.value)}/></Field></div><button disabled={disabled} onClick={() => onRights({ status, note })}>Save source clearance</button><span className="small muted"> Changing clearance requires a new review of affected candidates.</span></article>;
}
