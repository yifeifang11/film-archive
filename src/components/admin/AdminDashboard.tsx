import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminPhoto, BulkResult, Catalog, PhotoPage, PhotoStatus } from '../../lib/admin/types';
import BulkEditor from './BulkEditor';
import type { BulkPublication } from './BulkEditor';

const filters: { value: PhotoStatus; label: string }[] = [
    { value: 'draft', label: 'Drafts' },
    { value: 'published', label: 'Published' },
    { value: 'processing', label: 'Processing' },
    { value: 'failed', label: 'Failed' },
    { value: 'archived', label: 'Archived' },
];
const emptyCatalog: Catalog = { cameras: [], filmStocks: [], rolls: [], people: [] };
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

function writeJson(url: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown) {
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
    return !photo.storage_action && ['draft', 'published', 'archived'].includes(photo.status);
}

function PhotoEditor({ photo, catalog, busy, onSave, onStorage, allowPrivatePublication }: {
    photo: AdminPhoto;
    catalog: Catalog;
    busy: boolean;
    onSave: (event: FormEvent<HTMLFormElement>) => void;
    allowPrivatePublication: boolean;
    onStorage: (action: 'public' | 'private' | 'delete') => void;
}) {
    const uploaded = new Date(photo.uploaded_at.includes('T') ? photo.uploaded_at : photo.uploaded_at.replace(' ', 'T') + 'Z');
    const editable = !photo.storage_action && (photo.status === 'draft' || photo.status === 'published');
    const [people, setPeople] = useState(photo.people);
    const [person, setPerson] = useState('');

    function addPerson() {
        const name = person.trim();
        if (!name) return;
        setPeople((names) => names.includes(name) ? names : [...names, name]);
        setPerson('');
    }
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
                                <label>Frame number<input name="frame_number" pattern="[Xx]|[0-9]+" maxLength={16} defaultValue={photo.frame_number ?? ''} /></label>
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
                            <label className="checkbox-row">
                                <input type="checkbox" name="roll_thumbnail" defaultChecked={photo.roll_thumbnail === 1} />
                                Use as roll thumbnail
                            </label>
                            <div className="select-field">
                                <label htmlFor="photo-person">People (optional)</label>
                                <div className="actions">
                                    <input id="photo-person" name="pending_person" list="photo-people-names"
                                        placeholder="First and last name" maxLength={160} value={person}
                                        onChange={(event) => setPerson(event.target.value)}
                                        onKeyDown={(event) => {
                                            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                                            event.preventDefault();
                                            addPerson();
                                        }} />
                                    <datalist id="photo-people-names">
                                        {catalog.people.map((name) => <option key={name} value={name} />)}
                                    </datalist>
                                    <button type="button" onClick={addPerson} disabled={!person.trim()}>Add person</button>
                                </div>
                                {people.length > 0 && <ul>
                                    {people.map((name) => <li key={name}>
                                        <input type="hidden" name="person" value={name} />
                                        {name} <button type="button" aria-label={`Remove ${name}`}
                                            onClick={() => setPeople((names) => names.filter((item) => item !== name))}>Remove</button>
                                    </li>)}
                                </ul>}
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
                {photo.storage_action ? (
                    <div className="admin-action-group">
                        <p className="hint">This photo is hidden while its storage operation is pending.</p>
                        <button type="button" disabled={busy} onClick={() => onStorage(photo.storage_action!)}>
                            {photo.storage_action === 'delete' ? 'Retry deletion' : 'Retry visibility change'}
                        </button>
                    </div>
                ) : photo.status !== 'processing' && (
                    <>
                        <div className="admin-action-group">
                            <button type="button" disabled={busy} onClick={() => onStorage(photo.visibility === 'public' ? 'private' : 'public')}>
                                Make {photo.visibility === 'public' ? 'private' : 'public'}
                            </button>
                        </div>
                        <details className="admin-action-group">
                            <summary>Photo actions</summary>
                            <button className="danger" type="button" disabled={busy} onClick={() => onStorage('delete')}>Delete photo</button>
                        </details>
                    </>
                )}
            </div>
        </section>
    );
}

type CatalogAction = 'reassign' | 'delete-roll' | 'delete-camera';

function CatalogEditor({ catalog, busy, onCreate, onManage }: {
    catalog: Catalog;
    busy: boolean;
    onCreate: (kind: 'camera' | 'film' | 'roll', event: FormEvent<HTMLFormElement>) => void;
    onManage: (action: CatalogAction, event: FormEvent<HTMLFormElement>) => void;
}) {
    const cameraNames = new Map(catalog.cameras.map((camera) => [camera.id, `${camera.manufacturer} ${camera.model}`]));
    const rollOptions = catalog.rolls.map((roll) => (
        <option key={roll.id} value={roll.id}>{roll.name} · {cameraNames.get(roll.camera_id)}</option>
    ));
    const cameraOptions = Array.from(cameraNames, ([id, name]) => <option key={id} value={id}>{name}</option>);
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
            <div className="catalog-forms">
                <form onSubmit={(event) => onManage('reassign', event)}>
                    <fieldset disabled={busy || !catalog.rolls.length || catalog.cameras.length < 2}>
                        <legend>Change a roll’s camera</legend>
                        <label>Roll<select name="id" defaultValue="" required>
                            <option value="" disabled>Select a roll</option>
                            {rollOptions}
                        </select></label>
                        <label>New camera<select name="camera_id" defaultValue="" required>
                            <option value="" disabled>Select a camera</option>
                            {cameraOptions}
                        </select></label>
                        <button>Reassign camera</button>
                    </fieldset>
                </form>
                <form onSubmit={(event) => onManage('delete-roll', event)}>
                    <fieldset disabled={busy || !catalog.rolls.length}>
                        <legend>Delete roll</legend>
                        <label>Roll<select name="id" defaultValue="" required>
                            <option value="" disabled>Select a roll</option>
                            {rollOptions}
                        </select></label>
                        <p className="hint">Photos from this roll will become unassigned.</p>
                        <button>Delete roll</button>
                    </fieldset>
                </form>
                <form onSubmit={(event) => onManage('delete-camera', event)}>
                    <fieldset disabled={busy || !catalog.cameras.length}>
                        <legend>Delete camera</legend>
                        <label>Camera<select name="id" defaultValue="" required>
                            <option value="" disabled>Select a camera</option>
                            {cameraOptions}
                        </select></label>
                        <p className="hint">Reassign any rolls using the camera before deleting it.</p>
                        <button>Delete camera</button>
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
    const [checked, setChecked] = useState<string[]>([]);
    const [bulkResults, setBulkResults] = useState<(BulkResult & { label: string })[]>([]);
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
    const bulkPhotos = photos.filter(({ id }) => checked.includes(id));

    function changePage(nextFilter: PhotoStatus, nextPage: number) {
        setPhotoPage(null);
        setListError('');
        setSelection('');
        setChecked([]);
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
        const data = new FormData(event.currentTarget);
        const pending = String(data.get('pending_person') ?? '').trim();
        const people = data.getAll('person');
        if (pending) people.push(pending);
        data.delete('pending_person');
        data.delete('person');
        const fields = Object.fromEntries(data);
        void mutate(async () => {
            await writeJson(path, 'PATCH', {
                ...fields,
                frame_number: fields.frame_number === '' ? null : fields.frame_number,
                roll_thumbnail: fields.roll_thumbnail === 'on',
                people,
            });
            setCatalogRevision((value) => value + 1);
            if (action === 'publish' || action === 'unpublish') {
                await writeJson(`${path}/publication`, 'POST', { action });
            }
            setSelection(selected.id);
            setListError('');
            setRevision((value) => value + 1);
        }, action === 'publish' ? 'Photo published.' : action === 'unpublish' ? 'Photo moved to drafts.' : 'Photo saved.');
    }

    function storageAction(action: 'public' | 'private' | 'delete') {
        if (!selected || busy) return;
        const text = action === 'delete'
            ? 'Permanently delete this photo and its stored image files?'
            : action === 'private'
                ? 'Make this photo private? Published photos will require friend access. Previously saved copies may still exist.'
                : 'Make this photo public? Its image files will move to the public bucket. If it is published, anyone can see it.';
        if (!window.confirm(text)) return;
        void mutate(async () => {
            try {
                const path = photoPath(selected.id);
                if (action === 'delete') await jsonRequest(path, { method: 'DELETE' });
                else await writeJson(`${path}/visibility`, 'PATCH', { visibility: action });
            } finally {
                setRevision((value) => value + 1);
            }
        }, action === 'delete' ? 'Photo deleted.' : `Photo is now ${action}.`);
    }

    function reportBulk(results: BulkResult[]) {
        setBulkResults(results.map((result) => {
            const photo = bulkPhotos.find(({ id }) => id === result.id);
            return { ...result, label: photo ? `${photoTitle(photo)} · ${photo.id.slice(0, 8)}` : result.id };
        }));
        setRevision((value) => value + 1);
    }

    function applyBulkMetadata(fields: { roll_id?: string | null; date_taken?: string | null }) {
        void mutate(async () => {
            const { results } = await jsonRequest<{ results: BulkResult[] }>('/api/admin/photos/bulk', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...fields, ids: bulkPhotos.map(({ id }) => id) }),
            });
            reportBulk(results);
        }, '');
    }

    function applyBulkPublication(action: BulkPublication) {
        if (action === 'publish' && !window.confirm(`Publish ${bulkPhotos.length} selected photos with their current visibility?`)) return;
        void mutate(async () => {
            const results = [];
            for (const { id } of bulkPhotos) {
                try {
                    const result = await writeJson(`${photoPath(id)}/publication`, 'POST', { action }) as Pick<BulkResult, 'outcome'>;
                    results.push({ id, outcome: result.outcome });
                } catch (error) {
                    results.push({ id, outcome: 'failed' as const, detail: error instanceof Error ? error.message : 'Try this photo again.' });
                }
            }
            reportBulk(results);
        }, '');
    }

    async function createBulkRoll(data: FormData) {
        let createdId: string | undefined;
        await mutate(async () => {
            const roll = { name: String(data.get('name')), camera_id: String(data.get('camera_id')), film_stock_id: String(data.get('film_stock_id')) };
            const { id } = await jsonRequest<{ id: string }>('/api/admin/catalog', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...roll, kind: 'roll' }),
            });
            createdId = id;
            setCatalog((current) => ({ ...current, rolls: [...current.rolls, { ...roll, id }] }));
        }, 'Roll added. Apply metadata to assign it.');
        return createdId;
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

    function manageCatalogItem(action: CatalogAction, event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const kind = action === 'delete-camera' ? 'camera' : 'roll';
        const reassign = action === 'reassign';
        if (!reassign) {
            const entry = form.querySelector<HTMLSelectElement>('select[name="id"]')?.selectedOptions[0]?.text;
            const message = kind === 'roll'
                ? `Delete "${entry}"? Its photos will become unassigned.`
                : `Delete "${entry}"?`;
            if (!window.confirm(message)) return;
        }
        void mutate(async () => {
            await writeJson('/api/admin/catalog', reassign ? 'PATCH' : 'DELETE', {
                kind, id: fields.get('id'), ...(reassign && { camera_id: fields.get('camera_id') }),
            });
            form.reset();
            setCatalogRevision((value) => value + 1);
            if (action === 'delete-roll') setRevision((value) => value + 1);
        }, { reassign: 'Roll camera updated.', 'delete-roll': 'Roll deleted.', 'delete-camera': 'Camera deleted.' }[action]);
    }

    return (
        <>
            <div className="feedback" aria-live="polite">
                {notice && <p role="status">{notice}</p>}
                {(error || listError || catalogError) && <p role="alert">{error || listError || catalogError}</p>}
                {bulkResults.length > 0 && <details className="bulk-report" open>
                    <summary>{(['updated', 'skipped', 'failed'] as const).map((outcome) =>
                        `${bulkResults.filter((item) => item.outcome === outcome).length} ${outcome}`).join(' · ')}</summary>
                    <ul>{bulkResults.map(({ id, outcome, label, detail }) =>
                        <li key={id}>{label} — {outcome}{detail && ` (${detail})`}</li>)}</ul>
                </details>}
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
                    {photos.length > 0 && <div className="actions bulk-selection">
                        <button type="button" disabled={busy} onClick={() => setChecked(photos.map(({ id }) => id))}>Select page</button>
                        {bulkPhotos.length > 0 && <button type="button" disabled={busy} onClick={() => setChecked([])}>Clear selection</button>}
                    </div>}
                    <ul className="photo-list">
                        {photos.map((photo) => (
                            <li key={photo.id}>
                                <input type="checkbox" aria-label={`Select ${photoTitle(photo)} ${photo.id.slice(0, 8)}`}
                                    disabled={busy} checked={checked.includes(photo.id)} onChange={({ target }) => {
                                        const isChecked = target.checked;
                                        setChecked((current) => isChecked ? [...current, photo.id] : current.filter((id) => id !== photo.id));
                                    }} />
                                <button type="button" aria-pressed={!bulkPhotos.length && selected?.id === photo.id} disabled={busy}
                                    onClick={() => { setSelection(photo.id); setChecked([]); }}>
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
                {bulkPhotos.length > 0 ? (
                    <BulkEditor count={bulkPhotos.length} catalog={catalog} busy={busy || !catalogReady}
                        apply={applyBulkMetadata} publish={applyBulkPublication} createRoll={createBulkRoll} />
                ) : selected && <PhotoEditor key={JSON.stringify([selected.id, selected.roll_id, selected.people, catalogReady])} photo={selected} catalog={catalog}
                    busy={busy || !catalogReady} onSave={savePhoto} onStorage={storageAction} allowPrivatePublication={allowPrivatePublication} />}
            </div>
            <CatalogEditor catalog={catalog} busy={busy} onCreate={createCatalogItem} onManage={manageCatalogItem} />
        </>
    );
}
