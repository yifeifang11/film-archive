# Film Archive

[7 seconds](https://film-archive.yifeifang.workers.dev) is a personal film photography archive. The public site and the Cloudflare Access-protected admin dashboard run on separate Astro Workers. They share D1 for photo metadata and palettes, with separate public and private R2 buckets for image variants.

## Local development

Use Node.js 22.23.4 or later. Run these commands from the repository root.

```sh
npm ci
npx wrangler d1 migrations apply film-archive --local
npm run astro -- dev --background
```

| Command | Purpose |
|---|---|
| `npm run astro -- dev status` | Show the dev server status and URL |
| `npm run astro -- dev logs` | Read dev server logs |
| `npm run astro -- dev stop` | Stop the background server |
| `npm run build` | Build the public Worker into `dist/` |
| `CLOUDFLARE_ENV=admin npm run build` | Build the admin Worker into `dist/` |

The dev server uses local D1 and R2. Apply pending local migrations when switching to code that expects new columns or indexes. See [the PRD](prd.md) for product requirements, route and schema details, and verification criteria.

## Clips · Phases 1–2

The [V2 requirements](prd-v2.md) describe the planned Clips workflow. The noninteractive uploader creates drafts only. Playback, publication and the visual selector are later phases.

Run `npm test` to replay fresh and populated upgrades in disposable local Wrangler databases, check authorization and query plans, and verify bucket isolation on both Workers. The tests use loopback with persistence and remote bindings disabled. They do not migrate your development database. Apply local migrations as above before using the updated admin catalog.

- `0010_clips.sql` follows the V1 people migration. It uses a source SHA-256, integer frame offset and 7000 ms duration for identity. Capture fields use local YYYY-MM-DD and optional HH:MM:SS. Unknown times sort last on the same date. The source timestamp and estimated capture value remain separate from corrections.
- `0011_clip_storage_operations.sql` tracks one operation per clip. Finish cleanup before deleting the operation and then the clip.
- `0012_clip_sitemap_revision.sql` advances the existing counter on public membership changes. Sitemap URLs remain photography-only during this phase.

Both Worker configurations bind `PUBLIC_CLIPS` to `film-archive-clips-public` and `PRIVATE_CLIPS` to `film-archive-clips-private`. These are local emulations during development. Before any remote rollout, provision isolated staging resources first. Disable r2.dev and custom domains on **both** buckets. Restrict uploader S3 credentials to the clip buckets. Reserve CLIP_INGEST_TOKEN for the public Worker's restricted endpoint and local uploader only. Keep credentials out of browser code, source control and the admin Worker. No clip credentials are needed to run the tests.

### Local clip processing

Migration `0013_clip_source_metadata.sql` retains reported make, model and source audio independently of any camera mapping. Apply through 0013 locally before using the endpoint. Install FFmpeg with libx264 and AAC, FFprobe and ExifTool on PATH. Sharp and the S3 client come from `npm ci`.

Pass one source MP4 and one or more zero-based start frames. Each selection requires its own visibility. At 50 fps each frame is 20 ms. The end is always 350 frames later. Omitting the mode runs a dry run.

```sh
npm run upload:clips -- --dry-run --select 51:private --select 250:public /path/to/source.MP4
npm run upload:clips -- --process --select 51:private --select 250:public /path/to/source.MP4
CLIP_TEST_SOURCE=/path/to/source.MP4 npm test
```

The optional integration tests need a representative Canon source longer than nine seconds, use disposable local storage and verify that the original hash remains unchanged. Without CLIP_TEST_SOURCE the media tests are skipped. The CLI checks the Canon profile (1920×1080 progressive SDR BT.709 limited-range H.264, CFR 50, optional stereo AAC-LC 48 kHz). It reads the camera clock without host timezone conversion. The estimated local date always needs confirmation before publication.

`--process` writes only to the ignored `.clip-work/<source SHA-256>/<frame>/canon-50-v1/` directory. Keep this private and back up the manifests and originals independently. The verified manifest points to the generated full MP4, silent preview and WebP poster. Videos come directly from the source with 350 and 175 frames respectively. Audio and container timing may differ by up to 20 ms. Set CLIP_MAX_ASSET_BYTES in the shell to change the default 128 MiB per-file operational guard after reviewing outliers.

### Restricted draft ingestion

Only `--push` enables remote writes. Review the dry run first. Configure a dedicated HTTPS endpoint ending in `/api/admin/clips/ingest` on the public Worker, its separate CLIP_INGEST_TOKEN secret, R2_ACCOUNT_ID, clip-only S3 credentials and matching environment-specific clip bucket names using the blank fields in `.env.ingest.example`. Store local values in ignored `.env.ingest`. Never use the photograph buckets. Verify the destination and keep both clip origins closed before pushing.

Retry the same command after interruption. Reservation uses the original hash and frame, so a completed selection is skipped even after curation. In-progress selections require their original visibility. Each reservation owns three versioned keys before upload. Conditional writes preserve existing bytes. Finalization checks all sizes, MIME types and SHA-256 values before advancing to draft. A mismatch leaves the row processing. Restore the original verified files and retry. Investigate persistent conflicts against the reserved keys before cleanup. Do not delete objects referenced by a clip or a pending operation. The uploader never publishes or deletes remote assets.

## Deployment

Apply pending D1 migrations before deploying code that depends on them. Build and deploy each Worker in sequence because both builds use the same output directory.

```sh
npx wrangler d1 migrations list film-archive --remote
npx wrangler d1 migrations apply film-archive --remote
npm run build && npx wrangler deploy --keep-vars
```

Deploy the admin build separately when its code or configuration changes. After a public deploy, check the Rolls views, a photo detail page, and gallery search.

## Photo ingestion

Copy `.env.ingest.example` to `.env.ingest` and fill in the R2 account ID and scoped
S3 credentials. Set `INGEST_TOKEN` to the same value configured on the deployed Worker
with `npx wrangler secret put INGEST_TOKEN`. Git ignores `.env.ingest`.

Put public scans directly in the roll folder and private scans in its `private/`
subfolder. Review the visibility assignments before confirming a cloud upload.

```sh
npm run upload -- --dry-run "/path/to/Roll 001"
npm run upload -- --push "/path/to/Roll 001"
```

Running without either flag generates WebPs and palettes in a local temporary
directory. The dry run only lists scans and their visibility. A cloud upload creates
drafts and skips identical scans already registered with the same visibility. Rerun
the same command after fixing a reported failure to resume unfinished uploads.

Sharp auto-orients the scans and produces WebP variants up to 480, 1,200, and
2,400 px wide at quality 88. Palette extraction uses a sample up to 256 px on
the longest side and retains up to six colors with coverage and OKLab coordinates.
The 256 px palette backfill was applied in local and production D1. A future
palette-only refresh can use each photo’s existing large WebP and replace its
`photo_colors` rows after a dry-run and backup. Regular uploads skip registered
scans, so rerunning the uploader will leave their existing palettes in place.

## Admin dashboard

Enable Cloudflare Access for the `film-archive-admin` Worker and allow your email
address. In that Worker's **Settings → Variables and Secrets**, add these as
secrets so they persist across Wrangler deployments:

- `CF_ACCESS_TEAM_DOMAIN` is the full team URL, such as
  `https://your-team.cloudflareaccess.com`.
- `CF_ACCESS_AUD` is the admin Access application's Audience tag.

```sh
CLOUDFLARE_ENV=admin npm run build && npx wrangler deploy
```

Open `https://film-archive-admin.yifeifang.workers.dev/admin`. Create a camera and
film stock before creating a roll, then assign draft photos to that roll. The
dashboard supports private previews, catalog management, roll thumbnail
selection, and publishing, unpublishing, or archiving photos.

To tag a photo, enter a first and last name in the optional **People** field.
Choose an existing suggestion or enter a new name, select **Add person**, and
save the photo. You can remove individual tags in the same editor.

Run a fresh `npm run build` before deploying the public Worker. The public build
serves the archive and CLI ingestion.

To preview the admin dashboard locally, add `ADMIN_LOCAL_DEV=true` to the ignored
`.dev.vars` file and start Astro on loopback. Restart any running dev server
after changing `.dev.vars`.

```sh
npx wrangler d1 migrations apply film-archive --local
npm run astro -- dev --host 127.0.0.1 --background
npm run astro -- dev status
```

Visit `http://127.0.0.1:4321/admin` (or use the port reported by Astro). Local
development uses the emulated D1 and R2 resources. Cloudflare Access is still
required on the deployed dashboard.

Select inbox checkboxes to edit shared metadata or change publication status
for up to one page at a time. Visibility changes and deletion are single-photo
actions. An interrupted storage action hides the photo while it is pending;
use its **Retry** button to finish it.

If you enable a direct public image domain, set the same
`PUBLIC_PHOTOS_BASE_URL` on the admin Worker, along with
`PUBLIC_PHOTOS_ZONE_ID` and the secret `PUBLIC_PHOTOS_PURGE_TOKEN` with
cache-purge permission for that zone. This allows moves to private and
deletions to purge public image URLs after removing the public copies. The
`workers.dev` image route checks publication and visibility before serving
any cached response.

## Public gallery

The public homepage redirects to `/rolls`. The Rolls index has a Gallery view
with shuffled thumbnail stacks and a Canister view with draggable canisters
and roll previews. Reduced motion disables the shuffle and canister physics.
The view switcher is fixed above the footer area on desktop and sticks near
the bottom on mobile until it reaches the footer. Individual roll pages show
published frames in frame order. Photo pages show metadata, clickable palette
swatches, and previous and next links that retain the browsing context.

`/gallery` is the paginated archive search. Public roll and photo pages include
canonical and sharing metadata. `/sitemap.xml` lists public URLs and uses a
D1 revision to invalidate cached results as publication changes. The footer
links to `/privacy`.
While the site uses `workers.dev`, the Worker checks each image request against
D1 before serving an R2 variant. Successful image responses have a one-day
browser cache and use a 30-day Worker edge cache where available.

For direct CDN delivery, attach a custom domain to `film-archive-public` and
set `PUBLIC_PHOTOS_BASE_URL` in the top-level Wrangler `vars` to that HTTPS image origin.
Configure the image domain's Cloudflare cache rules for a one-day browser TTL
and a 30-day edge TTL. Direct public R2 URLs remain reachable while their
objects exist, including after a photo is unpublished in the gallery.

Gallery filters use shareable URL parameters. Combine description text (`q`),
`camera`, `film`, `roll`, `fromDate`, `toDate`, and `color`. Date filters use
the capture date. Color search accepts a six-digit hex color and ranks photos by
the combined coverage of matching palette colors. D1 uses the lightness index
to narrow candidates before testing their full OKLab distance. The default
distance is `0.05` and can be overridden with `COLOR_MATCH_DISTANCE`.
`COLOR_MIN_COVERAGE` sets a minimum matching area (for example, `0.12` for
12%) and defaults to zero.

## Friend access

Signed-in friends can use the searchable **People** dropdown on `/gallery`.
Selecting several people returns photos tagged with everyone selected. The
filter combines with text, metadata, and color. The Worker serves people names
only after friend sign-in or through the protected admin API.

Choose a strong shared passphrase and save it in your password manager. In zsh
or Bash, generate the password hash without typing the passphrase into shell history:

```sh
printf 'Friend passphrase: '
IFS= read -rs friend_passphrase
printf '\n'
printf '%s' "$friend_passphrase" | node scripts/hash-friend-password.ts
unset friend_passphrase
openssl rand -hex 32
```

Save the script output as `FRIEND_PASSWORD_HASH` and the random hex value as
`SESSION_SECRET` under **film-archive → Settings → Variables and Secrets**. Use
the **Secret** type. The password itself stays in your password manager. For a
local test, use separate test values in the ignored `.dev.vars`.

Build and deploy the public Worker, then test sign-in and sign-out at
`/friends` and confirm the private R2 bucket has no public endpoint. The admin
environment currently enables private publishing with
`ALLOW_PRIVATE_PUBLICATION = "true"`. When configuring a fresh deployment,
verify private gallery entries, detail pages, and image URLs in both signed-in
and signed-out windows before publishing private scans.
