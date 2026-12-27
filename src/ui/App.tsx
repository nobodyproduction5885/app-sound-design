import { h, Fragment, useState, useEffect, useMemo, useRef } from './react.js';
import { newWorkspace, clone, canonical, parseJson, verifyWorkspace, updateRecipe, validateRecipe, resizeRecipe, presets, addSource, attachSource, setSourceRights, rejectCandidate, removeCandidate, fromBase64, toBase64, zipFiles, uid, errorResult, LIMITS, FAMILY_LABELS, FAMILY_NOTES, candidateCurrent, type Workspace, type Recipe, type Layer, type Candidate, type ExportManifest } from '../core/index.js';
import { loadSaved, saveSaved, deliverFile, native, nativeImport } from './storage.js';
import { portableBytes } from './portable.js';
import { Icon } from './icons.js';
import { Waveform } from './Waveform.js';
import { LayerEditor } from './LayerEditor.js';
import { SourceRow } from './Sources.js';
import { Field, Slider, type InputEvent, type SelectEvent } from './controls.js';
interface JobResult {
    workspace?: Workspace;
    candidateId?: string;
    manifest?: ExportManifest;
    wav?: Uint8Array;
}
const db = (v: number | null) => v === null ? '−∞' : v.toFixed(1);
export function App(): JSX.Element {
    const [workspace, setWorkspace] = useState<Workspace | null>(null), [draft, setDraft] = useState<Recipe | null>(null), [recipeId, setRecipeId] = useState('metal-strike');
    const [candidateId, setCandidateId] = useState(''), [layerId, setLayerId] = useState('body'), [tab, setTab] = useState<'studio' | 'sources'>('studio');
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState('Loading local workspace…');
    const [playing, setPlaying] = useState(false), [position, setPosition] = useState(0), [volume, setVolume] = useState(.65), [repeat, setRepeat] = useState(false);
    const [listened, setListened] = useState(false), [note, setNote] = useState(''), [comparison, setComparison] = useState<{
        a: string;
        b: string;
    }>({ a: '', b: '' }), [current, setCurrent] = useState(false);
    const [importPending, setImportPending] = useState<{
        name: string;
        bytes: Uint8Array;
    } | null>(null), [rights, setRights] = useState<'unknown' | 'owned' | 'licensed'>('unknown'), [rightsNote, setRightsNote] = useState(''), [sourceOrigin, setSourceOrigin] = useState<'recording' | 'synthetic-fixture'>('recording');
    const [title, setTitle] = useState(''), [showHelp, setShowHelp] = useState(false);
    const pendingSave = useRef<Workspace | null>(null), [recoveryPending, setRecoveryPending] = useState(false);
    const state = useRef<Workspace | null>(null), digest = useRef<string | null>(null), running = useRef(false), worker = useRef<Worker | null>(null), rejectJob = useRef<((e: Error) => void) | null>(null), audio = useRef<HTMLAudioElement | null>(null), wavInput = useRef<HTMLInputElement | null>(null), projectInput = useRef<HTMLInputElement | null>(null);
    const recipe = workspace?.project.recipes.find(r => r.id === recipeId) || workspace?.project.recipes[0];
    const candidate = workspace?.project.candidates.find(c => c.id === candidateId) || null;
    const candidates = workspace?.project.candidates.filter(c => c.recipeId === recipeId).slice().reverse() || [];
    const dirty = !!(draft && recipe && canonical(draft) !== canonical(recipe));
    const wav = useMemo(() => candidate && workspace?.blobs[candidate.wavHash] ? fromBase64(workspace.blobs[candidate.wavHash]!) : null, [candidate?.wavHash, workspace?.blobs[candidate?.wavHash || '']]);
    const dirtyRef = useRef(false);
    dirtyRef.current = dirty;
    const commit = async (next: Workspace, message = 'Saved locally') => {
        try {
            const fresh = await saveSaved(next, digest.current);
            digest.current = fresh;
            state.current = next;
            pendingSave.current = null;
            setRecoveryPending(false);
            setWorkspace(next);
            setNotice(message);
        } catch (e) {
            pendingSave.current = next;
            setImportPending(null);
            setRecoveryPending(true);
            throw e;
        }
    };
    const operation = async (label: string, fn: () => Promise<void>) => { if (running.current)
        return; if (pendingSave.current && label !== 'Preparing project copy' && label !== 'Retrying save') {
        setError('STORAGE: An unsaved operation is retained. Retry saving or export a portable recovery copy before reloading.');
        return;
    } running.current = true; setBusy(label); setProgress(0); setError(''); try {
        await fn();
    }
    catch (e) {
        const result = errorResult(e);
        setError(`${result.code}: ${result.message}`);
    }
    finally {
        running.current = false;
        setBusy('');
        worker.current?.terminate();
        worker.current = null;
        rejectJob.current = null;
    } };
    useEffect(() => { let active = true; (async () => { try {
        const loaded = await loadSaved();
        if (!active)
            return;
        const w = loaded.workspace || newWorkspace('My sound studio');
        digest.current = loaded.digest;
        if (!loaded.workspace)
            digest.current = await saveSaved(w, null);
        if (!active)
            return;
        state.current = w;
        setWorkspace(w);
        const r = w.project.recipes.find(r => r.id === w.project.selectedRecipeId) || w.project.recipes[0]!;
        setRecipeId(r.id);
        setDraft(clone(r));
        setLayerId(r.layers[0]!.id);
        setTitle(w.project.title);
        setCandidateId(w.project.candidates.filter(c => c.recipeId === r.id).at(-1)?.id || '');
        setNotice('Saved locally · no account or cloud required');
    }
    catch (e) {
        if (active) {
            setError(errorResult(e).message);
            setNotice('Stored data was preserved. Close other tabs or inspect storage before retrying.');
        }
    } })(); return () => { active = false; worker.current?.terminate(); }; }, []);
    useEffect(() => { let active = true; setListened(false); setNote(candidate?.review.note || ''); setCurrent(false); if (candidate && workspace)
        candidateCurrent(workspace, candidate).then(value => { if (active)
            setCurrent(value); }).catch(() => { }); return () => { active = false; }; }, [candidateId, workspace]);
    useEffect(() => { if (!wav) {
        audio.current?.pause();
        audio.current = null;
        setPlaying(false);
        setPosition(0);
        return;
    } const url = URL.createObjectURL(new Blob([Uint8Array.from(wav)], { type: 'audio/wav' })), player = new Audio(url); player.preload = 'metadata'; player.volume = volume; player.loop = repeat; audio.current = player; setPosition(0); setPlaying(false); player.ontimeupdate = () => setPosition(player.currentTime); player.onended = () => setPlaying(false); player.onerror = () => { setPlaying(false); setError('PLAYBACK: The browser could not play this WAV. The original candidate is preserved.'); }; return () => { player.onerror = null; player.ontimeupdate = null; player.onended = null; player.pause(); player.removeAttribute('src'); player.load(); URL.revokeObjectURL(url); if (audio.current === player)
        audio.current = null; }; }, [wav]);
    useEffect(() => { if (audio.current) {
        audio.current.volume = volume;
        audio.current.loop = repeat;
    } }, [volume, repeat]);
    useEffect(() => { if (!importPending)
        return; const previous = document.activeElement as HTMLElement | null; const modal = document.querySelector('.modal') as HTMLElement | null; const focusables = () => Array.from(modal?.querySelectorAll<HTMLElement>('input,select,textarea,button:not([disabled])') || []); focusables()[0]?.focus(); const keys = (e: KeyboardEvent) => { if (e.key === 'Escape' && !running.current) {
        e.preventDefault();
        setImportPending(null);
    } if (e.key === 'Tab') {
        const list = focusables();
        const first = list[0], last = list.at(-1);
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
        }
        else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
        }
    } }; document.addEventListener('keydown', keys); return () => { document.removeEventListener('keydown', keys); previous?.focus(); }; }, [importPending]);
    useEffect(() => { const before = (e: BeforeUnloadEvent) => { if (dirtyRef.current || running.current || pendingSave.current) {
        e.preventDefault();
        e.returnValue = '';
    } }; window.addEventListener('beforeunload', before); return () => window.removeEventListener('beforeunload', before); }, []);
    function selectRecipe(id: string) { if (running.current || pendingSave.current)
        return; if (dirty && !confirm('Discard the unapplied recipe edits? Saved sounds will not be deleted.'))
        return; const r = state.current?.project.recipes.find(r => r.id === id); if (!r)
        return; setRecipeId(id); setDraft(clone(r)); setLayerId(r.layers[0]!.id); setCandidateId(''); setTab('studio'); setNotice('Recipe selected. Render to create audio.'); }
    async function applyDraft(): Promise<Workspace> { const w = state.current!; if (!draft)
        return w; validateRecipe(draft); if (!dirty)
        return w; const next = updateRecipe(w, draft); await commit(next, 'Recipe saved. Earlier candidates remain available; new audio needs a new approval.'); setDraft(clone(draft)); return next; }
    function runJob(type: string, w: Workspace, args: Record<string, unknown> = {}): Promise<JobResult> { return new Promise((resolve, reject) => { const job = new Worker(new URL('../workers/browser.js', import.meta.url), { type: 'module' }); worker.current = job; rejectJob.current = reject; job.onmessage = e => { const data = e.data as JobResult & {
        type: string;
        value: number;
        error: {
            code: string;
            message: string;
        };
    }; if (data.type === 'progress')
        setProgress(data.value);
    else if (data.type === 'error') {
        job.terminate();
        worker.current = null;
        reject(new Error(`${data.error.code}: ${data.error.message}`));
    }
    else if (data.type === 'complete') {
        job.terminate();
        worker.current = null;
        resolve(data);
    } }; job.onerror = e => { job.terminate(); worker.current = null; reject(new Error(e.message || 'Audio worker failed.')); }; job.postMessage({ type, workspace: w, ...args }); }); }
    const cancel = () => { worker.current?.terminate(); worker.current = null; rejectJob.current?.(new Error('CANCELLED: Operation cancelled; saved project and approved sounds are unchanged.')); rejectJob.current = null; };
    const renderSound = (count = 1) => operation(count === 1 ? 'Rendering candidate' : 'Rendering variations', async () => { let w = await applyDraft(); const r = w.project.recipes.find(r => r.id === recipeId)!; if (count > 1 && Number(r.seed) + count > 4294967295)
        throw new Error('Variation seeds would exceed uint32. Choose a smaller seed.'); if (w.project.candidates.length + count > LIMITS.candidates)
        throw new Error('Remove some unapproved candidates before rendering this batch (32 maximum).'); for (let i = 0; i < count; i++) {
        const seed = count === 1 ? r.seed : String((Number(r.seed) + i + 1) >>> 0);
        const result = await runJob('render', w, { recipeId, seed });
        w = result.workspace!;
        await commit(w, `Saved candidate ${i + 1}${count > 1 ? ` of ${count}` : ''}`);
        setCandidateId(result.candidateId!);
    } setNotice(count > 1 ? 'Four variations saved. Audition the actual WAVs before approval.' : 'Candidate saved. Audition it, then record your review.'); });
    const play = async () => { try {
        if (!audio.current)
            return;
        if (playing) {
            audio.current.pause();
            setPlaying(false);
        }
        else {
            await audio.current.play();
            setPlaying(true);
        }
    }
    catch (e) {
        setError('PLAYBACK: ' + errorResult(e).message);
    } };
    const stop = () => { if (audio.current) {
        audio.current.pause();
        audio.current.currentTime = 0;
    } setPlaying(false); setPosition(0); };
    const portable = () => operation('Preparing project copy', async () => {
        const bytes = await portableBytes(state.current!, draft, pendingSave.current);
        const saved = await deliverFile('sound-design.soundproject.json', bytes, 'application/json');
        setNotice(saved ? 'Portable project prepared, including unsaved work. Local storage was not changed.' :
            'Portable export cancelled. Your local and unsaved work remain unchanged.');
    });
    const retrySave = () => operation('Retrying save', async () => {
        const next = pendingSave.current;
        if (!next) return;
        await commit(next, 'Retained operation saved.');
        const r = next.project.recipes.find(r => r.id === next.project.selectedRecipeId)!;
        setRecipeId(r.id); setDraft(clone(r)); setLayerId(r.layers[0]!.id);
        setTitle(next.project.title); setCandidateId(next.project.candidates.filter(c => c.recipeId === r.id).at(-1)?.id || '');
        setImportPending(null);
    });
    const receiveProject = (bytes: Uint8Array) => operation('Opening project', async () => { if (bytes.length > LIMITS.jsonBytes)
        throw new Error('Project exceeds 96 MiB.'); const w = await verifyWorkspace(parseJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes))); if (!confirm('Replace the current local workspace with this project? Export the current project first to retain a separate copy.'))
        return; await commit(w, 'Project imported, checked and saved locally.'); setTitle(w.project.title); const r = w.project.recipes[0]!; setRecipeId(r.id); setDraft(clone(r)); setLayerId(r.layers[0]!.id); setCandidateId(''); });
    const createProject = () => operation('Creating workspace', async () => { if (!confirm('Create a new local workspace? Save a portable copy of this one first to keep it separately.'))
        return; const w = newWorkspace('Untitled sound project'); await commit(w, 'New workspace saved.'); const r = w.project.recipes[1]!; setDraft(clone(r)); setRecipeId(r.id); setLayerId(r.layers[0]!.id); setCandidateId(''); setTitle(w.project.title); });
    const openProject = () => { if (native)
        void operation('Selecting project', async () => { const file = await nativeImport('workspace'); if (file) {
            running.current = false;
            await receiveProject(file.bytes);
        } });
    else
        projectInput.current?.click(); };
    const chooseSource = () => { if (native)
        void operation('Selecting WAV', async () => { const file = await nativeImport('wav'); if (file) {
            setImportPending(file);
            setRights('unknown');
            setRightsNote('');
            setSourceOrigin('recording');
        } });
    else
        wavInput.current?.click(); };
    const sourceImport = () => operation('Importing WAV', async () => { if (!importPending)
        return; const next = await addSource(state.current!, importPending.bytes, importPending.name, { status: rights, note: rightsNote }, sourceOrigin); await commit(next, 'Original WAV bytes imported. Add the source to a recipe to use it.'); setImportPending(null); setTab('sources'); });
    const approve = () => operation('Verifying and approving', async () => { const result = await runJob('approve', state.current!, { id: candidateId, note, listened }); await commit(result.workspace!, 'Approval saved against this exact candidate and source clearance.'); });
    const exportSound = () => operation('Verifying export', async () => { if (dirty)
        throw new Error('Apply or reset recipe edits before exporting.'); const result = await runJob('export', state.current!, { id: candidateId }); const manifest = result.manifest!, bytes = zipFiles([{ name: manifest.file, bytes: result.wav! }, { name: manifest.file.replace(/\.wav$/, '.json'), bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n') }]); const saved = await deliverFile(manifest.file.replace(/\.wav$/, '.zip'), bytes, 'application/zip'); setNotice(saved ? 'Verified asset ZIP exported: the approved WAV plus its manifest.' : 'Export cancelled. Approved sound preserved.'); });
    const changeLayer = (l: Layer) => setDraft(old => old ? { ...old, layers: old.layers.map(x => x.id === l.id ? l : x) } : old);
    const addLayer = (kind: 'sine' | 'noise') => { if (!draft)
        return; const id = uid('layer'); const length = draft.frames; const layer: Layer = { id, name: kind === 'sine' ? 'New tone' : 'New texture', source: kind === 'sine' ? { type: 'sine', frequencyHz: 440, endFrequencyHz: 440 } : { type: 'noise', color: 'pink' }, gain: .15, pan: 0, offsetFrames: 0, lengthFrames: length, attackFrames: draft.loop.enabled ? 0 : Math.min(48, Math.floor(length / 4)), releaseFrames: draft.loop.enabled ? 0 : Math.min(480, Math.floor(length / 4)), filter: { type: 'none', cutoffHz: 8000, endCutoffHz: 8000 } }; setDraft({ ...draft, layers: [...draft.layers, layer] }); setLayerId(id); };
    const duplicate = () => operation('Duplicating recipe', async () => { const w = await applyDraft(); if (w.project.recipes.length >= LIMITS.recipes)
        throw new Error('Recipe limit reached.'); const r = clone(w.project.recipes.find(r => r.id === recipeId)!); r.id = uid('recipe'); r.name = r.name.slice(0, 130) + ' copy'; const next = clone(w); next.project.recipes.push(r); next.project.revision++; await commit(next); setRecipeId(r.id); setDraft(r); setLayerId(r.layers[0]!.id); setCandidateId(''); });
    if (!workspace || !draft)
        return <main className="boot"><Icon name="wave" size={42}/><h1>Sound Design</h1><p>{notice}</p>{error ? <p role="alert">{error}</p> : null}<button onClick={() => location.reload()}>Retry loading</button></main>;
    return <div className="app-shell">
 <aside className="sidebar"><div className="brand"><div className="brand-mark"><Icon name="wave" size={28}/></div><div>Sound Design<small>Nobodyworld</small></div></div><div className="sidebar-heading">SOUND LIBRARY <span>{workspace.project.recipes.length}</span></div><nav aria-label="Recipes">{workspace.project.recipes.map((r, i) => <button className={`recipe-nav ${r.id === recipeId && tab === 'studio' ? 'active' : ''}`} key={r.id} onClick={() => selectRecipe(r.id)} disabled={!!busy || recoveryPending}><span className="recipe-number">{String(i + 1).padStart(2, '0')}</span><span>{r.name}<small>{FAMILY_LABELS[r.family]}</small></span>{r.loop.enabled ? <Icon name="loop" size={14}/> : null}</button>)}</nav><button className={`sources-nav ${tab === 'sources' ? 'active' : ''}`} onClick={() => setTab('sources')}><Icon name="folder" size={18}/>Recorded sources<span>{workspace.project.sources.length}</span></button><div className="sidebar-bottom"><div className="inline"><span className="online-dot"/>Local production</div><p>No uploads. No account.<br />Your sound, your files.</p><button className="quiet" onClick={() => setShowHelp(!showHelp)}><Icon name="help" size={16}/>Workflow & boundaries</button><div className="version">v0.1.0-alpha.1 · {native ? 'Tauri desktop' : 'Browser studio'}</div></div></aside>
 <div className="workspace-shell"><header className="topbar"><div className="project-title"><Icon name="folder" size={17}/><input aria-label="Project name" value={title} maxLength={160} disabled={!!busy || recoveryPending} onChange={(e: InputEvent) => setTitle(e.currentTarget.value)} onBlur={() => { if (title !== workspace.project.title)
        void operation('Saving project name', async () => { if (!title.trim())
            throw new Error('Project name cannot be empty.'); const next = clone(state.current!); next.project.title = title.trim(); next.project.revision++; await commit(next); }); }}/></div><div className="inline"><button disabled={!!busy || recoveryPending} onClick={() => void createProject()}><Icon name="plus" size={15}/>New</button><button disabled={!!busy || recoveryPending} onClick={openProject}><Icon name="folder" size={15}/>Open project</button><button disabled={!!busy} onClick={() => void portable()}><Icon name="download" size={15}/>Save portable copy</button></div></header>
 <div className={`message-bar ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}><span>{error || notice}</span>{error ? <button className="quiet" onClick={() => setError('')} aria-label="Dismiss error">Dismiss</button> : <span className="status-detail">48 kHz · PCM16</span>}</div>
 {recoveryPending ? <section className="help-panel" role="alert"><p>The last operation could not be saved. Its exact result is retained in memory. Retry saving, or save a portable recovery copy before reloading. Other edits are paused.</p><button disabled={!!busy} onClick={() => void retrySave()}>Retry save</button></section> : null}
 {showHelp ? <section className="help-panel"><div className="section-heading"><h2>A small studio. A complete sound.</h2><button onClick={() => setShowHelp(false)}>Close</button></div><p>1. Choose a recipe and edit its layers. 2. Render one candidate or four variations. 3. Audition the actual WAV, compare A/B and check source rights. 4. Approve the exact candidate, then export its WAV + manifest ZIP.</p><p>Changes save locally. A portable project copy includes all original source audio and candidate history. This development build does not record your microphone, generate speech, load AI models, or send files over the network. Native Windows installation and artistic listening remain separate qualification gates.</p></section> : null}
 {tab === 'sources' ? <main className="sources-page"><div className="section-heading"><div><h1>Recorded sources</h1><p className="muted">Original bytes, preserved. Use a recording to add real-world character.</p></div><button className="primary" onClick={chooseSource} disabled={!!busy || recoveryPending}><Icon name="plus"/>Import WAV</button></div><p className="small muted">48 kHz, signed PCM16, mono or stereo · up to 32 MiB per source. Other encodings are rejected, never silently converted.</p>{workspace.project.sources.length === 0 ? <div className="empty-state"><Icon name="folder" size={40}/><h2>Bring in a sound you can use</h2><p>Import a recording you own or have permission to process. No microphone access is requested.</p><button onClick={chooseSource} disabled={!!busy || recoveryPending}>Choose WAV file</button></div> : workspace.project.sources.map(s => <SourceRow key={s.hash} source={s} disabled={!!busy || recoveryPending} onAttach={() => void operation('Attaching source', async () => { const w = await applyDraft(), next = attachSource(w, recipeId, s.hash); await commit(next, 'Recorded source added to recipe.'); setDraft(clone(next.project.recipes.find(r => r.id === recipeId)!)); setTab('studio'); })} onRights={r => void operation('Saving source clearance', async () => { await commit(setSourceRights(state.current!, s.hash, r)); })}/>)}</main> :
            <main className="studio-grid"><div className="editor"><div className="recipe-heading"><div><p className="category">{FAMILY_LABELS[draft.family]}</p><input className="recipe-name" aria-label="Recipe name" maxLength={160} value={draft.name} disabled={!!busy || recoveryPending} onChange={(e: InputEvent) => setDraft({ ...draft, name: e.currentTarget.value })}/><p>{FAMILY_NOTES[draft.family]}</p></div><button className="icon-button" aria-label="Duplicate recipe" disabled={!!busy || recoveryPending} onClick={() => void duplicate()}><Icon name="copy"/></button></div>
 <section className="audition-panel"><div className="section-heading"><div className="inline"><span className={`status-dot ${candidate ? 'rendered' : ''}`}/><span>{candidate ? `Candidate · seed ${candidate.recipe.seed}` : 'Render a candidate to hear this recipe'}</span></div><span className="small muted">{candidate?.recipe.channels === 2 ? 'STEREO' : 'MONO'}</span></div><Waveform bytes={wav} progress={candidate ? position / candidate.analysis.durationSeconds : 0}/><div className="wave-labels"><span>0:00</span><span>{candidate ? `${candidate.analysis.durationSeconds.toFixed(2)} s` : `${(draft.frames / 48000).toFixed(2)} s planned`}</span></div><div className="transport"><div className="inline"><button className="play-button" disabled={!wav} onClick={() => void play()} aria-label={playing ? 'Pause candidate' : 'Play candidate'}><Icon name={playing ? 'pause' : 'play'} size={22}/></button><button className="icon-button" disabled={!wav} onClick={stop} aria-label="Stop playback"><Icon name="stop" size={17}/></button><label className="check compact"><input type="checkbox" checked={repeat} onChange={(e: InputEvent) => setRepeat(e.currentTarget.checked)}/><Icon name="loop" size={16}/>Loop</label></div><div className="ab-buttons"><button disabled={!comparison.a} onClick={() => setCandidateId(comparison.a)} className={candidateId === comparison.a ? 'selected' : ''}>A</button><button disabled={!comparison.b} onClick={() => setCandidateId(comparison.b)} className={candidateId === comparison.b ? 'selected' : ''}>B</button></div><label className="volume"><Icon name="volume" size={16}/><input aria-label="Audition volume" type="range" min="0" max="1" step=".01" value={volume} onChange={(e: InputEvent) => setVolume(Number(e.currentTarget.value))}/><span>{Math.round(volume * 100)}%</span></label></div>{candidate ? <input className="seek" aria-label="Playback position" type="range" min="0" max={candidate.analysis.durationSeconds} step=".01" value={position} onChange={(e: InputEvent) => { if (audio.current)
                audio.current.currentTime = Number(e.currentTarget.value); setPosition(Number(e.currentTarget.value)); }}/> : null}
 <div className="meters"><div><span>Sample peak</span><strong>{candidate ? db(candidate.analysis.peakDbfs) : '—'}<small> dBFS</small></strong></div><div><span>RMS level</span><strong>{candidate ? db(candidate.analysis.rmsDbfs) : '—'}<small> dBFS</small></strong></div><div><span>Clipped samples</span><strong className={candidate?.analysis.clippedSamples ? 'danger-text' : ''}>{candidate ? candidate.analysis.clippedSamples : '—'}</strong></div><div><span>Loop boundary step</span><strong>{candidate?.recipe.loop.enabled ? candidate.analysis.loopBoundaryJump.toFixed(5) : '—'}</strong></div></div></section>
 <section className="recipe-controls"><div className="section-heading"><h2>Recipe controls</h2><span className={dirty ? 'modified' : 'small muted'}>{dirty ? 'Unapplied edits' : 'Saved recipe'}</span></div><fieldset disabled={!!busy || recoveryPending}><div className="control-grid"><Field label="Duration · seconds"><input type="number" step=".01" min=".001" max={draft.loop.enabled ? 60 : 15} value={Number((draft.frames / 48000).toFixed(3))} onChange={(e: InputEvent) => { const value = Number(e.currentTarget.value); if (value > 0 && value <= (draft.loop.enabled ? 60 : 15))
                setDraft(resizeRecipe(draft, Math.max(48, Math.round(value * 48000)))); }}/></Field><Field label="Seed · unsigned 32-bit"><input inputMode="numeric" value={draft.seed} maxLength={10} onChange={(e: InputEvent) => setDraft({ ...draft, seed: e.currentTarget.value })}/></Field><Field label="Channels"><select value={draft.channels} onChange={(e: SelectEvent) => setDraft({ ...draft, channels: Number(e.currentTarget.value) as 1 | 2 })}><option value="1">Mono</option><option value="2">Stereo</option></select></Field><Slider label="Master gain" value={draft.masterGain} min={0} max={1.5} onChange={value => setDraft({ ...draft, masterGain: value })} format={v => `${Math.round(v * 100)}%`}/>{draft.loop.enabled ? <Field label="Loop crossfade · ms"><input type="number" min=".1" max={draft.frames / 192} step="1" value={draft.loop.crossfadeFrames / 48} onChange={(e: InputEvent) => setDraft({ ...draft, loop: { enabled: true, crossfadeFrames: Math.round(Number(e.currentTarget.value) * 48) } })}/></Field> : null}</div></fieldset><div className="render-actions"><div className="inline"><button disabled={!!busy || recoveryPending || !dirty} onClick={() => void operation('Saving recipe', async () => { await applyDraft(); })}>Apply edits</button><button className="quiet" disabled={!!busy || recoveryPending || !dirty} onClick={() => setDraft(clone(recipe!))}>Reset edits</button></div><div className="inline"><button disabled={!!busy || recoveryPending} onClick={() => void renderSound(4)}><Icon name="shuffle" size={16}/>Four variations</button><button className="primary" disabled={!!busy || recoveryPending} onClick={() => void renderSound()}><Icon name="wave" size={17}/>Render sound</button></div></div>{busy ? <div className="job-status"><progress max="1" value={progress}/><span>{busy} {progress ? `${Math.round(progress * 100)}%` : ''}</span><button onClick={cancel} disabled={!worker.current}>Cancel</button></div> : null}</section>
 <LayerEditor recipe={draft} selected={layerId} onSelect={setLayerId} onChange={changeLayer} onAdd={addLayer} onRemove={() => { if (draft.layers.length > 1)
                setDraft({ ...draft, layers: draft.layers.filter(l => l.id !== (draft.layers.find(l => l.id === layerId) || draft.layers[0])!.id) }); }} disabled={!!busy || recoveryPending}/>
 </div><aside className="review-panel"><div className="section-heading"><h2>Variations</h2><span className="count">{candidates.length}</span></div><p className="small muted">Keep the takes worth hearing again.</p><div className="candidate-list">{candidates.length === 0 ? <div className="empty-variations"><Icon name="wave" size={30}/><p>No candidates yet.</p><small>Render a sound to begin.</small></div> : candidates.map((c, i) => <button key={c.id} className={`candidate ${candidateId === c.id ? 'selected' : ''}`} onClick={() => setCandidateId(c.id)} disabled={!!busy || recoveryPending}><div className="section-heading"><strong>Take {String(candidates.length - i).padStart(2, '0')}</strong><span className={`review-state ${c.review.status}`}>{c.review.status === 'approved' ? 'Approved' : c.review.status === 'rejected' ? 'Rejected' : 'Unreviewed'}</span></div><small>Seed {c.recipe.seed} · {c.analysis.durationSeconds.toFixed(2)} s</small><Waveform encoded={workspace.blobs[c.wavHash]!} small/></button>)}</div>{candidate ? <div className="candidate-review"><div className="section-heading"><h3>Review this take</h3><div className="inline"><button onClick={() => setComparison({ ...comparison, a: candidateId })}>Set A</button><button onClick={() => setComparison({ ...comparison, b: candidateId })}>Set B</button></div></div><p className="small muted hash">SHA-256 {candidate.wavHash.slice(0, 24)}…</p>{!current || dirty ? <p className="warning">Recipe changed or edits are pending. Apply/reset and render before approving or exporting.</p> : null}<label className="check review-check"><input type="checkbox" checked={listened} disabled={!!busy || recoveryPending || !current || dirty} onChange={(e: InputEvent) => setListened(e.currentTarget.checked)}/><span>I listened to this exact candidate and accept its sound quality.</span></label><label className="field"><span>Listening notes</span><textarea rows={3} maxLength={1000} value={note} disabled={!!busy || recoveryPending} placeholder="Character, context, loop quality…" onChange={(e: {
                currentTarget: HTMLTextAreaElement;
            }) => setNote(e.currentTarget.value)}/></label><button className="primary full-width" disabled={!!busy || recoveryPending || !listened || !current || dirty} onClick={() => void approve()}><Icon name="check" size={17}/>Approve this take</button><button className="full-width" disabled={!!busy || recoveryPending || !current || dirty || candidate.review.status !== 'approved'} onClick={() => void exportSound()}><Icon name="download" size={17}/>Export WAV + manifest</button><div className="inline review-secondary"><button className="quiet" disabled={!!busy || recoveryPending} onClick={() => void operation('Saving review', async () => { await commit(rejectCandidate(state.current!, candidateId, note)); })}>Reject take</button><button className="quiet danger-text" disabled={!!busy || recoveryPending || candidate.review.status === 'approved'} onClick={() => void operation('Removing candidate', async () => { await commit(removeCandidate(state.current!, candidateId)); setCandidateId(''); })}>Remove</button></div><p className="fine-print">Approval is your listening and rights attestation—not an automated quality score or legal clearance.</p></div> : null}<button className="import-shortcut" onClick={chooseSource} disabled={!!busy || recoveryPending}><Icon name="plus" size={15}/>Add a recorded source</button></aside></main>}
 <footer className="statusbar"><span>{workspace.project.recipes.length} recipes · {workspace.project.sources.length} sources · {workspace.project.candidates.length}/32 candidates</span><span>Engine 0.1.0 · Local revision {workspace.project.revision}</span></footer></div>
 <input ref={wavInput} className="sr-only" type="file" accept=".wav,audio/wav" aria-label="Import source WAV" onChange={(e: InputEvent) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file)
        void operation('Reading WAV', async () => { if (file.size > LIMITS.sourceBytes)
            throw new Error('WAV exceeds 32 MiB.'); setImportPending({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }); setRights('unknown'); setRightsNote(''); setSourceOrigin('recording'); }); }}/>
 <input ref={projectInput} className="sr-only" type="file" accept=".json" aria-label="Open portable project" onChange={(e: InputEvent) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) {
        if (file.size > LIMITS.jsonBytes) {
            setError('Project exceeds 96 MiB.');
            return;
        }
        file.arrayBuffer().then(b => receiveProject(new Uint8Array(b))).catch(e => setError(errorResult(e).message));
    } }}/>
 {importPending ? <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="import-title"><h2 id="import-title">Import recorded source</h2><p>{importPending.name}</p><p className="small muted">Your original file stays unchanged. A byte-identical copy is stored inside this local project.</p><Field label="Source rights"><select value={rights} onChange={(e: SelectEvent) => setRights(e.currentTarget.value as typeof rights)}><option value="unknown">Unknown — not cleared for export</option><option value="owned">I own this recording</option><option value="licensed">I have a license for this use</option></select></Field><Field label="Source origin"><select value={sourceOrigin} onChange={(e: SelectEvent) => setSourceOrigin(e.currentTarget.value as typeof sourceOrigin)}><option value="recording">Original / supplied recording</option><option value="synthetic-fixture">Generated synthetic fixture</option></select></Field><Field label="Recording / license note"><input value={rightsNote} maxLength={1000} onChange={(e: InputEvent) => setRightsNote(e.currentTarget.value)} placeholder="Where it came from and permitted use"/></Field><div className="modal-actions"><button disabled={!!busy || recoveryPending} onClick={() => setImportPending(null)}>Cancel</button><button className="primary" disabled={!!busy || recoveryPending} onClick={() => void sourceImport()}>Import source</button></div>{error ? <p role="alert" className="danger-text">{error}</p> : null}</section></div> : null}
 </div>;
}
