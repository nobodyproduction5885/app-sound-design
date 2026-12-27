import { h, Fragment } from './react.js';
import { Field, Slider } from './controls.js';
import { Icon } from './icons.js';
export function LayerEditor({ recipe, selected, onSelect, onChange, onAdd, onRemove, disabled }) {
    const l = recipe.layers.find(l => l.id === selected) || recipe.layers[0];
    const set = (patch) => onChange({ ...l, ...patch });
    return h("section", { className: "layer-section" },
        h("div", { className: "section-heading" },
            h("h2", null,
                "Sound layers ",
                h("span", { className: "count" },
                    recipe.layers.length,
                    "/8")),
            h("div", { className: "inline" },
                h("button", { disabled: disabled || recipe.layers.length >= 8, onClick: () => onAdd('sine') },
                    h(Icon, { name: "plus", size: 14 }),
                    "Tone"),
                h("button", { disabled: disabled || recipe.layers.length >= 8, onClick: () => onAdd('noise') },
                    h(Icon, { name: "plus", size: 14 }),
                    "Noise"))),
        h("div", { className: "layers-layout" },
            h("div", { className: "layer-list", role: "tablist", "aria-label": "Sound layers" }, recipe.layers.map((layer, i) => h("button", { key: layer.id, role: "tab", "aria-selected": l.id === layer.id, className: l.id === layer.id ? 'selected' : '', onClick: () => onSelect(layer.id) },
                h("span", { className: "layer-index" }, String(i + 1).padStart(2, '0')),
                h("span", null,
                    layer.name,
                    h("small", null, layer.source.type === 'sample' ? 'Recorded WAV' : layer.source.type === 'sine' ? 'Sine oscillator' : `${layer.source.color} noise`)),
                h(Icon, { name: "chevron", size: 13 })))),
            h("fieldset", { disabled: disabled, className: "layer-inspector" },
                h("legend", { className: "sr-only" }, l.name),
                h("div", { className: "section-heading" },
                    h("input", { className: "layer-name", "aria-label": "Layer name", value: l.name, maxLength: 160, onChange: (e) => set({ name: e.currentTarget.value }) }),
                    h("button", { className: "icon-button", disabled: disabled || recipe.layers.length === 1, "aria-label": "Remove layer", onClick: onRemove },
                        h(Icon, { name: "trash", size: 15 }))),
                h("div", { className: "control-grid" },
                    h(Slider, { label: "Layer gain", value: l.gain, min: 0, max: 1.5, onChange: value => set({ gain: value }), format: v => `${Math.round(v * 100)}%` }),
                    h(Slider, { label: "Pan", value: l.pan, min: -1, max: 1, onChange: value => set({ pan: value }), format: v => v === 0 ? 'Center' : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? 'L' : 'R'}` }),
                    l.source.type === 'sine' ? h(Fragment, null,
                        h(Field, { label: "Start frequency \u00B7 Hz" },
                            h("input", { type: "number", min: "20", max: "18000", value: l.source.frequencyHz, onChange: (e) => {
                                    if (l.source.type === 'sine')
                                        set({ source: { ...l.source, frequencyHz: Number(e.currentTarget.value) } });
                                } })),
                        h(Field, { label: "End frequency \u00B7 Hz" },
                            h("input", { type: "number", min: "20", max: "18000", value: l.source.endFrequencyHz, onChange: (e) => {
                                    if (l.source.type === 'sine')
                                        set({ source: { ...l.source, endFrequencyHz: Number(e.currentTarget.value) } });
                                } }))) : l.source.type === 'noise' ? h(Field, { label: "Noise texture" },
                        h("select", { value: l.source.color, onChange: (e) => set({ source: { type: 'noise', color: e.currentTarget.value } }) },
                            h("option", { value: "white" }, "White \u00B7 bright"),
                            h("option", { value: "pink" }, "Pink \u00B7 balanced"),
                            h("option", { value: "brown" }, "Brown \u00B7 low"))) : h(Fragment, null,
                        h(Field, { label: "Trim start \u00B7 frames" },
                            h("input", { type: "number", min: "0", value: l.source.trimStartFrame, onChange: (e) => {
                                    if (l.source.type === 'sample')
                                        set({ source: { ...l.source, trimStartFrame: Number(e.currentTarget.value) } });
                                } })),
                        h("label", { className: "check" },
                            h("input", { type: "checkbox", checked: l.source.reverse, onChange: (e) => {
                                    if (l.source.type === 'sample')
                                        set({ source: { ...l.source, reverse: e.currentTarget.checked } });
                                } }),
                            "Reverse sample")),
                    h(Field, { label: "Filter" },
                        h("select", { value: l.filter.type, onChange: (e) => set({ filter: { ...l.filter, type: e.currentTarget.value } }) },
                            h("option", { value: "none" }, "Bypass"),
                            h("option", { value: "lowpass" }, "Low-pass"),
                            h("option", { value: "highpass" }, "High-pass"))),
                    l.filter.type !== 'none' ? h(Fragment, null,
                        h(Field, { label: "Cutoff start \u00B7 Hz" },
                            h("input", { type: "number", min: "20", max: "20000", value: l.filter.cutoffHz, onChange: (e) => set({ filter: { ...l.filter, cutoffHz: Number(e.currentTarget.value) } }) })),
                        h(Field, { label: "Cutoff end \u00B7 Hz" },
                            h("input", { type: "number", min: "20", max: "20000", value: l.filter.endCutoffHz, onChange: (e) => set({ filter: { ...l.filter, endCutoffHz: Number(e.currentTarget.value) } }) }))) : null,
                    !recipe.loop.enabled ? h(Fragment, null,
                        h(Field, { label: "Start \u00B7 ms" },
                            h("input", { type: "number", min: "0", max: recipe.frames / 48, step: "1", value: l.offsetFrames / 48, onChange: (e) => set({ offsetFrames: Math.round(Number(e.currentTarget.value) * 48) }) })),
                        h(Field, { label: "Length \u00B7 ms" },
                            h("input", { type: "number", min: "1", max: recipe.frames / 48, step: "1", value: l.lengthFrames / 48, onChange: (e) => set({ lengthFrames: Math.round(Number(e.currentTarget.value) * 48) }) })),
                        h(Field, { label: "Attack \u00B7 ms" },
                            h("input", { type: "number", min: "0", step: ".1", value: l.attackFrames / 48, onChange: (e) => set({ attackFrames: Math.round(Number(e.currentTarget.value) * 48) }) })),
                        h(Field, { label: "Release \u00B7 ms" },
                            h("input", { type: "number", min: "0", step: ".1", value: l.releaseFrames / 48, onChange: (e) => set({ releaseFrames: Math.round(Number(e.currentTarget.value) * 48) }) }))) : h("p", { className: "muted small full-width" }, "Loop layers span the full sound. The overlap crossfade is rendered into the actual WAV.")))));
}
//# sourceMappingURL=LayerEditor.js.map