import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Catalog } from '../../lib/admin/types';

export type BulkPublication = 'publish' | 'unpublish' | 'archive';

export default function BulkEditor({ count, catalog, busy, apply, publish, createRoll }: {
    count: number;
    catalog: Catalog;
    busy: boolean;
    apply: (fields: { roll_id?: string | null; date_taken?: string | null }) => void;
    publish: (action: BulkPublication) => void;
    createRoll: (fields: FormData) => Promise<string | undefined>;
}) {
    const [roll, setRoll] = useState('');
    const [setDate, setSetDate] = useState(false);

    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        apply({
            ...(roll && { roll_id: roll === 'unassigned' ? null : roll }),
            ...(setDate && { date_taken: String(fields.get('date_taken') || '') || null }),
        });
    }

    async function addRoll(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const id = await createRoll(new FormData(form));
        if (id) {
            setRoll(id);
            form.reset();
        }
    }

    return (
        <section className="photo-editor editor-body" aria-label="Bulk edit">
            <h2>{count} {count === 1 ? 'photo' : 'photos'} selected</h2>
            <form className="metadata-form" onSubmit={save}>
                <fieldset disabled={busy}>
                    <legend>Shared metadata</legend>
                    <div className="select-field">
                        <label htmlFor="bulk-roll">Assign to roll</label>
                        <select id="bulk-roll" value={roll} onChange={(event) => setRoll(event.target.value)}>
                            <option value="">Keep current rolls</option>
                            <option value="unassigned">Remove roll assignments</option>
                            {catalog.rolls.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                        </select>
                    </div>
                    <label className="checkbox-row">
                        <input type="checkbox" checked={setDate} onChange={(event) => setSetDate(event.target.checked)} />
                        Change capture date
                    </label>
                    {setDate && <label>Capture date<input type="date" name="date_taken" /></label>}
                    {setDate && <p className="hint">Leave the date blank to clear it.</p>}
                    <div className="actions">
                        <button className="primary" disabled={!roll && !setDate}>Apply metadata</button>
                    </div>
                </fieldset>
            </form>
            <details className="admin-action-group">
                <summary>Create a roll</summary>
                <form onSubmit={addRoll}>
                    <fieldset disabled={busy || !catalog.cameras.length || !catalog.filmStocks.length}>
                        <label>Roll name<input name="name" maxLength={120} required /></label>
                        <label>Camera<select name="camera_id" required defaultValue="">
                            <option value="" disabled>Select a camera</option>
                            {catalog.cameras.map(({ id, manufacturer, model }) => <option key={id} value={id}>{manufacturer} {model}</option>)}
                        </select></label>
                        <label>Film stock<select name="film_stock_id" required defaultValue="">
                            <option value="" disabled>Select a film stock</option>
                            {catalog.filmStocks.map(({ id, manufacturer, name }) => <option key={id} value={id}>{manufacturer} {name}</option>)}
                        </select></label>
                        <div className="actions"><button>Create roll</button></div>
                    </fieldset>
                </form>
                {(!catalog.cameras.length || !catalog.filmStocks.length) && <p className="hint">Add a camera and film stock in the catalog first.</p>}
            </details>
            <div className="admin-action-group actions">
                <button type="button" disabled={busy} onClick={() => publish('publish')}>Publish selected</button>
                <button type="button" disabled={busy} onClick={() => publish('unpublish')}>Move selected to drafts</button>
                <button type="button" disabled={busy} onClick={() => publish('archive')}>Archive selected</button>
            </div>
        </section>
    );
}
