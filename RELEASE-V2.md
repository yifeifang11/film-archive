# Clips release checklist

Local integration is complete. Staging and production are separate approval steps. Use `wrangler.staging.jsonc` explicitly for staging. The default `wrangler.jsonc` points at live resources.

## Local evidence

Run `npm test`, then `npm run test:clip-worker`. Build admin with `CLOUDFLARE_ENV=admin npm run build`. Each build replaces `dist/` and the Wrangler deployment pointer. Always rebuild for the intended target and inspect the generated Worker name, host and bindings before any deployment. Wrangler warns about the public rate limiter on the admin build. Friend login is disabled on the admin host and requires the limiter on public.

The built Worker test uses disposable Miniflare databases, buckets, Access keys and a simulated purge endpoint. Its test entry measures D1 rows through query metadata and counts R2 GET calls. Each line below represents one explicit Worker request with a single public clip, one published public photo, one private photo and one draft photo.

| Request | D1 queries | Rows read | R2 GETs |
|---|---:|---:|---:|
| V1 gallery HTML | 2 | 7 | 0 |
| V1 photo detail HTML | 4 | 10 | 0 |
| Clips first page HTML | 1 | 1 | 0 |
| Poster | 1 | 1 | 1 |
| Hover preview | 1 | 1 | 1 |
| Clip detail HTML | 3 | 4 | 0 |
| Playback range | 1 | 1 | 1 |
| Replay range | 1 | 1 | 1 |

A grid request plus one poster, hover, detail, range and replay used six Worker requests, eight D1 queries, nine rows and four R2 GETs. Each media request matched the V1 image authorization baseline of one row. Video adds requests for preview and playback. These are cold media reads with synthetic bytes. Browser range counts, cache hits, additional pages, friend data and larger collections will change totals. Six existing local verified manifests totaled 15,199,336 derivative bytes, excluding originals. No new encode was needed.

## Prepare isolated staging

The staging configuration consumes the Astro output from `npm run build`. Use `--config wrangler.staging.jsonc --env=""` for `film-archive-staging` and `--config wrangler.staging.jsonc --env admin` for `film-archive-admin-staging`. Both share D1 `film-archive-staging` and four dedicated buckets. Use the explicit staging config for D1 commands too. Check the binding summary with `wrangler deploy --dry-run` and the corresponding flags before deployment.

Staging disables workers.dev and preview URLs. Keep the two custom domains `staging.7seconds.space` and `admin-staging.7seconds.space` behind separate owner-only Access applications. Verify both redirect anonymous requests to Access. For admin secrets, use `--config wrangler.staging.jsonc --env admin` alone. Adding `--name` can append an extra environment suffix and target the wrong Worker. Keep staging secrets out of Git. The normal uploader reads production settings from `.env.ingest`, so do not use its default push command for staging.

For clip staging, install `cloudflared` and place the clip settings from `.env.ingest.example` plus `R2_ACCOUNT_ID` in the owner-only ignored file `.wrangler/staging/ingest.env`. Use only the staging token and staging clip credentials. The noninteractive uploader requires the exact staging endpoint and bucket names. It sends the Cloudflare Access session only to that endpoint, keeps the ingestion bearer token separate and uses `staging.json` for checkpoints.

```sh
cloudflared access login --quiet https://staging.7seconds.space
npm run upload:clips -- --dry-run --select 0:private /path/to/approved-test.mp4
npm run upload:clips -- --push --staging --select 0:private /path/to/approved-test.mp4
```

The selector has no staging mode. Its local and production destinations are unchanged.

1. Use separate staging hostnames, Access application, rate limiter, D1, four buckets and secrets. Check both Worker configurations for live IDs before using them. Share staging bindings across the two staging Workers. Block indexing and public access to staging. Use sanitized V1 fixtures and disposable clips.
2. Keep `PHOTOS_PUBLIC` and `PHOTOS_PRIVATE` separate from `PUBLIC_CLIPS` and `PRIVATE_CLIPS`. Disable r2.dev and custom domains on both clip buckets. Verify direct access fails even for intended public drafts.
3. Public needs `FRIEND_PASSWORD_HASH`, `SESSION_SECRET`, `FRIEND_LOGIN_LIMIT` and a separate `CLIP_INGEST_TOKEN`. Preserve the existing photo ingestion setup. Configure the uploader with the staging public ingestion URL and clip-only S3 credentials as listed in `.env.ingest.example`. Keep S3 secrets off both Workers.
4. Admin needs `ADMIN_HOSTNAME`, Access email policy, `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD`. Never set `ADMIN_LOCAL_DEV` on deployed Workers. Verify friend authentication before enabling `ALLOW_PRIVATE_PUBLICATION`. The checked-in admin config currently enables it.
5. Leave clip edge caching disabled by default. Bypass automatic CDN caching on dynamic pages and media. To test explicit caching, use the identical staging `CLIP_CACHE_ORIGIN` on both Workers and staging zone ID and purge token on admin only. See [cache configuration](README.md#clips--phases-17). Keep production caching off until real purge and range behavior passes.

## Rehearse migration and release

- Record both deployed Worker version IDs, routes, bindings, secret references and current migration list. Pause ingestion and admin writes. Resolve pending storage operations first. Keep a private, dated D1 export, check it restores to an isolated database and compare record counts, associations and asset keys. Preserve originals, manifests and recoverable copies of referenced objects. A D1 export contains no bucket bytes.
- On the approved target only, verify the account and database ID. Use the target-specific Wrangler config for each command below. Keep exports outside the repository.

```sh
npx wrangler d1 migrations list "$DB_NAME" --remote --config "$CONFIG"
npx wrangler d1 export "$DB_NAME" --remote --config "$CONFIG" --output "$BACKUP_FILE"
# After backup restore verification and review of every pending migration
npx wrangler d1 migrations apply "$DB_NAME" --remote --config "$CONFIG"
```

- Confirm V1 through 0009 before upgrading. Apply 0010 clips, 0011 storage operations, 0012 sitemap triggers and 0013 source metadata in order. Check existing photo counts, tags, palettes, roll order and sitemap revision. No Phase 7 migration is needed.
- Deploy the compatible admin build behind Access first with writes paused. Verify public and admin builds on isolated routes before switching public traffic. The public build includes the Clips link. Keep all samples unpublished until authorization checks pass. Verify canonical URLs use the intended public host (currently `https://7seconds.space`).
- Repeat the checklist below on staging. Record actual Worker requests and CPU, D1 rows, R2 reads/writes, stored bytes, cache behavior and browser transfer sizes. Review results and obtain owner approval before any production changes. Repeat backup and build checks against production, then use read-only smoke checks before resuming writes.

## Smoke checks

- Reject unauthorized admin, wrong origin and invalid ingestion credentials. Import disposable public and private drafts. Confirm anonymous and friend requests cannot fetch draft detail, poster, preview or full video. Check Access-protected preview, date confirmation, people, poster replacement and publication.
- Check signed-out and friend grids, filters, pagination, previous/next, sharing image and sitemap after each visibility change. Look for leaked names, filenames and private URLs. Check logout and expiry against fresh network requests for all variants.
- Inspect desktop and mobile network activity. Grid loads posters only. Intentional hover requests one silent preview. Escape, pointer exit and reduced motion stop it. Touch and keyboard open detail. Check manual sound, seeking, replay, fullscreen and inline playback including mobile Safari. Review meaningful speech and audio descriptions before publishing.
- Warm a public GET. Check HEAD, conditional, suffix, open-ended, invalid and multiple ranges. Verify 206 bytes and 416 responses. After revocation, check fresh requests including alternate hosts and cached URLs. Previously downloaded bytes can remain on clients.
- On disposable staging records only, exercise moves both ways, interrupted cleanup, unpublish, archive and delete. Verify checksums, object counts, pending operations and unaffected photo records. Retry the same operation after resolving errors.
- Check both Rolls views, roll detail, photo detail, color and people searches, public/private photos, admin and sitemap. Rehearse V1 photo ingestion with a disposable staging scan and photo-only credentials.

## Rollback

Pause writes and ingestion. If privacy is in doubt, block affected routes immediately and purge public URLs. Restore the recorded compatible Worker versions and bindings, public first to remove navigation, then admin. Keep D1 additions, all originals, clip rows and bucket objects. Verify V1 access and confirm clip routes are unavailable. Preserve pending operations for recovery with a compatible build. Never clear leases or drop tables to unblock a release. Investigate missing data against the isolated restored backup and reconcile later writes before any separately approved restoration.
