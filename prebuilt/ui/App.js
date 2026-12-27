import { h, useState, useEffect, useMemo, useRef } from './react.js';
import { newWorkspace, clone, canonical, parseJson, verifyWorkspace, updateRecipe, validateRecipe, resizeRecipe, addSource, attachSource, setSourceRights, rejectCandidate, removeCandidate, fromBase64, zipFiles, uid, errorResult, LIMITS, FAMILY_LABELS, FAMILY_NOTES, candidateCurrent } from '../core/index.js';
import { loadSaved, saveSaved, deliverFile, native, nativeImport } from './storage.js';
import { Icon } from './icons.js';
import { Waveform } from './Waveform.js';
import { LayerEditor } from './LayerEditor.js';
import { SourceRow } from './Sources.js';
import { Field, Slider } from './controls.js';
const db = (v) => v === null ? '−∞' : v.toFixed(1);
export function App() {
    const [workspace, setWorkspace] = useState(null), [draft, setDraft] = useState(null), [recipeId, setRecipeId] = useState('metal-strike');
    const [candidateId, setCandidateId] = useState(''), [layerId, setLayerId] = useState('body'), [tab, setTab] = useState('studio');
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState('Loading local workspace…');
    const [playing, setPlaying] = useState(false), [position, setPosition] = useState(0), [volume, setVolume] = useState(.65), [repeat, setRepeat] = useState(false);
    const [listened, setListened] = useState(false), [note, setNote] = useState(''), [comparison, setComparison] = useState({ a: '', b: '' }), [current, setCurrent] = useState(false);
    const [importPending, setImportPending] = useState(null), [rights, setRights] = useState('unknown'), [rightsNote, setRightsNote] = useState(''), [sourceOrigin, setSourceOrigin] = useState('recording');
    const [title, setTitle] = useState(''), [showHelp, setShowHelp] = useState(false);
    const state = useRef(null), digest = useRef(null), running = useRef(false), worker = useRef(null), rejectJob = useRef(null), audio = useRef(null), wavInput = useRef(null), projectInput = useRef(null);
    const recipe = workspace?.project.recipes.find(r => r.id === recipeId) || workspace?.project.recipes[0];
    const candidate = workspace?.project.candidates.find(c => c.id === candidateId) || null;
    const candidates = workspace?.project.candidates.filter(c => c.recipeId === recipeId).slice().reverse() || [];
    const dirty = !!(draft && recipe && canonical(draft) !== canonical(recipe));
    const wav = useMemo(() => candidate && workspace?.blobs[candidate.wavHash] ? fromBase64(workspace.blobs[candidate.wavHash]) : null, [candidate?.wavHash, workspace?.blobs[candidate?.wavHash || '']]);
    const dirtyRef = useRef(false);
    dirtyRef.current = dirty;
    const commit = async (next, message = 'Saved locally') => { const fresh = await saveSaved(next, digest.current); digest.current = fresh; state.current = next; setWorkspace(next); setNotice(message); };
    const operation = async (label, fn) => {
        if (running.current)
            return;
        running.current = true;
        setBusy(label);
        setProgress(0);
        setError('');
        try {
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
        }
    };
    useEffect(() => {
        let active = true;
        (async () => {
            try {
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
                const r = w.project.recipes.find(r => r.id === w.project.selectedRecipeId) || w.project.recipes[0];
                setRecipeId(r.id);
                setDraft(clone(r));
                setLayerId(r.layers[0].id);
                setTitle(w.project.title);
                setCandidateId(w.project.candidates.filter(c => c.recipeId === r.id).at(-1)?.id || '');
                setNotice('Saved locally · no account or cloud required');
            }
            catch (e) {
                if (active) {
                    setError(errorResult(e).message);
                    setNotice('Stored data was preserved. Close other tabs or inspect storage before retrying.');
                }
            }
        })();
        return () => { active = false; worker.current?.terminate(); };
    }, []);
    useEffect(() => {
        let active = true;
        setListened(false);
        setNote(candidate?.review.note || '');
        setCurrent(false);
        if (candidate && workspace)
            candidateCurrent(workspace, candidate).then(value => {
                if (active)
                    setCurrent(value);
            }).catch(() => { });
        return () => { active = false; };
    }, [candidateId, workspace]);
    useEffect(() => {
        if (!wav) {
            audio.current?.pause();
            audio.current = null;
            setPlaying(false);
            setPosition(0);
            return;
        }
        const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), player = new Audio(url);
        player.preload = 'metadata';
        player.volume = volume;
        player.loop = repeat;
        audio.current = player;
        setPosition(0);
        setPlaying(false);
        player.ontimeupdate = () => setPosition(player.currentTime);
        player.onended = () => setPlaying(false);
        player.onerror = () => { setPlaying(false); setError('PLAYBACK: The browser could not play this WAV. The original candidate is preserved.'); };
        return () => {
            player.onerror = null;
            player.ontimeupdate = null;
            player.onended = null;
            player.pause();
            player.removeAttribute('src');
            player.load();
            URL.revokeObjectURL(url);
            if (audio.current === player)
                audio.current = null;
        };
    }, [wav]);
    useEffect(() => {
        if (audio.current) {
            audio.current.volume = volume;
            audio.current.loop = repeat;
        }
    }, [volume, repeat]);
    useEffect(() => {
        if (!importPending)
            return;
        const previous = document.activeElement;
        const modal = document.querySelector('.modal');
        const focusables = () => Array.from(modal?.querySelectorAll('input,select,textarea,button:not([disabled])') || []);
        focusables()[0]?.focus();
        const keys = (e) => {
            if (e.key === 'Escape' && !running.current) {
                e.preventDefault();
                setImportPending(null);
            }
            if (e.key === 'Tab') {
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
            }
        };
        document.addEventListener('keydown', keys);
        return () => { document.removeEventListener('keydown', keys); previous?.focus(); };
    }, [importPending]);
    useEffect(() => {
        const before = (e) => {
            if (dirtyRef.current || running.current) {
                e.preventDefault();
                e.returnValue = '';
            }
        };
        window.addEventListener('beforeunload', before);
        return () => window.removeEventListener('beforeunload', before);
    }, []);
    function selectRecipe(id) {
        if (running.current)
            return;
        if (dirty && !confirm('Discard the unapplied recipe edits? Saved sounds will not be deleted.'))
            return;
        const r = state.current?.project.recipes.find(r => r.id === id);
        if (!r)
            return;
        setRecipeId(id);
        setDraft(clone(r));
        setLayerId(r.layers[0].id);
        setCandidateId('');
        setTab('studio');
        setNotice('Recipe selected. Render to create audio.');
    }
    async function applyDraft() {
        const w = state.current;
        if (!draft)
            return w;
        validateRecipe(draft);
        if (!dirty)
            return w;
        const next = updateRecipe(w, draft);
        await commit(next, 'Recipe saved. Earlier candidates remain available; new audio needs a new approval.');
        setDraft(clone(draft));
        return next;
    }
    function runJob(type, w, args = {}) {
        return new Promise((resolve, reject) => {
            const job = new Worker(new URL('../workers/browser.js', import.meta.url), { type: 'module' });
            worker.current = job;
            rejectJob.current = reject;
            job.onmessage = e => {
                const data = e.data;
                if (data.type === 'progress')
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
                }
            };
            job.onerror = e => { job.terminate(); worker.current = null; reject(new Error(e.message || 'Audio worker failed.')); };
            job.postMessage({ type, workspace: w, ...args });
        });
    }
    const cancel = () => { worker.current?.terminate(); worker.current = null; rejectJob.current?.(new Error('CANCELLED: Operation cancelled; saved project and approved sounds are unchanged.')); rejectJob.current = null; };
    const renderSound = (count = 1) => operation(count === 1 ? 'Rendering candidate' : 'Rendering variations', async () => {
        let w = await applyDraft();
        const r = w.project.recipes.find(r => r.id === recipeId);
        if (count > 1 && Number(r.seed) + count > 4294967295)
            throw new Error('Variation seeds would exceed uint32. Choose a smaller seed.');
        if (w.project.candidates.length + count > LIMITS.candidates)
            throw new Error('Remove some unapproved candidates before rendering this batch (32 maximum).');
        for (let i = 0; i < count; i++) {
            const seed = count === 1 ? r.seed : String((Number(r.seed) + i + 1) >>> 0);
            const result = await runJob('render', w, { recipeId, seed });
            w = result.workspace;
            await commit(w, `Saved candidate ${i + 1}${count > 1 ? ` of ${count}` : ''}`);
            setCandidateId(result.candidateId);
        }
        setNotice(count > 1 ? 'Four variations saved. Audition the actual WAVs before approval.' : 'Candidate saved. Audition it, then record your review.');
    });
    const play = async () => {
        try {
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
        }
    };
    const stop = () => {
        if (audio.current) {
            audio.current.pause();
            audio.current.currentTime = 0;
        }
        setPlaying(false);
        setPosition(0);
    };
    const portable = () => operation('Preparing project copy', async () => { const w = await applyDraft(); await deliverFile('sound-design.soundproject.json', new TextEncoder().encode(canonical(w)), 'application/json'); setNotice('Portable project prepared. It contains source audio, recipes and candidate history.'); });
    const receiveProject = (bytes) => operation('Opening project', async () => {
        if (bytes.length > LIMITS.jsonBytes)
            throw new Error('Project exceeds 96 MiB.');
        const w = await verifyWorkspace(parseJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
        if (!confirm('Replace the current local workspace with this project? Export the current project first to retain a separate copy.'))
            return;
        await commit(w, 'Project imported, checked and saved locally.');
        setTitle(w.project.title);
        const r = w.project.recipes[0];
        setRecipeId(r.id);
        setDraft(clone(r));
        setLayerId(r.layers[0].id);
        setCandidateId('');
    });
    const createProject = () => operation('Creating workspace', async () => {
        if (!confirm('Create a new local workspace? Save a portable copy of this one first to keep it separately.'))
            return;
        const w = newWorkspace('Untitled sound project');
        await commit(w, 'New workspace saved.');
        const r = w.project.recipes[1];
        setDraft(clone(r));
        setRecipeId(r.id);
        setLayerId(r.layers[0].id);
        setCandidateId('');
        setTitle(w.project.title);
    });
    const openProject = () => {
        if (native)
            void operation('Selecting project', async () => {
                const file = await nativeImport('workspace');
                if (file) {
                    running.current = false;
                    await receiveProject(file.bytes);
                }
            });
        else
            projectInput.current?.click();
    };
    const chooseSource = () => {
        if (native)
            void operation('Selecting WAV', async () => {
                const file = await nativeImport('wav');
                if (file) {
                    setImportPending(file);
                    setRights('unknown');
                    setRightsNote('');
                    setSourceOrigin('recording');
                }
            });
        else
            wavInput.current?.click();
    };
    const sourceImport = () => operation('Importing WAV', async () => {
        if (!importPending)
            return;
        const next = await addSource(state.current, importPending.bytes, importPending.name, { status: rights, note: rightsNote }, sourceOrigin);
        await commit(next, 'Original WAV bytes imported. Add the source to a recipe to use it.');
        setImportPending(null);
        setTab('sources');
    });
    const approve = () => operation('Verifying and approving', async () => { const result = await runJob('approve', state.current, { id: candidateId, note, listened }); await commit(result.workspace, 'Approval saved against this exact candidate and source clearance.'); });
    const exportSound = () => operation('Verifying export', async () => {
        if (dirty)
            throw new Error('Apply or reset recipe edits before exporting.');
        const result = await runJob('export', state.current, { id: candidateId });
        const manifest = result.manifest, bytes = zipFiles([{ name: manifest.file, bytes: result.wav }, { name: manifest.file.replace(/\.wav$/, '.json'), bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n') }]);
        const saved = await deliverFile(manifest.file.replace(/\.wav$/, '.zip'), bytes, 'application/zip');
        setNotice(saved ? 'Verified asset ZIP exported: the approved WAV plus its manifest.' : 'Export cancelled. Approved sound preserved.');
    });
    const changeLayer = (l) => setDraft(old => old ? { ...old, layers: old.layers.map(x => x.id === l.id ? l : x) } : old);
    const addLayer = (kind) => {
        if (!draft)
            return;
        const id = uid('layer');
        const length = draft.frames;
        const layer = { id, name: kind === 'sine' ? 'New tone' : 'New texture', source: kind === 'sine' ? { type: 'sine', frequencyHz: 440, endFrequencyHz: 440 } : { type: 'noise', color: 'pink' }, gain: .15, pan: 0, offsetFrames: 0, lengthFrames: length, attackFrames: draft.loop.enabled ? 0 : Math.min(48, Math.floor(length / 4)), releaseFrames: draft.loop.enabled ? 0 : Math.min(480, Math.floor(length / 4)), filter: { type: 'none', cutoffHz: 8000, endCutoffHz: 8000 } };
        setDraft({ ...draft, layers: [...draft.layers, layer] });
        setLayerId(id);
    };
    const duplicate = () => operation('Duplicating recipe', async () => {
        const w = await applyDraft();
        if (w.project.recipes.length >= LIMITS.recipes)
            throw new Error('Recipe limit reached.');
        const r = clone(w.project.recipes.find(r => r.id === recipeId));
        r.id = uid('recipe');
        r.name = r.name.slice(0, 130) + ' copy';
        const next = clone(w);
        next.project.recipes.push(r);
        next.project.revision++;
        await commit(next);
        setRecipeId(r.id);
        setDraft(r);
        setLayerId(r.layers[0].id);
        setCandidateId('');
    });
    if (!workspace || !draft)
        return h("main", { className: "boot" },
            h(Icon, { name: "wave", size: 42 }),
            h("h1", null, "Sound Design"),
            h("p", null, notice),
            error ? h("p", { role: "alert" }, error) : null,
            h("button", { onClick: () => location.reload() }, "Retry loading"));
    return h("div", { className: "app-shell" },
        h("aside", { className: "sidebar" },
            h("div", { className: "brand" },
                h("div", { className: "brand-mark" },
                    h(Icon, { name: "wave", size: 28 })),
                h("div", null,
                    "Sound Design",
                    h("small", null, "Nobodyworld"))),
            h("div", { className: "sidebar-heading" },
                "SOUND LIBRARY ",
                h("span", null, workspace.project.recipes.length)),
            h("nav", { "aria-label": "Recipes" }, workspace.project.recipes.map((r, i) => h("button", { className: `recipe-nav ${r.id === recipeId && tab === 'studio' ? 'active' : ''}`, key: r.id, onClick: () => selectRecipe(r.id), disabled: !!busy },
                h("span", { className: "recipe-number" }, String(i + 1).padStart(2, '0')),
                h("span", null,
                    r.name,
                    h("small", null, FAMILY_LABELS[r.family])),
                r.loop.enabled ? h(Icon, { name: "loop", size: 14 }) : null))),
            h("button", { className: `sources-nav ${tab === 'sources' ? 'active' : ''}`, onClick: () => setTab('sources') },
                h(Icon, { name: "folder", size: 18 }),
                "Recorded sources",
                h("span", null, workspace.project.sources.length)),
            h("div", { className: "sidebar-bottom" },
                h("div", { className: "inline" },
                    h("span", { className: "online-dot" }),
                    "Local production"),
                h("p", null,
                    "No uploads. No account.",
                    h("br", null),
                    "Your sound, your files."),
                h("button", { className: "quiet", onClick: () => setShowHelp(!showHelp) },
                    h(Icon, { name: "help", size: 16 }),
                    "Workflow & boundaries"),
                h("div", { className: "version" },
                    "v0.1.0-alpha.1 \u00B7 ",
                    native ? 'Tauri desktop' : 'Browser studio'))),
        h("div", { className: "workspace-shell" },
            h("header", { className: "topbar" },
                h("div", { className: "project-title" },
                    h(Icon, { name: "folder", size: 17 }),
                    h("input", { "aria-label": "Project name", value: title, maxLength: 160, disabled: !!busy, onChange: (e) => setTitle(e.currentTarget.value), onBlur: () => {
                            if (title !== workspace.project.title)
                                void operation('Saving project name', async () => {
                                    if (!title.trim())
                                        throw new Error('Project name cannot be empty.');
                                    const next = clone(state.current);
                                    next.project.title = title.trim();
                                    next.project.revision++;
                                    await commit(next);
                                });
                        } })),
                h("div", { className: "inline" },
                    h("button", { disabled: !!busy, onClick: () => void createProject() },
                        h(Icon, { name: "plus", size: 15 }),
                        "New"),
                    h("button", { disabled: !!busy, onClick: openProject },
                        h(Icon, { name: "folder", size: 15 }),
                        "Open project"),
                    h("button", { disabled: !!busy, onClick: () => void portable() },
                        h(Icon, { name: "download", size: 15 }),
                        "Save portable copy"))),
            h("div", { className: `message-bar ${error ? 'error' : ''}`, role: error ? 'alert' : 'status' },
                h("span", null, error || notice),
                error ? h("button", { className: "quiet", onClick: () => setError(''), "aria-label": "Dismiss error" }, "Dismiss") : h("span", { className: "status-detail" }, "48 kHz \u00B7 PCM16")),
            showHelp ? h("section", { className: "help-panel" },
                h("div", { className: "section-heading" },
                    h("h2", null, "A small studio. A complete sound."),
                    h("button", { onClick: () => setShowHelp(false) }, "Close")),
                h("p", null, "1. Choose a recipe and edit its layers. 2. Render one candidate or four variations. 3. Audition the actual WAV, compare A/B and check source rights. 4. Approve the exact candidate, then export its WAV + manifest ZIP."),
                h("p", null, "Changes save locally. A portable project copy includes all original source audio and candidate history. This development build does not record your microphone, generate speech, load AI models, or send files over the network. Native Windows installation and artistic listening remain separate qualification gates.")) : null,
            tab === 'sources' ? h("main", { className: "sources-page" },
                h("div", { className: "section-heading" },
                    h("div", null,
                        h("h1", null, "Recorded sources"),
                        h("p", { className: "muted" }, "Original bytes, preserved. Use a recording to add real-world character.")),
                    h("button", { className: "primary", onClick: chooseSource, disabled: !!busy },
                        h(Icon, { name: "plus" }),
                        "Import WAV")),
                h("p", { className: "small muted" }, "48 kHz, signed PCM16, mono or stereo \u00B7 up to 32 MiB per source. Other encodings are rejected, never silently converted."),
                workspace.project.sources.length === 0 ? h("div", { className: "empty-state" },
                    h(Icon, { name: "folder", size: 40 }),
                    h("h2", null, "Bring in a sound you can use"),
                    h("p", null, "Import a recording you own or have permission to process. No microphone access is requested."),
                    h("button", { onClick: chooseSource, disabled: !!busy }, "Choose WAV file")) : workspace.project.sources.map(s => h(SourceRow, { key: s.hash, source: s, disabled: !!busy, onAttach: () => void operation('Attaching source', async () => { const w = await applyDraft(), next = attachSource(w, recipeId, s.hash); await commit(next, 'Recorded source added to recipe.'); setDraft(clone(next.project.recipes.find(r => r.id === recipeId))); setTab('studio'); }), onRights: r => void operation('Saving source clearance', async () => { await commit(setSourceRights(state.current, s.hash, r)); }) }))) :
                h("main", { className: "studio-grid" },
                    h("div", { className: "editor" },
                        h("div", { className: "recipe-heading" },
                            h("div", null,
                                h("p", { className: "category" }, FAMILY_LABELS[draft.family]),
                                h("input", { className: "recipe-name", "aria-label": "Recipe name", maxLength: 160, value: draft.name, disabled: !!busy, onChange: (e) => setDraft({ ...draft, name: e.currentTarget.value }) }),
                                h("p", null, FAMILY_NOTES[draft.family])),
                            h("button", { className: "icon-button", "aria-label": "Duplicate recipe", disabled: !!busy, onClick: () => void duplicate() },
                                h(Icon, { name: "copy" }))),
                        h("section", { className: "audition-panel" },
                            h("div", { className: "section-heading" },
                                h("div", { className: "inline" },
                                    h("span", { className: `status-dot ${candidate ? 'rendered' : ''}` }),
                                    h("span", null, candidate ? `Candidate · seed ${candidate.recipe.seed}` : 'Render a candidate to hear this recipe')),
                                h("span", { className: "small muted" }, candidate?.recipe.channels === 2 ? 'STEREO' : 'MONO')),
                            h(Waveform, { bytes: wav, progress: candidate ? position / candidate.analysis.durationSeconds : 0 }),
                            h("div", { className: "wave-labels" },
                                h("span", null, "0:00"),
                                h("span", null, candidate ? `${candidate.analysis.durationSeconds.toFixed(2)} s` : `${(draft.frames / 48000).toFixed(2)} s planned`)),
                            h("div", { className: "transport" },
                                h("div", { className: "inline" },
                                    h("button", { className: "play-button", disabled: !wav, onClick: () => void play(), "aria-label": playing ? 'Pause candidate' : 'Play candidate' },
                                        h(Icon, { name: playing ? 'pause' : 'play', size: 22 })),
                                    h("button", { className: "icon-button", disabled: !wav, onClick: stop, "aria-label": "Stop playback" },
                                        h(Icon, { name: "stop", size: 17 })),
                                    h("label", { className: "check compact" },
                                        h("input", { type: "checkbox", checked: repeat, onChange: (e) => setRepeat(e.currentTarget.checked) }),
                                        h(Icon, { name: "loop", size: 16 }),
                                        "Loop")),
                                h("div", { className: "ab-buttons" },
                                    h("button", { disabled: !comparison.a, onClick: () => setCandidateId(comparison.a), className: candidateId === comparison.a ? 'selected' : '' }, "A"),
                                    h("button", { disabled: !comparison.b, onClick: () => setCandidateId(comparison.b), className: candidateId === comparison.b ? 'selected' : '' }, "B")),
                                h("label", { className: "volume" },
                                    h(Icon, { name: "volume", size: 16 }),
                                    h("input", { "aria-label": "Audition volume", type: "range", min: "0", max: "1", step: ".01", value: volume, onChange: (e) => setVolume(Number(e.currentTarget.value)) }),
                                    h("span", null,
                                        Math.round(volume * 100),
                                        "%"))),
                            candidate ? h("input", { className: "seek", "aria-label": "Playback position", type: "range", min: "0", max: candidate.analysis.durationSeconds, step: ".01", value: position, onChange: (e) => {
                                    if (audio.current)
                                        audio.current.currentTime = Number(e.currentTarget.value);
                                    setPosition(Number(e.currentTarget.value));
                                } }) : null,
                            h("div", { className: "meters" },
                                h("div", null,
                                    h("span", null, "Sample peak"),
                                    h("strong", null,
                                        candidate ? db(candidate.analysis.peakDbfs) : '—',
                                        h("small", null, " dBFS"))),
                                h("div", null,
                                    h("span", null, "RMS level"),
                                    h("strong", null,
                                        candidate ? db(candidate.analysis.rmsDbfs) : '—',
                                        h("small", null, " dBFS"))),
                                h("div", null,
                                    h("span", null, "Clipped samples"),
                                    h("strong", { className: candidate?.analysis.clippedSamples ? 'danger-text' : '' }, candidate ? candidate.analysis.clippedSamples : '—')),
                                h("div", null,
                                    h("span", null, "Loop boundary step"),
                                    h("strong", null, candidate?.recipe.loop.enabled ? candidate.analysis.loopBoundaryJump.toFixed(5) : '—')))),
                        h("section", { className: "recipe-controls" },
                            h("div", { className: "section-heading" },
                                h("h2", null, "Recipe controls"),
                                h("span", { className: dirty ? 'modified' : 'small muted' }, dirty ? 'Unapplied edits' : 'Saved recipe')),
                            h("fieldset", { disabled: !!busy },
                                h("div", { className: "control-grid" },
                                    h(Field, { label: "Duration \u00B7 seconds" },
                                        h("input", { type: "number", step: ".01", min: ".001", max: draft.loop.enabled ? 60 : 15, value: Number((draft.frames / 48000).toFixed(3)), onChange: (e) => {
                                                const value = Number(e.currentTarget.value);
                                                if (value > 0 && value <= (draft.loop.enabled ? 60 : 15))
                                                    setDraft(resizeRecipe(draft, Math.max(48, Math.round(value * 48000))));
                                            } })),
                                    h(Field, { label: "Seed \u00B7 unsigned 32-bit" },
                                        h("input", { inputMode: "numeric", value: draft.seed, maxLength: 10, onChange: (e) => setDraft({ ...draft, seed: e.currentTarget.value }) })),
                                    h(Field, { label: "Channels" },
                                        h("select", { value: draft.channels, onChange: (e) => setDraft({ ...draft, channels: Number(e.currentTarget.value) }) },
                                            h("option", { value: "1" }, "Mono"),
                                            h("option", { value: "2" }, "Stereo"))),
                                    h(Slider, { label: "Master gain", value: draft.masterGain, min: 0, max: 1.5, onChange: value => setDraft({ ...draft, masterGain: value }), format: v => `${Math.round(v * 100)}%` }),
                                    draft.loop.enabled ? h(Field, { label: "Loop crossfade \u00B7 ms" },
                                        h("input", { type: "number", min: ".1", max: draft.frames / 192, step: "1", value: draft.loop.crossfadeFrames / 48, onChange: (e) => setDraft({ ...draft, loop: { enabled: true, crossfadeFrames: Math.round(Number(e.currentTarget.value) * 48) } }) })) : null)),
                            h("div", { className: "render-actions" },
                                h("div", { className: "inline" },
                                    h("button", { disabled: !!busy || !dirty, onClick: () => void operation('Saving recipe', async () => { await applyDraft(); }) }, "Apply edits"),
                                    h("button", { className: "quiet", disabled: !!busy || !dirty, onClick: () => setDraft(clone(recipe)) }, "Reset edits")),
                                h("div", { className: "inline" },
                                    h("button", { disabled: !!busy, onClick: () => void renderSound(4) },
                                        h(Icon, { name: "shuffle", size: 16 }),
                                        "Four variations"),
                                    h("button", { className: "primary", disabled: !!busy, onClick: () => void renderSound() },
                                        h(Icon, { name: "wave", size: 17 }),
                                        "Render sound"))),
                            busy ? h("div", { className: "job-status" },
                                h("progress", { max: "1", value: progress }),
                                h("span", null,
                                    busy,
                                    " ",
                                    progress ? `${Math.round(progress * 100)}%` : ''),
                                h("button", { onClick: cancel, disabled: !worker.current }, "Cancel")) : null),
                        h(LayerEditor, { recipe: draft, selected: layerId, onSelect: setLayerId, onChange: changeLayer, onAdd: addLayer, onRemove: () => {
                                if (draft.layers.length > 1)
                                    setDraft({ ...draft, layers: draft.layers.filter(l => l.id !== (draft.layers.find(l => l.id === layerId) || draft.layers[0]).id) });
                            }, disabled: !!busy })),
                    h("aside", { className: "review-panel" },
                        h("div", { className: "section-heading" },
                            h("h2", null, "Variations"),
                            h("span", { className: "count" }, candidates.length)),
                        h("p", { className: "small muted" }, "Keep the takes worth hearing again."),
                        h("div", { className: "candidate-list" }, candidates.length === 0 ? h("div", { className: "empty-variations" },
                            h(Icon, { name: "wave", size: 30 }),
                            h("p", null, "No candidates yet."),
                            h("small", null, "Render a sound to begin.")) : candidates.map((c, i) => h("button", { key: c.id, className: `candidate ${candidateId === c.id ? 'selected' : ''}`, onClick: () => setCandidateId(c.id), disabled: !!busy },
                            h("div", { className: "section-heading" },
                                h("strong", null,
                                    "Take ",
                                    String(candidates.length - i).padStart(2, '0')),
                                h("span", { className: `review-state ${c.review.status}` }, c.review.status === 'approved' ? 'Approved' : c.review.status === 'rejected' ? 'Rejected' : 'Unreviewed')),
                            h("small", null,
                                "Seed ",
                                c.recipe.seed,
                                " \u00B7 ",
                                c.analysis.durationSeconds.toFixed(2),
                                " s"),
                            h(Waveform, { bytes: fromBase64(workspace.blobs[c.wavHash]), small: true })))),
                        candidate ? h("div", { className: "candidate-review" },
                            h("div", { className: "section-heading" },
                                h("h3", null, "Review this take"),
                                h("div", { className: "inline" },
                                    h("button", { onClick: () => setComparison({ ...comparison, a: candidateId }) }, "Set A"),
                                    h("button", { onClick: () => setComparison({ ...comparison, b: candidateId }) }, "Set B"))),
                            h("p", { className: "small muted hash" },
                                "SHA-256 ",
                                candidate.wavHash.slice(0, 24),
                                "\u2026"),
                            !current || dirty ? h("p", { className: "warning" }, "Recipe changed or edits are pending. Apply/reset and render before approving or exporting.") : null,
                            h("label", { className: "check review-check" },
                                h("input", { type: "checkbox", checked: listened, disabled: !!busy || !current || dirty, onChange: (e) => setListened(e.currentTarget.checked) }),
                                h("span", null, "I listened to this exact candidate and accept its sound quality.")),
                            h("label", { className: "field" },
                                h("span", null, "Listening notes"),
                                h("textarea", { rows: 3, maxLength: 1000, value: note, disabled: !!busy, placeholder: "Character, context, loop quality\u2026", onChange: (e) => setNote(e.currentTarget.value) })),
                            h("button", { className: "primary full-width", disabled: !!busy || !listened || !current || dirty, onClick: () => void approve() },
                                h(Icon, { name: "check", size: 17 }),
                                "Approve this take"),
                            h("button", { className: "full-width", disabled: !!busy || !current || dirty || candidate.review.status !== 'approved', onClick: () => void exportSound() },
                                h(Icon, { name: "download", size: 17 }),
                                "Export WAV + manifest"),
                            h("div", { className: "inline review-secondary" },
                                h("button", { className: "quiet", disabled: !!busy, onClick: () => void operation('Saving review', async () => { await commit(rejectCandidate(state.current, candidateId, note)); }) }, "Reject take"),
                                h("button", { className: "quiet danger-text", disabled: !!busy || candidate.review.status === 'approved', onClick: () => void operation('Removing candidate', async () => { await commit(removeCandidate(state.current, candidateId)); setCandidateId(''); }) }, "Remove")),
                            h("p", { className: "fine-print" }, "Approval is your listening and rights attestation\u2014not an automated quality score or legal clearance.")) : null,
                        h("button", { className: "import-shortcut", onClick: chooseSource, disabled: !!busy },
                            h(Icon, { name: "plus", size: 15 }),
                            "Add a recorded source"))),
            h("footer", { className: "statusbar" },
                h("span", null,
                    workspace.project.recipes.length,
                    " recipes \u00B7 ",
                    workspace.project.sources.length,
                    " sources \u00B7 ",
                    workspace.project.candidates.length,
                    "/32 candidates"),
                h("span", null,
                    "Engine 0.1.0 \u00B7 Local revision ",
                    workspace.project.revision))),
        h("input", { ref: wavInput, className: "sr-only", type: "file", accept: ".wav,audio/wav", "aria-label": "Import source WAV", onChange: (e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file)
                    void operation('Reading WAV', async () => {
                        if (file.size > LIMITS.sourceBytes)
                            throw new Error('WAV exceeds 32 MiB.');
                        setImportPending({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
                        setRights('unknown');
                        setRightsNote('');
                        setSourceOrigin('recording');
                    });
            } }),
        h("input", { ref: projectInput, className: "sr-only", type: "file", accept: ".json", "aria-label": "Open portable project", onChange: (e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file) {
                    if (file.size > LIMITS.jsonBytes) {
                        setError('Project exceeds 96 MiB.');
                        return;
                    }
                    file.arrayBuffer().then(b => receiveProject(new Uint8Array(b))).catch(e => setError(errorResult(e).message));
                }
            } }),
        importPending ? h("div", { className: "modal-backdrop" },
            h("section", { className: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "import-title" },
                h("h2", { id: "import-title" }, "Import recorded source"),
                h("p", null, importPending.name),
                h("p", { className: "small muted" }, "Your original file stays unchanged. A byte-identical copy is stored inside this local project."),
                h(Field, { label: "Source rights" },
                    h("select", { value: rights, onChange: (e) => setRights(e.currentTarget.value) },
                        h("option", { value: "unknown" }, "Unknown \u2014 not cleared for export"),
                        h("option", { value: "owned" }, "I own this recording"),
                        h("option", { value: "licensed" }, "I have a license for this use"))),
                h(Field, { label: "Source origin" },
                    h("select", { value: sourceOrigin, onChange: (e) => setSourceOrigin(e.currentTarget.value) },
                        h("option", { value: "recording" }, "Original / supplied recording"),
                        h("option", { value: "synthetic-fixture" }, "Generated synthetic fixture"))),
                h(Field, { label: "Recording / license note" },
                    h("input", { value: rightsNote, maxLength: 1000, onChange: (e) => setRightsNote(e.currentTarget.value), placeholder: "Where it came from and permitted use" })),
                h("div", { className: "modal-actions" },
                    h("button", { disabled: !!busy, onClick: () => setImportPending(null) }, "Cancel"),
                    h("button", { className: "primary", disabled: !!busy, onClick: () => void sourceImport() }, "Import source")),
                error ? h("p", { role: "alert", className: "danger-text" }, error) : null)) : null);
}
//# sourceMappingURL=App.js.map