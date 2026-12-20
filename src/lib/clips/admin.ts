import { clipLocalTime, validZone } from './city.ts';
import { AdminError } from '../admin/error.ts';
import { optionalDate, optionalText } from '../admin/input.ts';
import { peopleJson } from '../admin/people.ts';
import { validSegment } from './assets.ts';
import type { ClipAction } from './storage-operations.ts';
import type { ClipStatus, ClipVisibility } from './types.ts';

export type AdminClip = {
    id: string;
    status: ClipStatus;
    visibility: ClipVisibility;
    pending: ClipAction | 'poster' | null;
    description: string | null;
    city_label: string | null;
    city_timezone: string | null;
    city_auto_time: number;
    captured_date: string | null;
    captured_time: string | null;
    capture_date_confirmed: number;
    camera_id: string | null;
    people: string[];
    source_filename: string;
    source_make: string | null;
    source_model: string | null;
    source_recorded_at: string | null;
    source_timezone: string | null;
    timestamp_provenance: string;
    estimated_captured_at: string | null;
    source_duration_ms: number;
    selection_start_frame: number;
    source_width: number;
    source_height: number;
    source_fps_num: number;
    source_fps_den: number;
    width: number | null;
    height: number | null;
    fps_num: number | null;
    fps_den: number | null;
    has_audio: number | null;
    full_bytes: number | null;
    preview_bytes: number | null;
    poster_bytes: number | null;
    poster_timestamp_ms: number | null;
    poster_version: string | null;
    updated_at: string;
};
export type ClipPage = { clips: AdminClip[]; hasNext: boolean };

export function posterVersion(id: string, key: string) {
    return id + '.' + key.split('/')[2];
}

export async function listAdminClips(db: D1Database, params: URLSearchParams): Promise<ClipPage> {
    const status = params.get('status') ?? 'draft';
    const visibility = params.get('visibility') ?? 'all';
    const page = Number(params.get('page') ?? 1);
    if (!['draft','published','archived','failed','processing'].includes(status)
        || !['all','public','private'].includes(visibility)
        || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
        throw new AdminError(400,'Invalid clip filters.');
    }
    type Row = Omit<AdminClip,'people'|'poster_version'> & { people_json: string; poster_key: string | null };
    // Keep interrupted operations in the inbox where they started.
    const { results } = await db.prepare(`
        WITH inbox AS (
            SELECT id,uploaded_at,status,visibility,NULL AS pending FROM clips
            WHERE status=? AND (?='all' OR visibility=?)
                AND NOT EXISTS (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id)
            UNION ALL
            SELECT clip_id,uploaded_at,prior_status,prior_visibility,target
            FROM clip_storage_operations JOIN clips ON clips.id=clip_id
            WHERE prior_status=? AND (?='all' OR prior_visibility=?)
            ORDER BY uploaded_at DESC,id DESC LIMIT 25 OFFSET ?
        )
        SELECT c.id, i.status, i.visibility, i.pending, city_label, city_timezone, city_auto_time, description, captured_date, captured_time, capture_date_confirmed, camera_id,
            source_filename, source_make, source_model, source_recorded_at, source_timezone, timestamp_provenance,
            estimated_captured_at, source_duration_ms, selection_start_frame, source_width, source_height,
            source_fps_num, source_fps_den, width, height, fps_num, fps_den, has_audio,
            full_bytes, preview_bytes, poster_bytes, poster_timestamp_ms, poster_key, updated_at,
            (SELECT json_group_array(full_name ORDER BY normalized_name) FROM clip_people
                JOIN people ON people.id=person_id WHERE clip_id=c.id) AS people_json
        FROM inbox i JOIN clips c ON c.id=i.id ORDER BY i.uploaded_at DESC,c.id DESC
    `).bind(status,visibility,visibility,status,visibility,visibility,(page-1)*24).all<Row>();
    return {
        hasNext: results.length > 24,
        clips: results.slice(0,24).map(({people_json,poster_key,...clip}) => ({
            ...clip, people: JSON.parse(people_json), poster_version:poster_key ? posterVersion(clip.id,poster_key) : null,
        })),
    };
}

export async function editClip(db: D1Database, id: string, body: Record<string,unknown>) {
    if (!validSegment(id)) throw new AdminError(404,'Clip not found.');
    const fields = ['city','description','captured_date','captured_time','camera_id','capture_date_confirmed','people','updated_at'];
    if (Object.keys(body).some(key => !fields.includes(key)) || !fields.some(key => key !== 'updated_at' && key in body)) {
        throw new AdminError(400,'Choose editable clip metadata.');
    }
    const row = await db.prepare(`SELECT description,captured_date,captured_time,capture_date_confirmed,
        camera_id,status,updated_at,city_label,city_timezone,city_auto_time,source_recorded_at,
        source_timezone,selection_start_frame,source_fps_num,source_fps_den,estimated_captured_at FROM clips WHERE id=?`).bind(id).first<AdminClip>();
    if (!row) throw new AdminError(404,'Clip not found.');
    if ('updated_at' in body && body.updated_at !== row.updated_at) throw new AdminError(409,'Clip changed. Refresh and retry.');
    const description = 'description' in body ? optionalText(body.description,'Description',4000) : row.description;
    let date = 'captured_date' in body ? optionalDate(body.captured_date,'Capture date') : row.captured_date;
    let time = 'captured_time' in body ? optionalText(body.captured_time,'Capture time',8) : row.captured_time;
    let label = row.city_label, zone = row.city_timezone;
    let auto = Boolean(row.city_auto_time);
    if ('city' in body) {
        if (body.city === null) {
            label = zone = null;
            auto = false;
        } else {
            const city = body.city as Record<string,unknown>;
            label = optionalText(city.label,'City',300);
            zone = optionalText(city.zone,'Time zone',80);
            if (!label || !zone || !validZone(zone) || typeof city.auto !== 'boolean') {
                throw new AdminError(400,'Choose a city and time setting.');
            }
            auto = city.auto;
        }
        const calculated = auto && zone ? clipLocalTime(row,zone)
            : body.city === null && row.city_label && !('captured_date' in body || 'captured_time' in body)
                ? row.estimated_captured_at : null;
        if (auto && !calculated) throw new AdminError(400,'Check the camera clock and enter the local time manually.');
        if (calculated) {
            const day = calculated.slice(0,10), clock = calculated.slice(11,19);
            if (auto && (('captured_date' in body && date !== day) ||
                ('captured_time' in body && (time?.length === 5 ? time + ':00' : time) !== clock))) {
                throw new AdminError(409,'Local time differs from the preview. Check the city or use manual time.');
            }
            date = day;
            time = clock;
        }
    } else if (date !== row.captured_date || time !== row.captured_time) auto = false;
    const camera = 'camera_id' in body ? optionalText(body.camera_id,'Camera',120) : row.camera_id;
    if (time && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) throw new AdminError(400,'Invalid capture time.');
    if (camera && !await db.prepare('SELECT id FROM cameras WHERE id=?').bind(camera).first()) {
        throw new AdminError(400,'Select an existing camera.');
    }
    if ('capture_date_confirmed' in body && typeof body.capture_date_confirmed !== 'boolean') {
        throw new AdminError(400,'Invalid date confirmation.');
    }
    const confirmed = body.capture_date_confirmed ?? (date === row.captured_date && Boolean(row.capture_date_confirmed));
    if ((confirmed && !date) || (row.status === 'published' && !confirmed)) {
        throw new AdminError(400,'A confirmed capture date is required.');
    }
    const guard = `id=? AND updated_at=? AND status=? AND status IN ('draft','published','archived')
        AND NOT EXISTS (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id)`;
    const args = [id,row.updated_at,row.status];
    const statements = [];
    if ('people' in body) {
        const names = peopleJson(body.people,'clip');
        const exists = `EXISTS (SELECT 1 FROM clips WHERE ${guard})`;
        statements.push(
            db.prepare(`INSERT INTO people (id,full_name,normalized_name)
                SELECT value->>'id',value->>'name',value->>'normalized' FROM json_each(?)
                WHERE ${exists} ON CONFLICT(normalized_name) DO NOTHING`).bind(names,...args),
            db.prepare(`DELETE FROM clip_people WHERE clip_id=? AND ${exists}`).bind(id,...args),
            db.prepare(`INSERT INTO clip_people (clip_id,person_id)
                SELECT ?,people.id FROM json_each(?) JOIN people ON normalized_name=value->>'normalized'
                WHERE ${exists}`).bind(id,names,...args),
        );
    }
    statements.push(db.prepare(`UPDATE clips SET city_label=?,city_timezone=?,city_auto_time=?,description=?,captured_date=?,captured_time=?,
        capture_date_confirmed=?,camera_id=?,updated_at=strftime('%Y-%m-%d %H:%M:%f','now')
        WHERE ${guard} RETURNING id`).bind(label,zone,+auto,description,date,time?.length === 5 ? time + ':00' : time,
            confirmed ? 1 : 0,camera,...args));
    const results = await db.batch(statements);
    if (!results.at(-1)?.results.length) throw new AdminError(409,'Clip changed or unavailable. Refresh and retry.');
    return { id };
}
