# Astro Starter Kit: Minimal

```sh
npm create astro@latest -- --template minimal
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
├── src/
│   └── pages/
│       └── index.astro
└── package.json
```

Astro looks for `.astro` or `.md` files in the `src/pages/` directory. Each page is exposed as a route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any Astro/React/Vue/Svelte/Preact components.

Any static assets, like images, can be placed in the `public/` directory.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `npm install`             | Installs dependencies                            |
| `npm run dev`             | Starts local dev server at `localhost:4321`      |
| `npm run build`           | Build your production site to `./dist/`          |
| `npm run preview`         | Preview your build locally, before deploying     |
| `npm run astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `npm run astro -- --help` | Get help using the Astro CLI                     |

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
film stock before creating a roll, then assign draft photos to that roll. Public
photos can be published or moved back to drafts from the editor. Private photos
can be previewed and edited in the dashboard.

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

The public Worker serves `/gallery`, individual photo pages, and roll pages.
While the site uses `workers.dev`, the Worker checks each image request against
D1 before serving an R2 variant. Successful image responses have a one-day
browser cache and use a 30-day Worker edge cache where available.

For direct CDN delivery, attach a custom domain to `film-archive-public` and
set `PUBLIC_PHOTOS_BASE_URL` in the top-level Wrangler `vars` to that HTTPS image origin.
Configure the image domain's Cloudflare cache rules for a one-day browser TTL
and a 30-day edge TTL. Direct public R2 URLs remain reachable while their
objects exist, including after a photo is unpublished in the gallery.

Gallery filters use shareable URL parameters. Date filters use the capture date.
Color filters compare stored OKLab palette values and add the coverage of
matching shades. Results are ranked by combined coverage. Similarity defaults
to an OKLab distance of `0.12`; set `COLOR_MATCH_DISTANCE` to tune it. The
coverage cutoff is off by default. Set `COLOR_MIN_COVERAGE` in the public
Worker's Wrangler `vars` to enable a cutoff (for example, `0.12` for 12%).

## Friend access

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
Worker has private publishing disabled by default. When the public login and
private delivery are ready to test in production, set
`ALLOW_PRIVATE_PUBLICATION = "true"` under the admin environment's Wrangler
`vars` and deploy the admin build. Publish a disposable private scan and check
its gallery entry, detail page, and image URL in both an authenticated window
and a signed-out window before publishing your own private scans.

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).
