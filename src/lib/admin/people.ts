import { AdminError } from './error.ts';
import { optionalText } from './input.ts';

export function peopleJson(values: unknown, kind: 'photo' | 'clip') {
    if (!Array.isArray(values) || values.length > 100) {
        throw new AdminError(400, `Provide up to 100 people per ${kind}.`);
    }
    const people = new Map<string, { id: string; name: string; normalized: string }>();
    for (const value of values) {
        const name = optionalText(value, 'Full name', 160)?.replace(/\s+/g, ' ');
        if (!name?.includes(' ')) throw new AdminError(400, 'Enter a first and last name for each person.');
        const normalized = name.normalize('NFKC').toLowerCase();
        people.set(normalized, { id: crypto.randomUUID(), name, normalized });
    }
    return JSON.stringify([...people.values()]);
}
