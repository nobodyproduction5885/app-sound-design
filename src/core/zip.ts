import { assert } from './types.js';
/** Minimal ZIP STORE writer for safe, portable final asset delivery; no archive import. */
export function zipFiles(files: {
    name: string;
    bytes: Uint8Array;
}[]): Uint8Array {
    const encoder = new TextEncoder(), parts: Uint8Array[] = [], entries: {
        name: Uint8Array;
        size: number;
        crc: number;
        offset: number;
    }[] = [];
    let offset = 0;
    const names = new Set<string>();
    const crc32 = (bytes: Uint8Array) => { let crc = 0xffffffff; for (const b of bytes) {
        crc ^= b;
        for (let j = 0; j < 8; j++)
            crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    } return (crc ^ 0xffffffff) >>> 0; };
    for (const f of files) {
        assert(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,150}$/.test(f.name) && !names.has(f.name), 'PATH', 'Invalid or duplicate ZIP filename.');
        names.add(f.name);
        const name = encoder.encode(f.name), crc = crc32(f.bytes);
        const h = new Uint8Array(30 + name.length), v = new DataView(h.buffer);
        v.setUint32(0, 0x04034b50, true);
        v.setUint16(4, 20, true);
        v.setUint16(6, 0x800, true);
        v.setUint16(12, 0x21, true);
        v.setUint32(14, crc, true);
        v.setUint32(18, f.bytes.length, true);
        v.setUint32(22, f.bytes.length, true);
        v.setUint16(26, name.length, true);
        h.set(name, 30);
        entries.push({ name, size: f.bytes.length, crc, offset });
        parts.push(h, f.bytes);
        offset += h.length + f.bytes.length;
    }
    const start = offset;
    for (const e of entries) {
        const h = new Uint8Array(46 + e.name.length), v = new DataView(h.buffer);
        v.setUint32(0, 0x02014b50, true);
        v.setUint16(4, 20, true);
        v.setUint16(6, 20, true);
        v.setUint16(8, 0x800, true);
        v.setUint16(14, 0x21, true);
        v.setUint32(16, e.crc, true);
        v.setUint32(20, e.size, true);
        v.setUint32(24, e.size, true);
        v.setUint16(28, e.name.length, true);
        v.setUint32(42, e.offset, true);
        h.set(e.name, 46);
        parts.push(h);
        offset += h.length;
    }
    const end = new Uint8Array(22), v = new DataView(end.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, entries.length, true);
    v.setUint16(10, entries.length, true);
    v.setUint32(12, offset - start, true);
    v.setUint32(16, start, true);
    parts.push(end);
    const out = new Uint8Array(offset + 22);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}
