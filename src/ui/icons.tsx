import { h } from './react.js';
export function Icon({ name, size = 18 }: {
    name: string;
    size?: number;
}): JSX.Element {
    const paths: Record<string, string> = { copy: 'M9 9h11v11H9ZM4 15V4h11', pause: 'M8 5v14M16 5v14', help: 'M9.5 8a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4m0 4v.2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', play: 'm8 5 11 7-11 7Z', stop: 'M6 6h12v12H6Z', plus: 'M12 5v14M5 12h14', download: 'M12 3v12m-5-5 5 5 5-5M5 15v5h14v-5', folder: 'M3 7V5h6l2 2h10v13H3Z', check: 'm5 12 4 4L19 6', close: 'm6 6 12 12M6 18 18 6', wave: 'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4', settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M10 15v6', loop: 'M5 7h12l-3-3m3 3-3 3M19 17H7l3 3m-3-3 3-3', shuffle: 'M4 5h3l10 14h3m-4-3 4 3-4 2M4 19h3L17 5h3m-4-2 4 2-4 3', file: 'M6 3h8l4 4v14H6Zm8 0v5h4M9 12h6m-6 4h6', volume: 'M4 10h4l5-5v14l-5-5H4Zm13-3a6 6 0 0 1 0 10', undo: 'M4 9h10a6 6 0 0 1 0 12M4 9l5-5M4 9l5 5', trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7', spark: 'm12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z', source: 'M4 4h16v16H4Zm4 6v4m4-7v10m4-6v2', save: 'M5 3h12l3 3v15H4V3Zm3 0v6h8V3M8 21v-7h8v7', chevron: 'm9 5 7 7-7 7', moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11' };
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.wave}/></svg>;
}
