import { type SourceRecord } from '../core/index.js';
export declare function SourceRow({ source, onAttach, onRights, disabled }: {
    source: SourceRecord;
    onAttach: () => void;
    onRights: (rights: SourceRecord['rights']) => void;
    disabled: boolean;
}): JSX.Element;
