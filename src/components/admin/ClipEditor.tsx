import { useState, type FormEvent } from 'react';
import type { Catalog } from '../../lib/admin/types';
import type { AdminClip } from '../../lib/clips/admin';
import type { ClipAction } from '../../lib/clips/storage-operations';
import CityField from './CityField';
import { clipLocalTime, type City } from '../../lib/clips/city';
import PeopleField from './PeopleField';
import PosterEditor from './PosterEditor';
import { jsonRequest, writeJson } from './requests';

export const clipPath = (id: string) => '/api/admin/clips/' + encodeURIComponent(id);
export const startSeconds = (clip: AdminClip) =>
    (clip.selection_start_frame * clip.source_fps_den / clip.source_fps_num).toFixed(2);
export const hasPreview = (clip: AdminClip) =>
    (!clip.pending || clip.pending === 'poster') && ['draft','archived','published'].includes(clip.status);

function bytes(value: number | null) {
    if (!value) return '—';
    return value >= 1048576 ? (value / 1048576).toFixed(2) + ' MiB' : (value / 1024).toFixed(1) + ' KiB';
}

export function lifecycle(id: string, action: ClipAction | 'publish' | 'poster') {
    const path = clipPath(id);
    if (action === 'delete') return writeJson(path,'DELETE',{});
    if (action === 'poster') return writeJson(path + '/poster','PATCH',{});
    if (action === 'public' || action === 'private') return writeJson(path + '/visibility','PATCH',{visibility:action});
    return writeJson(path + '/publication','POST',{action});
}

export default function ClipEditor({ clip, catalog, busy, allowPrivate, mutate, dirty, setDirty }: {
    clip: AdminClip; catalog: Catalog; busy: boolean; allowPrivate: boolean;
    mutate: (action: () => Promise<unknown>, message: string, refreshOnFailure?: boolean) => void;
    dirty: boolean; setDirty: (value: boolean) => void;
}) {
    const path = clipPath(clip.id);
    const [date, setDate] = useState(clip.captured_date ?? '');
    const [time,setTime] = useState(clip.captured_time ?? '');
    const [city,setCity] = useState<City | null>(clip.city_label && clip.city_timezone
        ? {label:clip.city_label,zone:clip.city_timezone} : null);
    const [auto,setAuto] = useState(Boolean(clip.city_auto_time));
    function selectCity(value: City | null) {
        const local = value ? clipLocalTime(clip,value.zone) : clip.estimated_captured_at;
        setCity(value);
        setAuto(Boolean(value && local));
        if (local) {
            setDate(local.slice(0,10));
            setTime(local.slice(11,19));
        }
        setConfirmed(false);
        setDirty(true);
    }
    const [confirmed, setConfirmed] = useState(Boolean(clip.capture_date_confirmed));
    const published = clip.status === 'published';
    const canPublish = clip.visibility === 'public' || allowPrivate;
    const destination = clip.visibility === 'public' ? 'private' : 'public';

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
        const form = new FormData(event.currentTarget);
        const people = form.getAll('person');
        const pending = String(form.get('pending_person') ?? '').trim();
        if (pending) people.push(pending);
        const changes = {
            updated_at:clip.updated_at, description:form.get('description'), camera_id:form.get('camera_id'),
            city:city ? {...city,auto} : null,
            captured_date:date, captured_time:time, capture_date_confirmed:confirmed, people,
        };
        mutate(async () => {
            await writeJson(path,'PATCH',changes);
            if (action === 'publish') await lifecycle(clip.id,'publish');
        }, action === 'publish' ? 'Clip published.' : 'Metadata saved.', action === 'publish');
    }

    function act(action: ClipAction | 'poster') {
        if (action === 'delete' && !window.confirm('Permanently delete this clip and all its stored assets?')) return;
        if (action === 'public' && published && !window.confirm('Make this published clip accessible to everyone?')) return;
        mutate(() => lifecycle(clip.id,action), action === 'delete' ? 'Clip deleted.' : 'Clip updated.',true);
    }

    return <section className="photo-editor" aria-label="Selected clip">
        {hasPreview(clip) && !clip.pending && <PosterEditor clip={clip} path={path} busy={busy} dirty={dirty}
            save={(image,time) => mutate(() => jsonRequest(path + '/poster',{
                method:'POST', headers:{'Content-Type':'image/webp','X-Poster-Time-Ms':String(time),
                    'If-Match':'"' + clip.poster_version + '"'}, body:image,
            }),'Poster replaced.',true)} />}
        <div className="editor-body">
            <h2>{clip.source_filename}</h2>
            <p className="photo-details">
                <span className="label">{clip.visibility}</span><span className="label">{clip.status}</span>
                <span>Starts at {startSeconds(clip)} s · 7 seconds</span>
            </p>
            <details className="clip-specs">
                <summary>Recording and file details</summary>
                <p>{[clip.source_make,clip.source_model].filter(Boolean).join(' · ') || 'Camera unknown'} · {(clip.source_duration_ms/1000).toFixed(2)} s</p>
                <p>Recorded {clip.source_recorded_at || 'unknown'} {clip.source_timezone} · {clip.timestamp_provenance}</p>
                <p>Estimated start {clip.estimated_captured_at?.replace('T',' ') || 'unknown'} · Frame {clip.selection_start_frame}</p>
                <p>Source {clip.source_width} × {clip.source_height} · {clip.source_fps_num / clip.source_fps_den} fps</p>
                {clip.width && <p>Full {clip.width} × {clip.height} · {Number(clip.fps_num)/Number(clip.fps_den)} fps · {clip.has_audio ? 'Stereo audio' : 'Silent'}</p>}
                <p>Full {bytes(clip.full_bytes)} · Preview {bytes(clip.preview_bytes)} · Poster {bytes(clip.poster_bytes)}</p>
            </details>
            {clip.pending ? <div className="admin-action-group">
                <p className="hint">An interrupted action needs attention.</p>
                <button disabled={busy} onClick={() => act(clip.pending!)}>Retry {clip.pending === 'poster' ? 'poster cleanup' : clip.pending}</button>
            </div> : <>
                {hasPreview(clip) && <form className="metadata-form" onSubmit={submit} onChange={() => setDirty(true)}>
                    <fieldset disabled={busy}>
                        <label>Description<textarea name="description" aria-describedby="clip-audio-note" rows={3} maxLength={4000} defaultValue={clip.description ?? ''} /></label>
                        <small id="clip-audio-note">Before publishing, check the audio. Include meaningful speech and sounds in the description. Public descriptions also appear in link previews.</small>
                        <CityField city={city} onSelect={selectCity} />
                        {city && <p className="hint" aria-live="polite">
                            {auto ? 'Converted from Paris time. Edit either field to override.' :
                                clipLocalTime(clip,city.zone) ? <button type="button" onClick={() => selectCity(city)}>Recalculate from Paris time</button>
                                : 'Camera time missing or ambiguous. Enter the local date and time manually.'}
                        </p>}
                        <div className="form-row">
                            <label>Capture date<input type="date" name="captured_date" value={date}
                                onChange={event => { setAuto(false); setDate(event.target.value); setConfirmed(false); }} /></label>
                            <label>Local time (optional)<input name="captured_time" type="time" step="1" value={time}
                                onChange={event => { setAuto(false); setTime(event.target.value); }} /></label>
                        </div>
                        <label className="checkbox-row">
                            <input type="checkbox" checked={confirmed} disabled={!date} onChange={event => setConfirmed(event.target.checked)} />
                            I confirm this capture date
                        </label>
                        {!confirmed && <p className="hint">Check the local capture date before publishing.</p>}
                        <label>Camera<select name="camera_id" defaultValue={clip.camera_id ?? ''}>
                            <option value="">Unassigned</option>
                            {catalog.cameras.map(c => <option key={c.id} value={c.id}>{c.manufacturer} {c.model}</option>)}
                        </select></label>
                        {!clip.camera_id && <p className="hint">The recording reports {clip.source_model || 'no camera model'}. Add cameras in the catalog below.</p>}
                        <PeopleField onEdit={() => setDirty(true)} prefix="clip" initial={clip.people} suggestions={catalog.people} />
                        <div className="actions">
                            <button type="submit" disabled={published && !confirmed}>Save changes</button>
                            {clip.status === 'draft' && <button className="primary" type="submit" value="publish"
                                disabled={!confirmed || !canPublish}>Save and publish</button>}
                        </div>
                        {!canPublish && <p className="hint">Private publication is disabled.</p>}
                    </fieldset>
                </form>}
                {clip.status === 'processing' ? <p className="hint">Finish ingestion with the local uploader.</p> :
                    <div className="actions admin-action-group">
                        {published && <button disabled={busy || dirty} onClick={() => act('unpublish')}>Unpublish</button>}
                        {clip.status === 'archived' && <button disabled={busy || dirty} onClick={() => act('unpublish')}>Return to drafts</button>}
                        {(published || clip.status === 'draft') && <button disabled={busy || dirty} onClick={() => act('archive')}>Archive</button>}
                        {clip.status !== 'failed' && <button disabled={busy || dirty || (published && destination === 'private' && !allowPrivate)}
                            onClick={() => act(destination)}>Make {destination}</button>}
                        <button className="danger" disabled={busy || dirty} onClick={() => act('delete')}>Delete clip</button>
                    </div>}
            </>}
        </div>
    </section>;
}
