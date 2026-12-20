import type { ClipAsset, ClipVisibility } from './types';

export const variants = ['full', 'preview', 'poster', 'first'] as const;
export const encoding = 'canon-50-v1';
export const mime = { full: 'video/mp4', preview: 'video/mp4', poster: 'image/webp', first: 'image/webp' };
export type Manifest = Record<ClipAsset, { bytes: number; checksum: string }>;
export type Selection = {
    filename: string;
    checksum: string;
    durationMs: number;
    startFrame: number;
    visibility: ClipVisibility;
    hasAudio: boolean;
    make: string | null;
    model: string | null;
    recordedAt: string | null;
    timezone: string | null;
};
export type Reservation = { firstFrame?: boolean; id: string; status: 'processing' | 'existing' | 'draft'; visibility: ClipVisibility };

// Use UTC arithmetic solely to increment a local calendar value without host DST rules.
export function captureTime({ recordedAt, startFrame }: Pick<Selection,'recordedAt' | 'startFrame'>) {
    const raw = recordedAt?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/);
    if (!raw) return null;
    const local = `${raw[1]}-${raw[2]}-${raw[3]}T${raw[4]}`;
    const date = new Date(local + 'Z');
    if (!Number.isFinite(+date) || date.toISOString().slice(0,19) !== local) return null;
    return new Date(+date + startFrame * 20).toISOString().slice(0,-1);
}

export function validStart(frame: number, durationMs: number) {
    return Number.isSafeInteger(frame) && frame >= 0 && Number.isSafeInteger(durationMs)
        && durationMs % 20 === 0 && frame * 20 + 7000 <= durationMs;
}
