import { ENGINE, LIMITS, SAMPLE_RATE, assert, fail, type Recipe, type Layer, type DecodedWav, type RenderOptions, type RenderResult } from './types.js';
import { validateRecipe } from './validation.js';
import { analyze, encodeWav, waveform } from './wav.js';
export { ENGINE };
/** Mulberry32 with FNV-1a stream separation. Not a cryptographic generator. */
export function randomStream(seed: number, key: string): () => number {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) {
        h ^= key.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    let state = (seed ^ h) >>> 0;
    return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const yieldControl = () => new Promise<void>(resolve => setTimeout(resolve, 0));
export async function render(recipeValue: Recipe, sources: Map<string, DecodedWav> = new Map(), options: RenderOptions = {}): Promise<RenderResult> {
    const recipe = validateRecipe(recipeValue), N = recipe.frames, L = recipe.loop.enabled ? recipe.loop.crossfadeFrames : 0, total = N + L;
    const mix = Array.from({ length: recipe.channels }, () => new Float64Array(total));
    let worked = 0;
    const workload = recipe.layers.reduce((sum, l) => sum + l.lengthFrames + (L ? L : 0), 0);
    function cancelled() { if (options.signal?.aborted)
        fail('CANCELLED', 'Render cancelled. Existing files were preserved.'); }
    cancelled();
    options.progress?.(0);
    for (const layer of recipe.layers) {
        const length = layer.lengthFrames + L;
        const sample = layer.source.type === 'sample' ? sources.get(layer.source.hash) : undefined;
        if (layer.source.type === 'sample')
            assert(sample && layer.source.trimStartFrame + length <= sample.frames, 'SOURCE_MISSING', 'Recorded source is missing or too short for this layer and loop crossfade.');
        const random = Array.from({ length: recipe.channels }, (_, ch) => randomStream(Number(recipe.seed), `${layer.id}/${ch}`));
        const low = new Float64Array(recipe.channels), brown = new Float64Array(recipe.channels), pink = Array.from({ length: recipe.channels }, () => new Float64Array(3));
        let phase = 0;
        for (let block = 0; block < length; block += LIMITS.blockFrames) {
            cancelled();
            const end = Math.min(length, block + LIMITS.blockFrames);
            for (let i = block; i < end; i++) {
                const t = i / Math.max(1, layer.lengthFrames - 1);
                let sine = 0;
                if (layer.source.type === 'sine') {
                    const hz = layer.source.frequencyHz + (layer.source.endFrequencyHz - layer.source.frequencyHz) * Math.min(1, t);
                    sine = Math.sin(phase);
                    phase = (phase + 2 * Math.PI * hz / SAMPLE_RATE) % (2 * Math.PI);
                }
                const cut = layer.filter.cutoffHz + (layer.filter.endCutoffHz - layer.filter.cutoffHz) * Math.min(1, t);
                const coefficient = 1 - Math.exp(-2 * Math.PI * cut / SAMPLE_RATE);
                const envelope = recipe.loop.enabled ? 1 : Math.min(layer.attackFrames ? i / layer.attackFrames : 1, layer.releaseFrames ? (layer.lengthFrames - 1 - i) / layer.releaseFrames : 1, 1);
                for (let ch = 0; ch < recipe.channels; ch++) {
                    let x = sine;
                    if (layer.source.type === 'noise') {
                        const white = random[ch]!() * 2 - 1;
                        if (layer.source.color === 'white')
                            x = white;
                        else if (layer.source.color === 'brown') {
                            brown[ch] = (brown[ch]! + .02 * white) / 1.02;
                            x = brown[ch]! * 3.5;
                        }
                        else {
                            const p = pink[ch]!;
                            p[0] = .99765 * p[0]! + .0990460 * white;
                            p[1] = .963 * p[1]! + .2965164 * white;
                            p[2] = .57 * p[2]! + 1.0526913 * white;
                            x = (p[0]! + p[1]! + p[2]! + .1848 * white) * .11;
                        }
                    }
                    else if (layer.source.type === 'sample') {
                        const frame = layer.source.trimStartFrame + (layer.source.reverse ? length - 1 - i : i);
                        if (recipe.channels === 1 && sample!.channels === 2)
                            x = (sample!.samples[0]![frame]! + sample!.samples[1]![frame]!) / 2;
                        else
                            x = sample!.samples[Math.min(ch, sample!.channels - 1)]![frame]!;
                    }
                    if (layer.filter.type !== 'none') {
                        low[ch] = low[ch]! + coefficient * (x - low[ch]!);
                        x = layer.filter.type === 'lowpass' ? low[ch]! : x - low[ch]!;
                    }
                    let pan = 1;
                    if (recipe.channels === 2)
                        pan = ch === 0 ? Math.cos((layer.pan + 1) * Math.PI / 4) : Math.sin((layer.pan + 1) * Math.PI / 4);
                    mix[ch]![layer.offsetFrames + i]! += x * Math.max(0, envelope) * layer.gain * pan;
                }
            }
            worked += end - block;
            options.progress?.(Math.min(.98, worked / workload));
            await yieldControl();
        }
    }
    cancelled();
    const output = mix.map(channel => {
        const result = new Float64Array(N);
        for (let i = 0; i < N; i++) {
            let x = channel[i]!;
            if (L && i < L) {
                const weight = .5 - .5 * Math.cos(Math.PI * i / (L - 1));
                x = channel[N + i]! * (1 - weight) + x * weight;
            }
            result[i] = x * recipe.masterGain;
        }
        return result;
    });
    const analysis = analyze(output), wav = encodeWav(output);
    options.progress?.(1);
    return { wav, analysis, peaks: waveform(output) };
}
