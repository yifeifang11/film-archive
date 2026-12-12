export async function jsonRequest<T>(url: string, options?: RequestInit): Promise<T> {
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

export function writeJson(url: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown) {
    return jsonRequest(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}
