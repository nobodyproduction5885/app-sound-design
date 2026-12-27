import { SAMPLE_RATE, type Recipe, type Layer, type Family } from './types.js';
export const FAMILY_LABELS: Record<Family, string> = { ui: 'UI feedback', impact: 'Impacts & tools', whoosh: 'Motion & mechanics', ambience: 'Environmental' };
export const FAMILY_NOTES: Record<Family, string> = { ui: 'Clean, short signals with a clear purpose.', impact: 'Weight, attack and a little material character.', whoosh: 'Air, movement and mechanical transitions.', ambience: 'Continuous textures with an intentional loop.' };
function layer(id: string, name: string, frames: number, source: Layer['source'], gain: number, filter: Layer['filter']['type'] = 'none', cutoff = 8000): Layer {
    return { id, name, source, offsetFrames: 0, lengthFrames: frames, gain, pan: 0, attackFrames: 96, releaseFrames: Math.min(frames - 96, Math.floor(frames * .7)), filter: { type: filter, cutoffHz: cutoff, endCutoffHz: cutoff } };
}
export function presets(): Recipe[] {
    const uiFrames = 9600, hitFrames = 28800, airFrames = 67200, windFrames = 384000;
    const tone = layer('tone', 'Glass tone', uiFrames, { type: 'sine', frequencyHz: 880, endFrequencyHz: 1320 }, .22);
    const harmonic = layer('harmonic', 'Upper partial', uiFrames, { type: 'sine', frequencyHz: 1760, endFrequencyHz: 1980 }, .07);
    const body = layer('body', 'Low body', hitFrames, { type: 'sine', frequencyHz: 190, endFrequencyHz: 48 }, .43);
    body.attackFrames = 24;
    body.releaseFrames = hitFrames - 24;
    const grit = layer('texture', 'Material transient', hitFrames, { type: 'noise', color: 'pink' }, .27, 'highpass', 1100);
    grit.releaseFrames = hitFrames - 48;
    grit.attackFrames = 48;
    const resonance = layer('resonance', 'Metal resonance', hitFrames, { type: 'sine', frequencyHz: 2143, endFrequencyHz: 2080 }, .06);
    resonance.releaseFrames = hitFrames - 96;
    const air = layer('air', 'Filtered air', airFrames, { type: 'noise', color: 'white' }, .45, 'lowpass', 180);
    air.filter.endCutoffHz = 9000;
    air.attackFrames = 24000;
    air.releaseFrames = 32000;
    const wind = layer('wind', 'Wind bed', windFrames, { type: 'noise', color: 'pink' }, .28, 'lowpass', 700);
    wind.attackFrames = 0;
    wind.releaseFrames = 0;
    const breath = layer('breath', 'Low movement', windFrames, { type: 'noise', color: 'brown' }, .12, 'lowpass', 170);
    breath.attackFrames = 0;
    breath.releaseFrames = 0;
    const make = (id: string, name: string, family: Family, frames: number, layers: Layer[], loop = false, channels: 1 | 2 = 1): Recipe => ({ schema: 'nw.sound-recipe/v1', id, name, family, seed: '42', sampleRateHz: SAMPLE_RATE, channels, frames, masterGain: .85, loop: { enabled: loop, crossfadeFrames: loop ? 12000 : 0 }, layers });
    return [make('glass-confirm', 'Glass confirmation', 'ui', uiFrames, [tone, harmonic]), make('metal-strike', 'Metal strike', 'impact', hitFrames, [body, grit, resonance]), make('air-shift', 'Air shift', 'whoosh', airFrames, [air]), make('evening-wind', 'Evening wind', 'ambience', windFrames, [wind, breath], true, 2)];
}
export function resizeRecipe(recipe: Recipe, frames: number): Recipe {
    const ratio = frames / recipe.frames;
    const layers = recipe.layers.map(l => {
        const offset = Math.min(frames - 1, Math.round(l.offsetFrames * ratio));
        const length = Math.min(frames - offset, Math.max(1, Math.round(l.lengthFrames * ratio)));
        let attack = Math.min(length, Math.round(l.attackFrames * ratio));
        let release = Math.min(length - attack, Math.round(l.releaseFrames * ratio));
        if (recipe.loop.enabled) {
            attack = 0;
            release = 0;
        }
        return { ...l, offsetFrames: offset, lengthFrames: length, attackFrames: attack, releaseFrames: release };
    });
    return { ...recipe, frames, layers, loop: { ...recipe.loop, crossfadeFrames: recipe.loop.enabled ? Math.max(2, Math.min(Math.floor(frames / 4), Math.round(recipe.loop.crossfadeFrames * ratio))) : 0 } };
}
