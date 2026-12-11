# Phase 0 · Photography baseline and Clips implementation map

**For review before Phase 1** · 11 December 2026 · working tree at c252ca6

Read all of `prd-v2.md`. Sections 1–17 describe the expected baseline. Sections 18–22 govern the changes and gates below. This audit covers source and local tooling only. No implementation, builds, live requests, production inspection, resource changes or deployments. The only SQL executed was the existing migration chain in a disposable in-memory database.

## Decisions that affect sequencing

1. **Establish the V1 snapshot first.** HEAD ends at 0008. The working tree includes untracked `migrations/0009_photo_people.sql` and `prd-v2.md`, plus uncommitted photo admin, gallery, people, styling and documentation changes. The admin list and catalog already query people. A checkout without 0009 cannot support those queries or clip tags. Preserve these changes as a coherent V1 prerequisite, verify migration history per environment before rollout and reserve 0010 onward only after checking for intervening migrations. Do not reapply an existing production migration blindly.
2. **Reuse access checks, separate media rules.** The photo public-origin option, checksum identity, image-only responses and purge assumptions are unsuitable for Clips. Keep photo URLs, storage code and gallery contracts stable. Both clip origins must be inaccessible directly. A warmed cache must never authorize a request.
3. **Verify real footage before accepting Phase 2.** The supported reference is Canon LEGRIA HF R506 MP4, progressive CFR 1920×1080 at 50 fps, H.264 8-bit 4:2:0 limited BT.709 with AAC stereo 48 kHz. No MP4 found in this repository. This is the PRD profile, still awaiting a local representative recording for metadata, decode, sync and browser checks. No original needs to leave the owner's machine.

## Evidence and discrepancies

| Area | Working implementation and consequence |
|---|---|
| Runtime and routing | `astro.config.mjs` uses Cloudflare and React with Astro sessions off. Dynamic handlers opt out of prerendering. `src/pages/index.astro` sends public 301 to /rolls and admin 302 to /admin. `src/lib/gallery/photos.ts:isPublicWorker` relies on absence of ADMIN_HOSTNAME. Both builds share route source. Enforce boundaries inside each handler. |
| Photography | `src/pages/rolls/`, `components/rolls/` and `lib/gallery/` implement shuffled thumbnails, Matter.js canisters, keyboard/motion handling and ordered frame grids. `gallery/index.astro`, `photos/[id].astro`, filters, links and photos helpers cover 24+1 pagination, partial description matching, date/roll/camera/stock, indexed OKLab coverage ranking, palette, neighbors and return state. 24 agrees with FR-01 over §12's approximate 30. Roll grids and sitemap can enumerate all matches. Avoid copying that query shape for Clips. |
| People | Friend-only all-selected matching uses grouped photo_people IDs. Options require a published photo. `api/admin/photos/[id]/index.ts` collapses whitespace, requires a full name, applies NFKC and lowercase, then batches upsert and link replacement. `catalog.ts` supplies admin suggestions. Keep clip-only names out of photo facets and all signed-out markup. |
| Photo ingestion | `scripts/upload.ts` treats root files as public and private/ files as private, confirms, processes private first on push, hashes originals, generates quality-88 WebPs at 480/1200/2400 and uses `extract-palette.ts` for 256 px sampling. `scripts/ingest-client.ts` uses HTTPS bearer requests and conditional S3 writes to hardcoded photo buckets. `src/pages/api/admin/ingest.ts` uses timing-safe token comparison, checksum conflict handling, nonempty R2 HEADs and guarded draft/palette batch. It also permits registration without an action, depends on secret placement for Worker isolation and treats changed visibility as conflict. A 412 skips upload without proving byte equality. No clip path should inherit these shortcuts. Incomplete photo uploads can remain processing. |
| Friends | `src/middleware.ts`, `lib/friends/{password,session}.ts`, `pages/api/friends/{login,logout}.ts` implement server password verification, origin checks, seven-day secure HttpOnly SameSite=Lax host cookie and jose HS256 bound to hash and signing secret. Login rate limit is five attempts per 60 seconds per IP including successes. Admin environment disables friends. `ArchiveLayout.astro` applies private/no-store, noindex and suppresses friend canonical/share tags. Reuse locals.friend, including on range requests. |
| Admin | `pages/admin/index.astro` and `lib/admin/access.ts` check host and Access JWT issuer, audience, signature, expiration and identity claims. Owner restriction depends on external Access policy. Local bypass requires DEV, opt-in and loopback hostname. adminApi requires same-origin Origin on every non-GET, including HEAD. Add a narrowly tested read-only HEAD path for clip previews without weakening mutation checks. `lib/admin/input.ts` form validation needs a separate bounded binary poster reader. |
| Dashboard and API drift | `AdminDashboard.tsx` and `BulkEditor.tsx` use 24-row status pages and protected small/medium previews. §9.2 overstates bulk API coverage. `photos/bulk.ts` updates roll/date for up to 24. UI publication loops over individual endpoints. Catalog creates cameras, films and rolls, patches roll camera, deletes rolls/cameras and lists people. Camera delete checks only rolls. Cameras lack normalized uniqueness. Guard clip references and require explicit mapping on ambiguous matches. |
| Publication and moves | `photos/[id]/publication.ts` checks draft, private flag, three nonempty objects and guarded update. Unpublish returns to draft. Archive clears publication time. `lib/admin/{photo-storage,storage-operations}.ts` batches reservation and temporary archive, leases for 900 seconds, resumes same target, streams copies, verifies nonzero sizes, deletes source, purges then restores prior status or deletes. This revokes Worker access earlier than §7.4's listed order. Moving a published photo to private restores status without rechecking ALLOW_PRIVATE_PUBLICATION. Enforce the flag on all clip paths into published-private. |
| Delivery and cache | `lib/gallery/images.ts` optionally bypasses Worker checks via PUBLIC_PHOTOS_BASE_URL as §5 allows. `pages/media/[id]/[...key].ts` verifies public published exact key before named cache lookup, strips query, supports ETag/304 and sends 24h browser/30d edge policy. `private-media` checks friend, published private and exact key with private/no-store. Neither has explicit video range logic. Photo purge targets configured direct-domain URLs only, skips without that domain and ordinary unpublish changes D1 only. Worker cache entries can persist behind current authorization. §11's one-year static policy is unverified. |
| Sitemap and deployment | `pages/sitemap.xml.ts` checks revision before a day-long edge copy, returns no-store and includes /rolls, /gallery and public published photos and their rolls. `lib/gallery/seo.ts` and `public/robots.txt` use 7seconds.space while README links workers.dev. Confirm active hosts and purge coverage. `wrangler.jsonc` defines film-archive and env.admin film-archive-admin with repeated DB, PHOTOS_PUBLIC and PHOTOS_PRIVATE, admin workers.dev enabled, preview URLs off for admin and private publication enabled. No staging environment declared. README builds share dist and public deployment preserves variables. Verify actual domains, Access, secrets, origin isolation and cache rules separately. |

Paths abbreviated above are under src unless stated. No committed automated test suite or test script found. PRD production smoke checks, palette counts, backups, remote migration state and performance cannot be established from this checkout.

### Schema and local checks

0001 defines cameras, film_stocks, rolls, photos, photo_colors, FKs, unique checksum and lookup indexes. 0002 rebuilds the color check. 0003 adds one cascading storage operation per photo. 0004 adds roll_thumbnail. 0005 converts frame labels to text. 0006 indexes lightness. 0007 adds virtual missing/value/negative-length fields and the partial published roll/frame index (X first, longer equal numeric labels first, ID tie-break, missing last). 0008 adds singleton public_sitemap_revision and photo triggers. 0009 adds unique normalized people and cascading photo_people with reverse index.

Local Node 26.13.1 satisfies package minimum 22.23.4. Sharp 0.35.6 loads. FFmpeg and FFprobe 9.1, libx264 and AAC encoders, ExifTool 13.66 available. Empty SQLite replay passed integrity and foreign-key checks. This does not exercise populated D1, Worker bindings or browser behavior. Reproduce locally with

```sh
git status --short
node -v
node -p "require('sharp').versions.sharp"
ffmpeg -version
ffmpeg -hide_banner -encoders | grep -E 'libx264 | aac '
ffprobe -version
exiftool -ver
find . -iname '*.mp4'
python3 - <<'PY'
import glob, sqlite3
db = sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
for path in sorted(glob.glob('migrations/*.sql')):
    db.executescript(open(path).read())
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
PY
```

## Ordered implementation plan for review

Work one phase at a time. Each handoff records the diff, migrations, configuration, reproducible commands, results and limitations. Stop on failed gates until corrected or an exception is approved. Proposed tests use Node's test runner, isolated Wrangler D1/R2 and browser checks. No new runtime framework. Only Phase 1 proposes SQL migrations. All later phases use that schema. Paths below are proposed additions or targeted edits.

### 1 · Data and infrastructure · depends on 0

- First capture the V1 matrix below on disposable fixtures. Add `tests/fixtures/v1.sql`, `tests/v1.test.ts`, `tests/clips/schema.test.ts`. Compare fresh and populated upgrades through 0009 and after each addition. Keep photo tables, rows, indexes and triggers intact.
- `migrations/0010_clips.sql` adds clips with TEXT ID, nullable camera FK with delete restricted, description, source basename/hash/duration, raw recording time/zone/provenance, estimated and corrected local date/time with confirmation, separate source/output dimensions and rational rates, audio, encoding version, three keys/sizes/digests, poster offset, verification and lifecycle timestamps. Unique (source_checksum, selection_start_frame, duration_ms), nonnegative start, 7000 ms, checked visibility and five statuses. Require complete verified assets and confirmed date for published rows with explicit NULL checks. Add cascading clip_people and reverse index per §18.8.
- Index public and friend ordering separately on status, optionally visibility, then local date, normalized time and ID descending. Unknown time sorts last on its date. Use the same non-null sort expression for cursor and neighbor comparisons. Add camera/date and inbox indexes as query plans justify. `src/lib/clips/{types,queries,assets}.ts` separates public projections, friend tags and admin data. Update `src/pages/api/admin/catalog.ts` camera delete guard and conflict message with regression tests.
- `0011_clip_storage_operations.sql` records per-clip exclusive operation, phase, prior state, lease token/expiry, expected version, old/new keys and pending cleanup/purge. Keep record until cleanup finishes. `0012_clip_sitemap_revision.sql` adds clip insert/delete/update triggers to 0008's counter for public membership changes, including temporary revocation. No public URLs emitted until Phase 7.
- In `wrangler.jsonc` repeat PUBLIC_CLIPS and PRIVATE_CLIPS alongside existing bindings for both Workers. Use isolated local/staging resources first, no public origin endpoints. Update `src/env.d.ts`, regenerate `worker-configuration.d.ts`, document placeholders in `.env.ingest.example`. Scope clip S3 access to clip buckets, ingestion bearer to public Worker endpoint and purge authority to admin. Keep photo credentials unchanged.
- Gate on FK/cascade, uniqueness, invalid publication, camera conflicts, revision transitions, public/friend filtering, EXPLAIN QUERY PLAN for lists, neighbors and exact assets, both Worker builds and unchanged V1 results.

### 2 · Noninteractive processing · depends on 1

- Add `package.json` upload:clips, `scripts/upload-clips.ts`, `scripts/clips/{probe,encode,verify,manifest,client}.ts`, `src/pages/api/admin/clips/ingest.ts` and `src/lib/clips/ingest.ts`. Use existing Node crypto, child processes, Sharp and AWS SDK plus local binaries. Reuse HTTPS and token validation patterns, keep image-specific code isolated. No Worker transcoding.
- Accept explicit frame start and visibility. Preflight dependencies, hash original, read ExifTool and FFprobe, preserve raw values, add offset without assuming UTC, flag ambiguity and map only unique normalized camera matches. Send basename only. Reserve with public-Worker-only bearer and atomic unique conflict resolution. Return existing identity on retries regardless of settings or visibility. Never change curated state. Pin processing visibility and reserved version. Use conditional writes to clips/<id>/<version>/{full.mp4,preview.mp4,poster.webp}. Verify sizes and SHA-256 against reserved outputs, including conflicts, before guarded draft finalize. Persist checkpoints and clean only proven unreferenced versions.
- Encode independently from source, fast-start progressive BT.709 yuv420p H.264 slow CRF 28, 1080p50 and 360p25, AAC-LC stereo 128 kbps only on full when present. Source +3.5s poster via Sharp 640×360 WebP 85. Strip GPS/metadata. Reject unsupported profiles, short/truncated selections, padding and upscaling.
- `tests/clips/{processing,ingest}.test.ts` plus local Canon fixture. Verify original hash, exact 350/175 frames and 7s video, audio sync and priming with proposed ≤20 ms container/audio tolerance, silent source, boundary frames, midnight rollover, missing dates, overlapping selections with opposite visibility, concurrent duplicates, interrupted writes, failed finalize and safe retry. No incomplete drafts or publication.

### 3 · Visual selector · depends on 2

- `scripts/clips/selector/{server.ts,index.html,selector.js,selector.css}` calls Phase 2 logic via Node HTTP on loopback. Restrict resolved paths including symlinks to selected file/roots, use opaque file IDs, validate Host, Origin and local mutation token, keep credentials server-side. Local byte ranges support scrub/audio, 20 ms steps, fixed interval replay and start/end display.
- Persist editable multi-file queue and progress atomically outside served roots and version control. Include relative path, identity, start, duration, camera, timestamp and explicit visibility. Show dry-run summary before writes. Folder names supply hints only.
- `tests/clips/selector.test.ts` and browser checks cover restart, queue edit/removal, changed source, two intervals, traversal and cross-origin rejection, no secrets or original transfer, dry-run with zero cloud writes and exact CLI parity.

### 4 · Media and lifecycle · depends on 1–2, follows 3

- `src/pages/{clip-media,private-clip-media}/[id]/[...key].ts`, `src/pages/api/admin/clips/[id]/{preview,publication,visibility,index}.ts` (DELETE in index), `src/lib/clips/{media,ranges,publication,storage-operations}.ts`. Reuse Access and friend checks. Resolve admin HEAD handling in `lib/admin/access.ts` with GET-equivalent authorization. Allowlist variants and reject malformed IDs/keys before D1. One narrow primary-key read verifies current status, visibility and exact version before any cached, conditional or range response. Admin preview accepts validated variant only.
- Stream R2, support GET/HEAD, ETag/304 and If-Range, closed/open/suffix single ranges, 200/206 and deliberate 416 for invalid/multiple/unsatisfiable ranges with bytes */size. Verify MIME, lengths, Accept-Ranges, Content-Range and bodyless HEAD. Private, admin and denied responses stay uncached. Start ranges at origin. Cache only verified complete public GETs under versioned canonical keys after staging validation, up to 24h/30d. No shared partial cache or whole-file buffering.
- Publish by guarded draft update after confirmed date, three verified objects, visibility policy and no pending operation. Serialize moves, poster changes, unpublish, archive and deletion. Revoke public authorization transactionally before removal or privatization. Preserve unpublish assets for drafts. Copy and verify all target bytes before switching visibility and restoring permitted status. Retire obsolete copies, purge actual Worker media URLs and affected cached pages, retry pending work under renewed lease. Delete row last. Browser copies cannot be recalled.
- `tests/clips/{media,lifecycle}.test.ts` covers all roles × states × variants × methods, wrong keys/hosts, expired/logout, warm-cache revocation, exact byte slices, seek/replay, concurrent mutations, expired leases and failures after each copy, switch, delete and purge. Pass before enabling anonymous delivery.

### 5 · Protected editor · depends on 3–4

- Extend `src/components/admin/AdminDashboard.tsx` with isolated Clips section, `ClipsInbox.tsx`, `ClipEditor.tsx`, `PosterEditor.tsx`, `src/styles/admin.css`, `src/pages/api/admin/clips/index.ts` and `[id]/{index,poster}.ts` for list, PATCH and POST. Reuse catalog and extract tested people normalization into `src/lib/admin/people.ts`. Keep photo associations independent. Use bounded per-item publication/archive calls with individual results.
- Paginate by status/visibility, show protected previews, technical data and sizes, support corrections and optional fields. Use same-origin decoded full frame, canvas preview, WebP MIME check and clear unsupported error. Validate actual image structure, size, dimensions, timestamp, clip and version server-side. Generate new key, verify write, conditionally swap reference and offset, then retire/purge old poster. Preserve old reference on pre-commit failure.
- `tests/clips/admin.test.ts` and browser checks cover Access and CSRF, malformed uploads, seeking, stale edits, failed replacement, unchanged MP4 hashes, normalized cross-media tag reuse/removal, camera mapping and mixed bulk outcomes. Repeat photo editor and catalog tests.

### 6 · Archive and detail · depends on 4–5

- Add `src/pages/clips/{index,[id]}.astro`, `src/components/clips/ClipGrid.astro`, `src/lib/clips/{links,hover}.ts`, minimal scoped styling and navigation in `src/layouts/ArchiveLayout.astro`. Use existing Astro SSR and native video. Preserve / and /gallery.
- Query authorized rows before pagination (24+1), month headings by corrected local date, deterministic neighbors and validated return cursor. Reserve poster dimensions, lazy-load offscreen, render accessible links without restricted labels. Attach only one muted looping preview after intentional hover. Cancel stale loads on exit, hide, removal or navigation. Errors restore poster. Touch/keyboard navigate directly, reduced motion suppresses autoplay.
- Detail shows poster, date, optional time/camera/description and authorized tags only. Manual inline controls, preload none, sound when available, no automatic next. Use indistinguishable missing/denied responses. `tests/clips/archive.test.ts` and desktop/mobile network checks verify month boundaries, ties, corrections, return state, privacy across HTML/JSON/head, rapid hover races and zero unsolicited full downloads.

### 7 · Integration and release readiness · depends on 1–6

- Update `src/pages/sitemap.xml.ts`, `src/lib/clips/seo.ts`, layout metadata, crawler headers and privacy notice if needed. Include only published public clip details alongside existing URLs. Version sitemap cache namespace at cutover so an unchanged revision cannot reuse photo-only XML. Test warmed revision changes, public poster sharing and absence of friend/private/draft URLs and tags.
- `tests/clips/integration.test.ts`, `README.md` and `docs/clips-release.md` record §20 results, meaningful speech/audio accessibility review, keyboard/mobile compatibility, selector setup, retries, backups, costs, release and recovery. Compare equivalent cold/warm V1 and Clips sessions on staging. Record D1 rows read and query counts, Worker requests/CPU, R2 HEAD/GET/write counts, bytes and cache outcomes separately for grid, hover, detail, range, replay and transitions. Investigate scans, duplicate reads or unexpected downloads before sign-off.
- Verify isolated public/admin builds sequentially with `npm run build` and `CLOUDFLARE_ENV=admin npm run build`. Preserve each output separately. For local UI use `astro dev --background` and its status/logs/stop commands. Validate staging route boundaries, origin lockdown, purge and range behavior. Document D1 export and restore rehearsal, independent original and manifest backups and poster references.
- **Future owner-approved rollout only.** Review actual bindings, alternate URLs, Access and secrets. Back up first, provision private-origin buckets and scoped credentials, apply verified additive migrations, release compatible backend before navigation, verify access before sample publication. Roll back by removing navigation and disabling new routes or restoring compatible Worker artifacts. Preserve D1 additions, originals, manifests, objects and pending operations. No automatic down migrations.

## Photography regression gate

Run affected cases every phase and the full suite before release. Use synthetic public/private photos in every lifecycle state, shared and private-only people, mixed rolls, matching colors, tied dates, X/01/1/missing frames and missing objects. Record baseline failures separately.

- Check redirects, both Rolls views, mobile switcher, reduced motion, keyboard, thumbnail selection, frame ordering, responsive variants, neighbors and filtered return links. Check 24-item paging, combined search, OKLab threshold/ranking and all-selected people. Signed-out results, counts, facets and HTML must exclude restricted data.
- Verify incorrect passwords, throttling, valid/expired/rotated cookies, logout, private URL denial, public ETag/cache and revoked warmed URLs. Reject wrong host, missing Access, friend-only admin attempts and invalid mutation origins.
- Rehearse local photo dry-run, palette/variant generation, duplicate and interrupted ingestion against isolated resources, protected previews, catalog, optional tags, bulk edits, publish with missing variants, archive, both moves and deletion with retry. Never point fixture uploads at default production credentials.
- Compare photo rows, associations, URL sets and revision behavior before/after clip-only operations. Validate canonical/share metadata and unchanged photo privacy. Confirm clip-only catalog entries never expand gallery options.

**Scope boundary.** No mixed search, clip palettes, final design, 3D, streaming service, additional renditions, visitor accounts, cloud trimming, browser original uploads or §22 projects. Phase 1 remains pending review.
