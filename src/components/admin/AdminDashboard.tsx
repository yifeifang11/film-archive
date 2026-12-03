import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminPhoto, Catalog, PhotoPage, PhotoStatus } from '../../lib/admin/types';

const filters: { value: PhotoStatus; label: string }[] = [
    { value: 'draft', label: 'Drafts' },
    { value: 'published', label: 'Published' },
    { value: 'processing', label: 'Processing' },
    { value: 'failed', label: 'Failed' },
    { value: 'archived', label: 'Archived' },
];
const emptyCatalog: Catalog = { cameras: [], filmStocks: [], rolls: [] };
const uploadDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

async function jsonRequest<T>(url: string, options?: RequestInit): Promise<T> {
    const response = await fetch(url, { ...options, redirect: 'error' });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) {
        const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
            ? body.error
            : 'The admin session may have expired. Reload the page and try again.';
        throw new Error(message);
    }
    return body as T;
}

function writeJson(url: string, method: 'POST' | 'PATCH', body: unknown) {
    return jsonRequest(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

function photoPath(id: string) {
    return `/api/admin/photos/${encodeURIComponent(id)}`;
}

function photoTitle(photo: AdminPhoto) {
    return photo.title || (photo.frame_number === null ? 'Untitled scan' : `Frame ${photo.frame_number}`);
}

function previewAvailable(photo: AdminPhoto) {
    return photo.status === 'draft' || photo.status === 'published' || photo.status === 'archived';
}

function PhotoEditor({ photo, catalog, busy, onSave, allowPrivatePublication }: {
    photo: AdminPhoto;
    catalog: Catalog;
    busy: boolean;
    onSave: (event: FormEvent<HTMLFormElement>) => void;
    allowPrivatePublication: boolean;
}) {
    const uploaded = new Date(photo.uploaded_at.includes('T') ? photo.uploaded_at : photo.uploaded_at.replace(' ', 'T') + 'Z');
    const editable = photo.status === 'draft' || photo.status === 'published';
    return (
        <section className="photo-editor" aria-label="Selected photo">
            {previewAvailable(photo) && (
                <div className="photo-preview">
                    <img src={`${photoPath(photo.id)}/preview`} alt={photoTitle(photo)} />
                </div>
            )}
            <div className="editor-body">
                <h2>{photoTitle(photo)}</h2>
                <p className="photo-details">
                    <span className="label">{photo.visibility}</span>
                    <span className="label">{photo.status}</span>
                    <span>Uploaded {Number.isFinite(uploaded.getTime()) ? uploadDate.format(uploaded) : photo.uploaded_at}</span>
                </p>
                {editable && (
                    <form className="metadata-form" onSubmit={onSave}>
                        <fieldset disabled={busy}>
                            <label>Description<textarea name="description" rows={4} maxLength={4000} defaultValue={photo.description ?? ''} /></label>
                            <div className="form-row">
                                <label>Date taken<input name="date_taken" type="date" defaultValue={photo.date_taken ?? ''} /></label>
                                <label>Frame number<input name="frame_number" type="number" min={0} step={1} defaultValue={photo.frame_number ?? ''} /></label>
                            </div>
                            <div className="select-field">
                                <label htmlFor="photo-roll">Roll</label>
                                <select id="photo-roll" name="roll_id" defaultValue={photo.roll_id ?? ''}>
                                    <option value="">Unassigned</option>
                                    {catalog.rolls.map((roll) => {
                                        const camera = catalog.cameras.find(({ id }) => id === roll.camera_id);
                                        const film = catalog.filmStocks.find(({ id }) => id === roll.film_stock_id);
                                        return <option key={roll.id} value={roll.id}>
                                            {[roll.name, camera?.model, film?.name].filter(Boolean).join(' · ')}
                                        </option>;
                                    })}
                                </select>
                            </div>
                            <div className="actions">
                                <button type="submit" value="save">Save changes</button>
                                {(photo.visibility === 'public' || photo.status === 'published' || allowPrivatePublication) && (
                                    <button className="primary" type="submit" value={photo.status === 'draft' ? 'publish' : 'unpublish'}>
                                        {photo.status === 'draft' ? 'Save and publish' : 'Save and unpublish'}
                                    </button>
                                )}
                            </div>
                            {photo.visibility === 'private' && photo.status === 'draft' && !allowPrivatePublication && (
                                <p className="hint">Private publishing is disabled.</p>
                            )}
                        </fieldset>
                    </form>
                )}
            </div>
        </section>
    );
}

function CatalogEditor({ catalog, busy, onCreate }: {
    catalog: Catalog;
    busy: boolean;
    onCreate: (kind: 'camera' | 'film' | 'roll', event: FormEvent<HTMLFormElement>) => void;
}) {
    return (
        <details className="catalog">
            <summary>Cameras, film stocks, and rolls</summary>
            <div className="catalog-forms">
                <form onSubmit={(event) => onCreate('camera', event)}>
                    <fieldset disabled={busy}>
                        <legend>Add camera</legend>
                        <label>Manufacturer<input name="manufacturer" maxLength={120} required /></label>
                        <label>Model<input name="model" maxLength={120} required /></label>
                        <button>Add camera</button>
                    </fieldset>
                </form>
                <form onSubmit={(event) => onCreate('film', event)}>
                    <fieldset disabled={busy}>
                        <legend>Add film stock</legend>
                        <label>Manufacturer<input name="manufacturer" maxLength={120} required /></label>
                        <label>Film name<input name="name" maxLength={120} required /></label>
                        <div className="form-row">
                            <label>ISO<input name="iso" type="number" min={1} step={1} required /></label>
                            <label>Format<input name="format" maxLength={120} placeholder="35 mm" required /></label>
                        </div>
                        <label>Film type<input name="type" maxLength={120} placeholder="Color negative" required /></label>
                        <button>Add film stock</button>
                    </fieldset>
                </form>
                <form onSubmit={(event) => onCreate('roll', event)}>
                    <fieldset disabled={busy}>
                        <legend>Add roll</legend>
                        <label>Roll name<input name="name" maxLength={120} placeholder="Roll 000" required /></label>
                        <div className="select-field">
                            <label htmlFor="roll-camera">Camera</label>
                            <select id="roll-camera" name="camera_id" defaultValue="" required>
                                <option value="" disabled>Select a camera</option>
                                {catalog.cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.manufacturer} {camera.model}</option>)}
                            </select>
                        </div>
                        <div className="select-field">
                            <label htmlFor="roll-film">Film stock</label>
                            <select id="roll-film" name="film_stock_id" defaultValue="" required>
                                <option value="" disabled>Select a film stock</option>
                                {catalog.filmStocks.map((film) => <option key={film.id} value={film.id}>{film.manufacturer} {film.name} · ISO {film.iso}</option>)}
                            </select>
                        </div>
                        <button disabled={!catalog.cameras.length || !catalog.filmStocks.length}>Add roll</button>
                        {(!catalog.cameras.length || !catalog.filmStocks.length) && <p className="hint">Add a camera and film stock first.</p>}
                    </fieldset>
                </form>
            </div>
        </details>
    );
}

export default function AdminDashboard({ allowPrivatePublication }: { allowPrivatePublication: boolean }) {
    const [filter, setFilter] = useState<PhotoStatus>('draft');
    const [page, setPage] = useState(1);
    const [selection, setSelection] = useState('');
    const [photoPage, setPhotoPage] = useState<PhotoPage | null>(null);
    const [catalog, setCatalog] = useState(emptyCatalog);
    const [catalogReady, setCatalogReady] = useState(false);
    const [catalogError, setCatalogError] = useState('');
    const [listError, setListError] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [revision, setRevision] = useState(0);
    const [catalogRevision, setCatalogRevision] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        jsonRequest<PhotoPage>(`/api/admin/photos?status=${filter}&page=${page}`, { signal: controller.signal })
            .then(setPhotoPage)
            .catch((error: Error) => { if (!controller.signal.aborted) setListError(error.message); });
        return () => controller.abort();
    }, [filter, page, revision]);

    useEffect(() => {
        const controller = new AbortController();
        jsonRequest<Catalog>('/api/admin/catalog', { signal: controller.signal })
            .then((data) => { setCatalog(data); setCatalogReady(true); setCatalogError(''); })
            .catch((error: Error) => { if (!controller.signal.aborted) setCatalogError(error.message); });
        return () => controller.abort();
    }, [catalogRevision]);

    const photos = photoPage?.photos ?? [];
    const selected = photos.find(({ id }) => id === selection) ?? photos[0];

    function changePage(nextFilter: PhotoStatus, nextPage: number) {
        setPhotoPage(null);
        setListError('');
        setSelection('');
        setFilter(nextFilter);
        setPage(nextPage);
    }

    async function mutate(action: () => Promise<void>, message: string) {
        setBusy(true);
        setNotice('');
        setError('');
        try {
            await action();
            setNotice(message);
        } catch (error) {
            setError(error instanceof Error ? error.message : 'Something went wrong.');
        } finally {
            setBusy(false);
        }
    }

    function savePhoto(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!selected || busy) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const action = submitter?.value;
        const path = photoPath(selected.id);
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        void mutate(async () => {
            await writeJson(path, 'PATCH', {
                ...fields,
                frame_number: fields.frame_number === '' ? null : Number(fields.frame_number),
            });
            if (action === 'publish' || action === 'unpublish') {
                await writeJson(`${path}/publication`, 'POST', { action });
            }
            setSelection(selected.id);
            setListError('');
            setRevision((value) => value + 1);
        }, action === 'publish' ? 'Photo published.' : action === 'unpublish' ? 'Photo moved to drafts.' : 'Photo saved.');
    }

    function createCatalogItem(kind: 'camera' | 'film' | 'roll', event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = Object.fromEntries(new FormData(form));
        void mutate(async () => {
            await writeJson('/api/admin/catalog', 'POST', { ...fields, kind, ...(kind === 'film' && { iso: Number(fields.iso) }) });
            form.reset();
            setCatalogRevision((value) => value + 1);
        }, { camera: 'Camera added.', film: 'Film stock added.', roll: 'Roll added.' }[kind]);
    }

    return (
        <>
            <div className="feedback" aria-live="polite">
                {notice && <p role="status">{notice}</p>}
                {(error || listError || catalogError) && <p role="alert">{error || listError || catalogError}</p>}
            </div>
            <div className="admin-workspace">
                <section className="draft-list" aria-label="Photo inbox">
                    <div className="select-field">
                        <label htmlFor="inbox-filter">Photo inbox</label>
                        <select id="inbox-filter" value={filter} onChange={(event) => changePage(event.target.value as PhotoStatus, 1)} disabled={busy}>
                            {filters.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                        </select>
                    </div>
                    {!photoPage && !listError && <p className="empty">Loading photos…</p>}
                    {photoPage && !photos.length && <p className="empty">No photos in this view.</p>}
                    <ul className="photo-list">
                        {photos.map((photo) => (
                            <li key={photo.id}>
                                <button type="button" aria-pressed={selected?.id === photo.id} disabled={busy} onClick={() => setSelection(photo.id)}>
                                    {previewAvailable(photo) && <img src={`${photoPath(photo.id)}/preview?size=small`} alt="" loading="lazy" />}
                                    <span>{photoTitle(photo)}<small>{photo.visibility} · {photo.id.slice(0, 8)}</small></span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    {(page > 1 || photoPage?.hasNext) && (
                        <nav className="pagination" aria-label="Photo pages">
                            <button disabled={busy || page === 1} onClick={() => changePage(filter, page - 1)}>Previous</button>
                            <span>Page {page}</span>
                            <button disabled={busy || !photoPage?.hasNext} onClick={() => changePage(filter, page + 1)}>Next</button>
                        </nav>
                    )}
                </section>
                {selected && <PhotoEditor key={`${selected.id}:${catalogReady}`} photo={selected} catalog={catalog}
                    busy={busy || !catalogReady} onSave={savePhoto} allowPrivatePublication={allowPrivatePublication} />}
            </div>
            <CatalogEditor catalog={catalog} busy={busy} onCreate={createCatalogItem} />
        </>
    );
}
