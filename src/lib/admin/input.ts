import { AdminError } from './error.ts';

export async function readAdminForm(request: Request) {
    if (request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        throw new AdminError(415, 'Expected application/json.');
    }
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new AdminError(400, 'Expected a JSON object.');
    }
    return body as Record<string, unknown>;
}

export function optionalText(value: unknown, label: string, maxLength: number) {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string' || value.trim().length > maxLength) {
        throw new AdminError(400, `${label} must be text up to ${maxLength} characters.`);
    }
    return value.trim() || null;
}

export function requiredText(value: unknown, label: string, maxLength = 120) {
    const result = optionalText(value, label, maxLength);
    if (result === null) throw new AdminError(400, `${label} is required.`);
    return result;
}

export function integer(value: unknown, label: string, min: number) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
        throw new AdminError(400, `${label} must be a whole number of at least ${min}.`);
    }
    return value;
}

export function optionalDate(value: unknown, label: string) {
    const date = optionalText(value, label, 10);
    if (date === null) return null;
    const time = new Date(date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(time.getTime())
        || date !== time.toISOString().slice(0, 10)) {
        throw new AdminError(400, `${label} must be a valid date.`);
    }
    return date;
}
