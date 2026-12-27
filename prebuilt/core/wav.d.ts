import { type DecodedWav, type AudioAnalysis } from './types.js';
/** RIFF PCM16 only. Unknown nonessential chunks are bounded and skipped. */
export declare function decodeWav(bytes: Uint8Array): DecodedWav;
/** Quantization is explicit; caller receives clipping measurements before encoding. */
export declare function encodeWav(samples: Float64Array[]): Uint8Array;
export declare function analyze(samples: Float64Array[]): AudioAnalysis;
export declare function waveform(samples: Float64Array[], points?: number): number[];
