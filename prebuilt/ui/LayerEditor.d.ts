import { type Layer, type Recipe } from '../core/index.js';
export declare function LayerEditor({ recipe, selected, onSelect, onChange, onAdd, onRemove, disabled }: {
    recipe: Recipe;
    selected: string;
    onSelect: (id: string) => void;
    onChange: (layer: Layer) => void;
    onAdd: (kind: 'sine' | 'noise') => void;
    onRemove: () => void;
    disabled: boolean;
}): JSX.Element;
