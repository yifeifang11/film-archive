import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { clipIngest } from '../../../../lib/clips/ingest';

export const prerender = false;
export const POST: APIRoute = ({ request }) => clipIngest(request,env);
