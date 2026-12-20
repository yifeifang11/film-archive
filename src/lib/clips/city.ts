export type City = { label: string; zone: string };
type Recording = {
    source_recorded_at: string | null;
    source_timezone: string | null;
    selection_start_frame: number;
    source_fps_num: number;
    source_fps_den: number;
};

function wallTime(ms: number, timeZone: string) {
    const formatter = new Intl.DateTimeFormat('sv-SE', {
        timeZone, year:'numeric', month:'2-digit', day:'2-digit',
        hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
    });
    const fields = Object.fromEntries(formatter.formatToParts(ms).map(part => [part.type,part.value]));
    return fields.year + '-' + fields.month + '-' + fields.day + 'T' + fields.hour + ':' + fields.minute + ':' + fields.second;
}

export function validZone(zone: string) {
    try {
        return /^[A-Za-z]+\/[A-Za-z_+\d/-]+$/.test(zone) && !!new Intl.DateTimeFormat('en',{timeZone:zone});
    } catch { return false; }
}

export function clipLocalTime(clip: Recording, zone: string) {
    const raw = clip.source_recorded_at?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/);
    if (!raw) return null;
    const local = raw[1] + '-' + raw[2] + '-' + raw[3] + 'T' + raw[4];
    const nominal = Date.parse(local + 'Z');
    if (!Number.isFinite(nominal) || new Date(nominal).toISOString().slice(0,19) !== local) return null;

    // Modern Paris clocks have one or two hours of offset. Reject gaps and
    // use a recorded offset to disambiguate the repeated hour in autumn.
    const candidates = [1,2].map(hours => nominal - hours * 3600000)
        .filter(ms => wallTime(ms,'Europe/Paris') === local);
    const start = candidates.length === 1 ? candidates[0] :
        candidates.find(ms => ms === Date.parse(local + clip.source_timezone));
    if (start === undefined) return null;
    const elapsed = Math.round(clip.selection_start_frame * 1000 * clip.source_fps_den / clip.source_fps_num);
    return wallTime(start + elapsed,zone);
}
