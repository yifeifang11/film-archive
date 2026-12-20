import { useEffect, useState } from 'react';
import type { Catalog } from '../../lib/admin/types';
import type { ClipPage } from '../../lib/clips/admin';
import ClipEditor, { clipPath, hasPreview, lifecycle, startSeconds } from './ClipEditor';
import CityField from './CityField';
import { clipLocalTime, type City } from '../../lib/clips/city';
import { jsonRequest, writeJson } from './requests';

export default function ClipsInbox({catalog,busy,setBusy,allowPrivate,refreshCatalog,dirty,setDirty}: {
    catalog: Catalog; busy: boolean; setBusy: (busy: boolean) => void; allowPrivate: boolean;
    refreshCatalog: () => void; dirty: boolean; setDirty: (dirty: boolean) => void;
}) {
    const [status,setStatus] = useState('draft');
    const [visibility,setVisibility] = useState('all');
    const [page,setPage] = useState(1);
    const [revision,setRevision] = useState(0);
    const [data,setData] = useState<ClipPage>();
    const [selected,setSelected] = useState('');
    const [city,setCity] = useState<City | null>(null);
    const [checked,setChecked] = useState<string[]>([]);
    const [error,setError] = useState('');
    const [notice,setNotice] = useState('');
    const [report,setReport] = useState<string[]>([]);
    const clips = data?.clips ?? [];
    const current = clips.find(c => c.id === selected) ?? clips[0];
    const chosen = clips.filter(c => checked.includes(c.id));
    const preview = city ? chosen.map(clip => clipLocalTime(clip,city.zone)) : [];
    const eligible = clips.filter(c => !c.pending && ['draft','published'].includes(c.status));

    useEffect(() => {
        const controller = new AbortController();
        const params = new URLSearchParams({status, visibility, page:String(page)});
        jsonRequest<ClipPage>('/api/admin/clips?' + params,{signal:controller.signal})
            .then(result => {
                if (controller.signal.aborted) return;
                if (page > 1 && !result.clips.length) setPage(page - 1);
                else setData(result);
            })
            .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
        return () => controller.abort();
    },[status,visibility,page,revision]);

    function refresh() {
        setDirty(false);
        setData(undefined);
        setCity(null);
        setChecked([]);
        setRevision(r => r + 1);
    }

    function navigate(action: () => void) {
        if (dirty && !window.confirm('Discard unsaved clip metadata?')) return;
        setNotice('');
        setError('');
        setReport([]);
        setSelected('');
        refresh();
        action();
    }

    async function mutate(action: () => Promise<unknown>, message: string, refreshOnFailure = false) {
        setBusy(true);
        setError('');
        setNotice('');
        setReport([]);
        try {
            await action();
            setNotice(message);
            refresh();
            refreshCatalog();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'The clip action failed.');
            if (refreshOnFailure) refresh();
        } finally {
            setBusy(false);
        }
    }

    function bulk(action: 'publish' | 'archive' | 'city') {
        if (action === 'city') {
            if (!city || !window.confirm('Replace existing cities and manual times and confirm the displayed local dates for ' + chosen.length + ' clips?')) return;
        } else if (!window.confirm(`${action === 'publish' ? 'Publish' : 'Archive'} ${chosen.length} clips with their current visibility?`)) return;
        void mutate(async () => {
            const results: string[] = [];
            for (const [index,clip] of chosen.entries()) {
                const label = clip.source_filename + ' · ' + startSeconds(clip) + ' s';
                try {
                    if (action === 'city') {
                        const local = preview[index]!;
                        await writeJson(clipPath(clip.id),'PATCH',{
                            updated_at:clip.updated_at,city:{...city,auto:true},capture_date_confirmed:true,
                            captured_date:local.slice(0,10),captured_time:local.slice(11,19),
                        });
                        results.push(label + ' — city saved');
                        continue;
                    }
                    const result = await lifecycle(clip.id,action) as {outcome: string};
                    results.push(label + ' — ' + result.outcome);
                } catch (reason) {
                    results.push(label + ' — failed. ' + (reason instanceof Error ? reason.message : 'Please retry.'));
                }
            }
            setReport(results);
        },'Bulk action finished. Review each result below.');
    }

    return <>
        <div className="feedback" aria-live="polite">
            {notice && <p role="status">{notice}</p>}
            {error && <p role="alert">{error}</p>}
            {report.length > 0 && <ul>{report.map((line,i) => <li key={i}>{line}</li>)}</ul>}
        </div>
        <div className="admin-workspace">
            <section className="draft-list" aria-label="Clip inbox">
                <fieldset disabled={busy}>
                    <label>Clip inbox<select value={status} onChange={event => navigate(() => { setStatus(event.target.value); setPage(1); })}>
                        <option value="draft">Drafts</option><option value="published">Published</option>
                        <option value="archived">Archived</option><option value="processing">Processing</option><option value="failed">Failed</option>
                    </select></label>
                    <label>Visibility<select value={visibility} onChange={event => navigate(() => { setVisibility(event.target.value); setPage(1); })}>
                        <option value="all">All clips</option><option value="public">Public</option><option value="private">Private</option>
                    </select></label>
                    <div className="actions">
                        <button onClick={() => navigate(() => {})}>Refresh</button>
                        {eligible.length > 0 && <button disabled={dirty} onClick={() => { setCity(null); setChecked(checked.length ? [] : eligible.map(c => c.id)); }}>
                            {checked.length ? 'Clear selection' : 'Select page'}
                        </button>}
                    </div>
                </fieldset>
                {!data && !error && <p className="empty">Loading clips…</p>}
                {data && !clips.length && <p className="empty">No clips in this view.</p>}
                <ul className="photo-list clip-list">
                    {clips.map(clip => <li key={clip.id}>
                        <input type="checkbox" checked={checked.includes(clip.id)}
                            aria-label={`Select ${clip.source_filename} at ${startSeconds(clip)} seconds`}
                            disabled={busy || dirty || !eligible.includes(clip)}
                            onChange={event => {
                                if (checked.length === 1 && !event.target.checked) setCity(null);
                                setChecked(event.target.checked ? [...checked,clip.id] : checked.filter(id => id !== clip.id));
                            }} />
                        <button aria-pressed={!checked.length && current?.id === clip.id} disabled={busy}
                            onClick={() => {
                                if (dirty && current?.id !== clip.id && !window.confirm('Discard unsaved clip metadata?')) return;
                                if (current?.id !== clip.id) setDirty(false);
                                setSelected(clip.id);
                                setCity(null);
                                setChecked([]);
                            }}>
                            {hasPreview(clip) && <img key={clip.poster_version} alt="" loading="lazy" src={clipPath(clip.id) + '/preview?variant=poster'} />}
                            <span>{clip.source_filename}<small>{startSeconds(clip)} s · {clip.visibility}</small>
                                {clip.pending && <small>Retry required</small>}</span>
                        </button>
                    </li>)}
                </ul>
                {(page > 1 || data?.hasNext) && <nav className="pagination" aria-label="Clip pages">
                    <button disabled={busy || page === 1} onClick={() => navigate(() => setPage(page-1))}>Previous</button>
                    <span>Page {page}</span>
                    <button disabled={busy || !data?.hasNext} onClick={() => navigate(() => setPage(page+1))}>Next</button>
                </nav>}
            </section>
            {chosen.length ? <section className="photo-editor editor-body">
                <h2>{chosen.length} clips selected</h2>
                <p>Each clip keeps its visibility. Publication requires a verified clip and confirmed date.</p>
                <div className="actions">
                    {status === 'draft' && <button className="primary" disabled={busy} onClick={() => bulk('publish')}>Publish selected</button>}
                    <button disabled={busy} onClick={() => bulk('archive')}>Archive selected</button>
                </div>
                <fieldset disabled={busy}>
                    <CityField city={city} onSelect={setCity} />
                    {city && <>
                        <ul>{chosen.map((clip,i) => <li key={clip.id}>
                            {clip.source_filename} · {startSeconds(clip)} s → {preview[i]?.replace('T',' ') ?? 'Needs manual time'}
                        </li>)}</ul>
                        <button disabled={preview.some(value => !value)} onClick={() => bulk('city')}>
                            Apply city and confirm local dates
                        </button>
                    </>}
                </fieldset>
            </section> : current && <ClipEditor key={current.id} clip={current} catalog={catalog}
                busy={busy} allowPrivate={allowPrivate} mutate={mutate} dirty={dirty} setDirty={setDirty} />}
        </div>
    </>;
}
