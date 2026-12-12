import { useEffect, useRef, useState } from 'react';
import type { AdminClip } from '../../lib/clips/admin';

type Candidate = { image: Blob; time: number };

function frameAt(video: HTMLVideoElement) {
    return Math.max(0, Math.min(349, Math.floor(video.currentTime * 50 + 0.00001)));
}

export default function PosterEditor({ clip, path, busy, dirty, save }: {
    clip: AdminClip; path: string; busy: boolean; dirty: boolean;
    save: (image: Blob, time: number) => void;
}) {
    const video = useRef<HTMLVideoElement>(null);
    const [candidate, setCandidate] = useState<Candidate>();
    const [preview, setPreview] = useState('');
    const [error, setError] = useState('');
    const [frame, setFrame] = useState(0);
    const [ready, setReady] = useState(false);
    const [capturing, setCapturing] = useState(false);

    useEffect(() => {
        if (!candidate) { setPreview(''); return; }
        const url = URL.createObjectURL(candidate.image);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [candidate]);

    function step(delta: number) {
        const player = video.current!;
        player.pause();
        const next = Math.min(349, Math.max(0, frameAt(player) + delta));
        setReady(false);
        player.currentTime = (next + 0.5) / 50;
    }

    async function capture() {
        const player = video.current!;
        player.pause();
        setCapturing(true);
        setError('');
        try {
            const selected = frameAt(player);
            // Seek to the center of the displayed frame, then wait for decodable pixels.
            await new Promise<void>((resolve, reject) => {
                const timer = window.setTimeout(() => finish(false), 6000);
                function check() {
                    if (!player.seeking && player.readyState >= 2) finish(frameAt(player) === selected);
                }
                function finish(ok: boolean) {
                    clearTimeout(timer);
                    player.removeEventListener('seeked', check);
                    player.removeEventListener('loadeddata', check);
                    if (ok) resolve();
                    else reject(new Error('Could not decode this frame. Pause and try again.'));
                }
                player.addEventListener('seeked', check);
                player.addEventListener('loadeddata', check);
                player.currentTime = (selected + 0.5) / 50;
                check();
            });
            if (player.videoWidth * 9 !== player.videoHeight * 16) throw new Error('Expected a 16:9 full clip.');
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = 360;
            const context = canvas.getContext('2d', { alpha: false });
            if (!context) throw new Error('Canvas is unavailable in this browser.');
            context.drawImage(player, 0, 0, 640, 360);
            const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
            if (!image || image.type !== 'image/webp') throw new Error('This browser cannot encode WebP. Try Chrome.');
            setCandidate({ image, time: selected * 20 });
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Frame capture failed.');
        } finally {
            setCapturing(false);
        }
    }

    return <div className="clip-player">
        <video ref={video} controls playsInline preload="metadata" aria-label="Full clip"
            poster={path + '/preview?variant=poster'} src={path + '/preview?variant=full'}
            onLoadedMetadata={() => setReady(true)}
            onSeeking={() => setReady(false)}
            onSeeked={event => { setReady(true); setFrame(frameAt(event.currentTarget)); }}
            onTimeUpdate={event => setFrame(frameAt(event.currentTarget))}
            onError={() => setError('Full clip unavailable. Refresh and check your admin session.')} />
        <div className="poster-tools">
            <div className="actions">
                <button disabled={busy || !ready || capturing || !frame} onClick={() => step(-1)} aria-label="Previous frame">−1</button>
                <output>{(frame / 50).toFixed(2)} s</output>
                <button disabled={busy || !ready || capturing || frame >= 349} onClick={() => step(1)} aria-label="Next frame">+1</button>
                <button disabled={busy || capturing || !ready} onClick={capture}>Capture frame</button>
                <span className="hint">Poster at {((clip.poster_timestamp_ms ?? 0) / 1000).toFixed(2)} s</span>
            </div>
            {error && <p role="alert">{error}</p>}
            {candidate && preview && <div className="poster-candidate">
                <img alt="Proposed poster" width="640" height="360" src={preview} />
                <div className="actions">
                    <button className="primary" disabled={busy || dirty || capturing}
                        onClick={() => save(candidate.image, candidate.time)}>Save poster at {(candidate.time / 1000).toFixed(2)} s</button>
                    <button disabled={busy} onClick={() => setCandidate(undefined)}>Discard</button>
                </div>
                {dirty && <p className="hint">Save metadata before replacing the poster.</p>}
            </div>}
        </div>
    </div>;
}
