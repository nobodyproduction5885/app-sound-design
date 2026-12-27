import { LIMITS, SAMPLE_RATE, assert, type DecodedWav, type AudioAnalysis } from './types.js';
const tag = (view: DataView, start: number): string => String.fromCharCode(...[0, 1, 2, 3].map(i => view.getUint8(start + i)));
/** RIFF PCM16 only. Unknown nonessential chunks are bounded and skipped. */
export function decodeWav(bytes: Uint8Array): DecodedWav {
    assert(bytes.byteLength >= 44 && bytes.byteLength <= LIMITS.sourceBytes, 'WAV_SIZE', 'WAV must be 44 bytes to 32 MiB.');
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assert(tag(v, 0) === 'RIFF' && tag(v, 8) === 'WAVE' && v.getUint32(4, true) === bytes.length - 8, 'WAV_HEADER', 'Not an exact RIFF/WAVE file.');
    let format: {
        channels: 1 | 2;
        rate: number;
        align: number;
    } | undefined;
    let data: {
        offset: number;
        size: number;
    } | undefined;
    let at = 12;
    while (at < bytes.length) {
        assert(at + 8 <= bytes.length, 'WAV_CHUNK', 'Truncated WAV chunk header.');
        const kind = tag(v, at), size = v.getUint32(at + 4, true);
        at += 8;
        assert(size <= bytes.length - at && at + size + (size & 1) <= bytes.length, 'WAV_CHUNK', 'WAV chunk extends beyond file.');
        if (kind === 'fmt ') {
            assert(!format && (size === 16 || (size === 18 && v.getUint16(at + 16, true) === 0)), 'WAV_FORMAT', 'Duplicate or unsupported format chunk.');
            const codec = v.getUint16(at, true), channels = v.getUint16(at + 2, true), rate = v.getUint32(at + 4, true);
            const byteRate = v.getUint32(at + 8, true), align = v.getUint16(at + 12, true), bits = v.getUint16(at + 14, true);
            assert(codec === 1 && bits === 16 && (channels === 1 || channels === 2) && rate === SAMPLE_RATE, 'WAV_FORMAT', 'Import requires 48 kHz, mono/stereo, signed PCM16 WAV. Convert other formats explicitly outside this app.');
            assert(align === channels * 2 && byteRate === rate * align, 'WAV_FORMAT', 'Inconsistent PCM format.');
            format = { channels: channels as 1 | 2, rate, align };
        }
        if (kind === 'data') {
            assert(!data, 'WAV_CHUNK', 'Duplicate data chunk.');
            data = { offset: at, size };
        }
        at += size + (size & 1);
    }
    assert(format && data && data.size > 0 && data.size % format.align === 0, 'WAV_DATA', 'Missing, empty or misaligned PCM data.');
    const frames = data.size / format.align;
    assert(frames <= LIMITS.loopFrames + SAMPLE_RATE * 15, 'LIMIT', 'Source duration exceeds 75 seconds.');
    const samples = Array.from({ length: format.channels }, () => new Float64Array(frames));
    for (let i = 0; i < frames; i++)
        for (let ch = 0; ch < format.channels; ch++)
            samples[ch]![i] = v.getInt16(data.offset + (i * format.channels + ch) * 2, true) / 32768;
    return { sampleRateHz: SAMPLE_RATE, channels: format.channels, frames, samples };
}
/** Quantization is explicit; caller receives clipping measurements before encoding. */
export function encodeWav(samples: Float64Array[]): Uint8Array {
    assert(samples.length === 1 || samples.length === 2, 'WAV_FORMAT', 'One or two channels required.');
    const frames = samples[0]!.length, channels = samples.length;
    assert(frames > 0 && frames <= LIMITS.loopFrames + SAMPLE_RATE * 15 && samples.every(s => s.length === frames), 'WAV_SIZE', 'Invalid PCM channel lengths.');
    const bytes = new Uint8Array(44 + frames * channels * 2);
    const v = new DataView(bytes.buffer);
    function put(at: number, text: string) { for (let i = 0; i < text.length; i++)
        v.setUint8(at + i, text.charCodeAt(i)); }
    put(0, 'RIFF');
    v.setUint32(4, bytes.length - 8, true);
    put(8, 'WAVE');
    put(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, channels, true);
    v.setUint32(24, SAMPLE_RATE, true);
    v.setUint32(28, SAMPLE_RATE * channels * 2, true);
    v.setUint16(32, channels * 2, true);
    v.setUint16(34, 16, true);
    put(36, 'data');
    v.setUint32(40, frames * channels * 2, true);
    for (let i = 0; i < frames; i++)
        for (let ch = 0; ch < channels; ch++) {
            const x = samples[ch]![i]!;
            assert(Number.isFinite(x), 'DSP', 'Non-finite rendered sample.');
            v.setInt16(44 + (i * channels + ch) * 2, Math.max(-32768, Math.min(32767, Math.round(x * 32768))), true);
        }
    return bytes;
}
export function analyze(samples: Float64Array[]): AudioAnalysis {
    const frames = samples[0]!.length;
    let peak = 0, sum = 0, power = 0, clipped = 0, jump = 0, near = 0;
    for (const channel of samples) {
        jump = Math.max(jump, Math.abs(channel[frames - 1]! - channel[0]!));
        for (let i = 0; i < frames; i++) {
            const s = channel[i]!;
            assert(Number.isFinite(s), 'DSP', 'Non-finite rendered sample.');
            peak = Math.max(peak, Math.abs(s));
            sum += s;
            power += s * s;
            if (s < -1 || s > 32767 / 32768)
                clipped++;
            if (i > 0 && (i < 2048 || i > frames - 2048))
                near = Math.max(near, Math.abs(s - channel[i - 1]!));
        }
    }
    const count = frames * samples.length, rms = Math.sqrt(power / count);
    return { frames, sampleRateHz: SAMPLE_RATE, channels: samples.length as 1 | 2, durationSeconds: frames / SAMPLE_RATE,
        peak, rms, dcOffset: sum / count, clippedSamples: clipped, peakDbfs: peak > 0 ? 20 * Math.log10(peak) : null,
        rmsDbfs: rms > 0 ? 20 * Math.log10(rms) : null, silent: rms < 1e-5, loopBoundaryJump: jump, nearbyMaxStep: near };
}
export function waveform(samples: Float64Array[], points = 640): number[] {
    const n = samples[0]!.length, bucket = Math.max(1, Math.ceil(n / points)), out: number[] = [];
    for (let i = 0; i < n; i += bucket) {
        let peak = 0;
        for (let j = i; j < Math.min(n, i + bucket); j++)
            for (const ch of samples)
                peak = Math.max(peak, Math.abs(ch[j]!));
        out.push(peak);
    }
    return out;
}
