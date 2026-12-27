import { SAMPLE_RATE, type Family, type Layer, type LayerSource, type Recipe } from './types.js';

/**
 * Versioned, OPT-IN listening experiments. Never installed by newWorkspace()
 * or substituted for the four original Sound Design presets.
 *
 * These are synthetic designs, not genuine recorded Foley, not artist approved.
 */
export const CREATIVE_STUDY_ID = 'nw.sound-design.material-contrast/2026-10-29';

export interface CreativeStudyOption {
    concept: string;
    hypothesis: string;
    recipe: Recipe;
}

function layer(
    id: string,
    name: string,
    source: LayerSource,
    offsetFrames: number,
    lengthFrames: number,
    gain: number,
    attackFrames: number,
    releaseFrames: number,
    filterType: Layer['filter']['type'] = 'none',
    cutoffHz = 8000
): Layer {
    return {
        id, name, source, offsetFrames, lengthFrames, gain, pan: 0,
        attackFrames, releaseFrames,
        filter: { type: filterType, cutoffHz, endCutoffHz: cutoffHz }
    };
}

function recipe(id: string, name: string, family: Family, frames: number, layers: Layer[]): Recipe {
    return {
        schema: 'nw.sound-recipe/v1', id, name, family, seed: '42',
        sampleRateHz: SAMPLE_RATE, channels: 1, frames, masterGain: 0.78,
        loop: { enabled: false, crossfadeFrames: 0 }, layers
    };
}

/**
 * Two materially different structures per rejected/conditional family:
 *  - glass: physical-bead tap vs spaced double-glass notification
 *  - metal: multi-mode anvil ring vs dry two-hit latch/clack
 * The existing 48 kHz PCM16 renderer is used without any DSP changes.
 */
export function creativeStudyRecipes(): CreativeStudyOption[] {
    return [
        {
            concept: 'Single glass bead tap',
            hypothesis: 'A brief contact tick with inharmonic decays may read as glass instead of a rising electronic chirp.',
            recipe: recipe('glass-bead-tap-study3', 'Glass bead tap (unreviewed)', 'ui', 10080, [
                layer('contact', 'Brief glass contact', { type: 'noise', color: 'white' }, 0, 960, 0.17, 20, 880, 'highpass', 3600),
                layer('mode-low', 'Glass partial 1', { type: 'sine', frequencyHz: 1553, endFrequencyHz: 1553 }, 0, 9000, 0.18, 18, 8700),
                layer('mode-mid', 'Glass partial 2', { type: 'sine', frequencyHz: 2491, endFrequencyHz: 2491 }, 0, 6400, 0.09, 18, 6200),
                layer('mode-high', 'Glass partial 3', { type: 'sine', frequencyHz: 3737, endFrequencyHz: 3737 }, 0, 4300, 0.045, 18, 4130)
            ])
        },
        {
            concept: 'Two-tap glass confirmation',
            hypothesis: 'Two separated percussive events may communicate confirmation more clearly than one continuous tonal sweep.',
            recipe: recipe('glass-double-tick-study3', 'Glass double tick (unreviewed)', 'ui', 14400, [
                layer('first-tick', 'First contact', { type: 'noise', color: 'white' }, 0, 650, 0.18, 20, 600, 'highpass', 3000),
                layer('first-ring', 'First short ring', { type: 'sine', frequencyHz: 1217, endFrequencyHz: 1217 }, 0, 6250, 0.15, 18, 6100),
                layer('second-tick', 'Second contact', { type: 'noise', color: 'white' }, 5000, 650, 0.16, 20, 600, 'highpass', 3100),
                layer('second-ring', 'Second bright ring', { type: 'sine', frequencyHz: 1777, endFrequencyHz: 1777 }, 5000, 7900, 0.19, 18, 7600),
                layer('second-overtone', 'Second glass overtone', { type: 'sine', frequencyHz: 2917, endFrequencyHz: 2917 }, 5000, 4900, 0.045, 18, 4700)
            ])
        },
        {
            concept: 'Forged anvil clang',
            hypothesis: 'A narrow striking impulse followed by several inharmonic resonances may feel like struck metal without the old full-length noisy crash.',
            recipe: recipe('metal-anvil-ring-study3', 'Anvil ring (unreviewed)', 'impact', 23040, [
                layer('strike', 'Hard metal contact', { type: 'noise', color: 'white' }, 0, 950, 0.23, 20, 890, 'highpass', 1300),
                layer('body-340', 'Low plate mode', { type: 'sine', frequencyHz: 340, endFrequencyHz: 340 }, 0, 19500, 0.30, 28, 18900),
                layer('body-761', 'Mid plate mode', { type: 'sine', frequencyHz: 761, endFrequencyHz: 761 }, 0, 15600, 0.17, 28, 15100),
                layer('body-1381', 'High plate mode', { type: 'sine', frequencyHz: 1381, endFrequencyHz: 1381 }, 0, 9300, 0.085, 28, 9000),
                layer('body-2223', 'Shortest metallic overtone', { type: 'sine', frequencyHz: 2223, endFrequencyHz: 2223 }, 0, 4900, 0.04, 24, 4700)
            ])
        },
        {
            concept: 'Two-hit steel latch',
            hypothesis: 'A clipped mechanical double-clack may convey an impact without a sustained low sweep or noisy release.',
            recipe: recipe('metal-latch-clack-study3', 'Latch clack (unreviewed)', 'impact', 12480, [
                layer('contact-first', 'Initial dry impact', { type: 'noise', color: 'pink' }, 0, 1150, 0.22, 20, 1080, 'highpass', 1700),
                layer('body-first', 'Brief steel body', { type: 'sine', frequencyHz: 483, endFrequencyHz: 483 }, 0, 7100, 0.15, 20, 6900),
                layer('contact-second', 'Closing catch', { type: 'noise', color: 'white' }, 4000, 820, 0.15, 20, 760, 'highpass', 3400),
                layer('body-second', 'Catch ring', { type: 'sine', frequencyHz: 1097, endFrequencyHz: 1097 }, 4000, 6400, 0.13, 20, 6180),
                layer('body-over', 'Damped steel partial', { type: 'sine', frequencyHz: 1769, endFrequencyHz: 1769 }, 4000, 3400, 0.055, 20, 3250)
            ])
        }
    ];
}
