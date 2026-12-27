import { h, useEffect, useRef, useMemo } from './react.js';
import { decodeWav, waveform, fromBase64 } from '../core/index.js';
export function Waveform({ bytes = null, encoded, progress = 0, small = false }: {
    bytes?: Uint8Array | null;
    encoded?: string;
    progress?: number;
    small?: boolean;
}): JSX.Element {
    // Decode only when audio changes, never on every playhead tick or resize.
    // Thumbnails receive a stable base64 string instead of a fresh byte array per render.
    const points = useMemo(() => {
        const audio = bytes ?? (encoded ? fromBase64(encoded) : null);
        return audio ? waveform(decodeWav(audio).samples, 640) : null;
    }, [bytes, encoded]);
    const ref = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas)
            return;
        const draw = () => {
            const rect = canvas.getBoundingClientRect(), ratio = devicePixelRatio || 1;
            if (rect.width <= 0 || rect.height <= 0) return;
            canvas.width = Math.max(1, rect.width * ratio);
            canvas.height = Math.max(1, rect.height * ratio);
            const ctx = canvas.getContext('2d');
            if (!ctx)
                return;
            ctx.scale(ratio, ratio);
            const w = rect.width, ht = rect.height;
            ctx.clearRect(0, 0, w, ht);
            if (!small) {
                ctx.strokeStyle = '#27303a';
                ctx.lineWidth = 1;
                for (let x = 0; x <= w; x += w / 8) {
                    ctx.beginPath();
                    ctx.moveTo(x, 0);
                    ctx.lineTo(x, ht);
                    ctx.stroke();
                }
                for (let y = 0; y <= ht; y += ht / 4) {
                    ctx.beginPath();
                    ctx.moveTo(0, y);
                    ctx.lineTo(w, y);
                    ctx.stroke();
                }
            }
            if (!points) {
                ctx.strokeStyle = '#4c5865';
                ctx.beginPath();
                ctx.moveTo(0, ht / 2);
                ctx.lineTo(w, ht / 2);
                ctx.stroke();
                return;
            }
            const peak = Math.max(...points, .03);
            ctx.fillStyle = small ? '#65ae9c' : '#90d8c0';
            const step = w / points.length;
            points.forEach((p, i) => { const amplitude = Math.max(1, p / peak * ht * .41); ctx.fillRect(i * step, ht / 2 - amplitude, Math.max(1, step * .62), amplitude * 2); });
            if (!small) {
                const x = Math.min(1, Math.max(0, progress)) * w;
                ctx.fillStyle = '#e7bd7a';
                ctx.fillRect(x, 0, 1.5, ht);
            }
        };
        draw();
        const observer = new ResizeObserver(draw);
        observer.observe(canvas);
        return () => observer.disconnect();
    }, [points, progress, small]);
    return <canvas ref={ref} className={small ? 'wave-small' : 'wave-main'} aria-label={points ? 'Waveform of the actual candidate WAV' : 'No rendered audio yet'} role="img"/>;
}
