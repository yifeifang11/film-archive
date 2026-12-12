# Film Archive — Technical Product Requirements Document

| Version | Status | Project |
|---|---|---|
| 2.0 | V1 deployed; V2 Clips specified, not implemented | 7 seconds — Personal Photography and Video Archive |

---

**Document status:** Sections 1–17 retain the supplied deployed V1 baseline (including historical V1 requirements). Sections 18–22 specify the new V2 Clips requirements and implementation sequence. Where V2 adds behavior, its requirements supplement the V1 baseline; no existing photograph functionality is removed. V2 has not been implemented or verified against the repository.

## 1. Product Overview

Film Archive is a personal photography website designed to showcase, organize and preserve a growing collection of film photographs.

The public site opens on the Rolls index. Visitors can browse by roll or search by description, capture date, camera, film stock and color. A shared passphrase grants friends access to additional published private photographs. The public archive and admin dashboard are deployed as separate Cloudflare Workers.

The application will prioritize image quality, performance, privacy, minimal infrastructure costs and long-term maintainability.

The initial collection is expected to contain approximately 1 GB of original photographs, with additional photographs uploaded periodically as new rolls of film are developed.

## 2. Product Objectives

- Create a centralized, searchable archive of personal film photography.
- Deliver high-quality photographs without unnecessarily large downloads.
- Organize photographs by camera, film stock, roll, date and descriptive metadata.
- Extract and visualize the dominant colors of each photograph.
- Protect selected photographs from public access and search engine indexing.
- Provide an administrative interface for efficient photograph management.
- Minimize hosting costs and infrastructure maintenance.
- Establish an extensible architecture for future functionality.

## 3. User Types

| User | Description | Permissions |
|---|---|---|
| Public visitor | Unauthenticated visitor | Browse, search and view public photographs |
| Friend | Visitor authenticated through a shared password | Browse, search and view all published photographs |
| Administrator | Website owner | Upload, edit, organize, publish and delete photographs |

V1 will not require individual visitor accounts. Friends will authenticate using a single shared password, while administrative authentication will be handled separately.

## 4. Scope

### 4.1 In Scope — V1

- Rolls index with Gallery and Canister views, roll detail pages and a searchable photo gallery
- Individual photograph pages
- Responsive image delivery
- Photograph descriptions and metadata
- Automatic color palette extraction
- Text-based search
- Metadata-based filtering
- Color-based filtering
- Shared-password authentication and friend-only people search
- Public and private image storage
- Local photograph ingestion pipeline
- Administrative dashboard
- Bulk metadata editing
- Publication management
- Browser and CDN caching
- Public sitemap, canonical and sharing metadata, and a privacy page

### 4.2 Out of Scope — V1

- Video ingestion, storage and playback
- Interactive 3D models of cameras
- Individual visitor accounts
- Social features, comments and likes
- Visitor-generated content
- Browser-based photograph uploads
- Automated image recognition
- AI-generated descriptions
- Advanced analytics dashboards
- Native mobile applications

Interactive 3D camera models were previously reserved for V2 and are deferred beyond the V2 Clips release. See sections 18–22 for the approved V2 scope and implementation plan.

---

## 5. Functional Requirements

### FR-01 — Photography Gallery

The gallery shall provide a centralized interface for browsing published photographs.

**Requirements**

- Display photographs in a responsive grid.
- Preserve the original aspect ratio of each photograph.
- Use appropriately sized image variants.
- Support lazy loading of photographs outside the viewport.
- Paginate the search gallery at 24 photographs per page.
- Allow visitors to select a photograph to open its individual page.
- Display only photographs the visitor is authorized to access.
- Support chronological sorting.

**Acceptance criteria**

- Visitors can browse the collection without downloading the entire archive.
- Photographs are displayed without unintended cropping or distortion.
- Private and unpublished photographs are excluded from unauthorized gallery responses.
- The gallery functions on desktop and mobile devices.

### FR-01A — Rolls and Canisters

- `/` redirects public visitors to `/rolls`. The default Gallery view uses selected roll thumbnails in shuffled stacks and displays film, camera, exposure count and capture dates.
- `/rolls?view=canisters` presents draggable film canisters with physical motion and roll previews. Both views link to the same roll detail pages.
- Roll details show published frames in frame order. `X` sorts first, equal numeric values use label length and photo ID as tie-breakers, and unnumbered frames sort last.
- Desktop keeps the view switcher stationary above the footer area. Mobile keeps it near the viewport bottom until it moves up with the end of the Rolls content.
- Reduced motion disables thumbnail shuffling and canister physics. Canisters remain keyboard accessible.

### FR-02 — Individual Photograph View

Each published photograph shall have a dedicated page accessible through a unique URL.

The page shall display:

- High-resolution photograph
- Photograph title or identifier
- Description
- Date taken
- Camera
- Film stock
- Roll
- Frame number, if available
- Dominant color palette
- Previous and next published frames within the same roll, subject to visibility
- Link back to the originating roll or gallery page, retaining gallery filters, sort and page

Metadata fields may be optional when information is unavailable.

**Acceptance criteria**

- Individual public photograph pages can be accessed directly through their URLs.
- The browser downloads an appropriately sized image for the viewport.
- Private photograph pages cannot be accessed without authentication.
- Previous and next navigation does not expose unauthorized photographs.

### FR-03 — Text Search

Visitors shall be able to search photographs using their descriptions.

**Requirements**

- Perform case-insensitive text searches.
- Support partial text matching.
- Combine text searches with other gallery filters.
- Exclude unauthorized photographs from search results.
- Display an appropriate empty state when no photographs match.

V1 may use SQLite text matching through D1. SQLite FTS5 may be introduced if more advanced search functionality becomes necessary.

### FR-04 — Metadata Filtering

Visitors shall be able to filter photographs using:

- Camera
- Film stock
- Roll
- Date or date range

Multiple filters shall be combinable.

Filter state should be represented through URL query parameters where practical.

Example:

`/gallery?camera=canon-ae1&film=portra-400&fromDate=2026-01-01&toDate=2026-12-31`

**Acceptance criteria**

- Visitors can apply and remove multiple filters.
- Filtered results reflect all active criteria.
- Refreshing the page preserves URL-based filter state.
- Filter options, counts and results do not reveal private metadata to unauthorized visitors.

### FR-04A — People Tags and Friend Search

- Administrators can optionally tag a photo with people. The photo editor accepts a first and last name in a single field, suggests existing names, and lets the administrator add or remove tags before saving.
- The save handler reuses the same person record for names that differ only in case or equivalent normalized text. Photos can be saved and published without tags.
- The gallery shows a searchable People dropdown after friend sign-in. Its options come from published photos available to friends. Selecting multiple people returns photos tagged with everyone selected and combines with the existing filters.
- People filter links use person IDs. The Worker ignores those IDs on signed-out requests and excludes people names, tags, and suggestions from the signed-out response.

### FR-05 — Color Palette Extraction

The local ingestion pipeline shall automatically extract dominant colors from each photograph.

**Requirements**

- Use the `extract-colors` library for color quantization.
- Auto-orient, convert to sRGB and sample at up to 256 px on the longest side without upscaling.
- Extract representative hexadecimal color values.
- Calculate the approximate proportion of each dominant color.
- Store the resulting palette in D1.
- Display the palette on individual photograph pages.

Extraction keeps up to six colors ranked by coverage and stores each color’s hex value, coverage, rank and OKLab coordinates during ingestion. Swatches on the photo page link to color search.

The 256 px backfill is complete in local and production D1. The production run extracted palettes from the large WebPs for 231 photos and verified 1,018 stored colors. Palette-only backfills use the existing schema and preserve the underlying images and publication records.

### FR-06 — Color-Based Filtering

Visitors shall be able to discover photographs containing particular dominant colors.

**Requirements**

- Provide a selection of common color categories or a color picker.
- Compare the selected color against stored photograph palettes.
- Support approximate color matching rather than requiring identical hexadecimal values.
- Consider the proportional coverage of matching colors.
- Combine color filtering with metadata and text filters.

Color search accepts hex colors and predefined color names. It narrows palette candidates through the lightness index before applying the inclusive Euclidean OKLab distance test. It sums the coverage of matching colors per photo and ranks results by coverage, date and ID. The default distance is `0.05` (`COLOR_MATCH_DISTANCE`) and the default minimum coverage is zero (`COLOR_MIN_COVERAGE`).

**Acceptance criteria**

- Selecting green returns photographs containing a meaningful proportion of similar green tones.
- Slightly different shades of a selected color can match.
- Color searches operate on stored metadata without downloading or reprocessing photographs.

### FR-07 — Shared-Password Authentication

The application shall distinguish between public visitors and authenticated friends.

**Requirements**

- Provide a shared-password entry interface.
- Verify the submitted password exclusively on the server.
- Store a salted password hash as a Cloudflare Worker secret.
- Generate a signed session token following successful authentication.
- Store the token in a secure, HTTP-only cookie.
- Validate the token's signature and expiration on subsequent requests.
- Rate-limit failed authentication attempts.
- Allow visitors to log out.

Authenticated friends shall gain access to all published private photographs without requiring individual accounts.

The session lifetime is seven days.

**Acceptance criteria**

- Incorrect passwords do not grant access.
- Successful authentication reveals private photographs within the existing gallery.
- Refreshing or navigating the website preserves a valid session.
- Expired or invalid sessions revert to public-only access.
- Sharing a private image URL does not grant access to an unauthenticated recipient.

### FR-08 — Photograph Privacy

Each photograph shall have an explicit visibility property.

| Visibility | Description |
|---|---|
| Public | Accessible to all visitors once published |
| Private | Accessible only to authenticated friends and administrators, subject to publication status |

Private photographs shall be stored in a separate private R2 bucket.

Private image variants shall never be exposed through publicly accessible R2 endpoints.

Unauthenticated visitors shall not receive private:

- Image files
- Thumbnails
- Descriptions
- Metadata
- Color palettes
- Search results
- Gallery placeholders
- Photograph counts

Private photographs should appear naturally within the gallery after authentication.

People tags remain restricted to friends and administrators, including tags attached to public photos. Friend gallery HTML contains the available names and is served with `Cache-Control: private, no-store`. The admin endpoints that return names require Cloudflare Access. Public titles and descriptions are separate from people tags.

### FR-09 — Administrative Dashboard

The application shall provide a protected administrative dashboard for photograph management.

The dashboard shall be implemented using React within the Astro application.

**Requirements**

- Authenticate the administrator through Cloudflare Access.
- Display photographs awaiting metadata curation.
- Preview public and private photographs.
- Edit photograph descriptions and metadata.
- Create and manage cameras, film stocks and rolls.
- Assign photographs to rolls.
- Perform bulk metadata updates.
- Publish and unpublish photographs.
- Change photograph visibility.
- Delete photographs.
- Display ingestion and publication status.

Administrative API endpoints shall enforce authorization independently of the dashboard interface.

### FR-10 — Bulk Metadata Editing

The administrator shall be able to select multiple photographs and assign shared metadata.

This is particularly important for film photography, where an entire roll generally shares a camera and film stock.

**Requirements**

- Select multiple photographs.
- Assign selected photographs to an existing or new roll.
- Apply shared dates and other applicable metadata.
- Publish multiple photographs simultaneously.
- Inherit camera and film stock information from the associated roll.

### FR-11 — Local Photograph Ingestion

A local Node.js script shall process and upload photographs from the administrator's computer.

The script shall:

1. Accept a local directory as input.
2. Identify supported photograph files.
3. Determine each photograph's intended visibility.
4. Display an upload summary for confirmation.
5. Generate a unique photograph identifier.
6. Calculate a file checksum for duplicate detection.
7. Generate optimized image variants using Sharp.
8. Extract image dimensions and color palettes.
9. Remove unnecessary embedded metadata from generated variants.
10. Upload image variants to the appropriate R2 bucket.
11. Create a corresponding draft record in D1.
12. Report successful, skipped and failed uploads.

The script shall not modify original photographs.

Example command:

`npm run upload -- --push "/path/to/Roll 001"`

A roll folder holds public scans at its root and private scans in its `private/` subdirectory. The CLI can list the proposed upload, generate WebPs and palettes locally, or push drafts to production. Upload retries reuse checksums to skip completed scans and resume incomplete ingestion.

### FR-12 — Publication Management

Publication status shall be independent of photograph visibility.

| Status | Description |
|---|---|
| Processing | Photograph ingestion is underway |
| Draft | Uploaded and awaiting metadata curation |
| Published | Available to authorized visitors |
| Archived | Retained but excluded from the gallery |
| Failed | Ingestion did not complete successfully |

Public photographs may be uploaded directly to public R2 before publication.

The Worker image route serves only published photographs. When direct public R2 delivery is enabled, object URLs remain accessible while the files exist. Confidential scans should use the private bucket from ingestion onward.

---

## 6. Technical Architecture

### 6.1 Architectural Overview

The application shall consist of three primary environments:

**Local infrastructure**

- Node.js ingestion script
- Sharp image processing
- extract-colors palette extraction
- Original photograph storage and backups

**Cloudflare infrastructure**

- Cloudflare Workers
- Astro SSR
- Application API endpoints
- Authentication middleware
- Cloudflare D1
- Public Cloudflare R2 bucket
- Private Cloudflare R2 bucket
- Cloudflare CDN
- Cloudflare Access
- Worker environment secrets

**Browser**

- Server-rendered HTML
- CSS
- Interactive React components
- React administrative dashboard
- Browser HTTP cache
- Signed authentication cookie

### 6.2 Technology Stack

| Technology | Responsibility |
|---|---|
| TypeScript | Application and ingestion script development |
| Node.js | Local photograph ingestion |
| Sharp | Image resizing, compression and metadata extraction |
| extract-colors | Dominant color extraction |
| Astro | SSR, routing, API endpoints and middleware |
| React | Interactive filter controls and administrative dashboard |
| Matter.js | Canister view physics |
| Cloudflare Workers | Application execution and hosting |
| Cloudflare D1 | Relational metadata database |
| Cloudflare R2 | Photograph object storage |
| Cloudflare CDN | Public photograph delivery and caching |
| Cloudflare Access | Administrative authentication |
| Web Crypto | PBKDF2 password verification and HMAC key derivation |
| jose | Session token signing and verification |
| Wrangler | Cloudflare development and deployment |

Drizzle ORM and Zod may be introduced for type-safe database access and input validation respectively.

### 6.3 Rendering Strategy

The application shall use a hybrid rendering strategy.

| Page | Rendering strategy |
|---|---|
| Homepage | Worker redirects to the Rolls index or admin dashboard |
| Privacy | Public privacy notice linked in the footer |
| Sitemap | Public URLs served by the Worker with a revision-keyed edge cache |
| Gallery | SSR |
| Individual photograph | SSR |
| Roll gallery | SSR |
| Search results | SSR |
| Administrative dashboard | Authenticated page with React interactivity |

Astro shall execute server-side rendering within Cloudflare Workers through the Cloudflare adapter.

The browser shall receive generated HTML containing photograph URLs rather than embedded photograph binaries.

React hydration shall be limited to components requiring client-side interactivity.

### 6.4 Public Image Delivery

The public Worker serves images at `/media/:id/:key`. It validates that the requested variant belongs to a published photo with the required visibility before looking up cached bytes or reading public R2. A direct public R2 custom domain can be configured with `PUBLIC_PHOTOS_BASE_URL`.

Public rolls and photos have canonical URLs and sharing metadata. Filtered gallery pages and friend responses carry indexing restrictions. The sitemap includes published public photos and their rolls, with a D1 revision that changes when publication or roll membership changes the public URL set.

The footer links to a privacy notice that describes Cloudflare analytics and request logs, the friend session cookie, and externally loaded Google Fonts.

### 6.5 Private Image Delivery

Private photographs shall be served through an authenticated Worker endpoint.

Example:

`https://example.com/private-media/photo-id/photos/photo-id/checksum/large.webp`

Request sequence:

1. Browser requests a private image endpoint.
2. Worker validates the visitor's session.
3. Worker verifies the photograph's publication status and access permissions.
4. Worker retrieves the requested image variant from private R2.
5. Worker returns the image bytes with restrictive cache headers.

The private R2 bucket shall not have a public custom domain or public development endpoint enabled.

### 6.6 Local Ingestion Architecture

The Node.js script shall use Sharp and extract-colors as local processing libraries.

Processed image files shall be uploaded through the R2 S3-compatible API.

Metadata shall be registered in D1 through an authenticated ingestion endpoint or another restricted administrative interface.

The ingestion script shall use dedicated credentials rather than visitor session cookies.

---

## 7. Image Processing and Storage

### 7.1 Image Variants

Each photograph shall initially have three optimized image variants.

| Variant | Maximum width | Primary use |
|---|---:|---|
| Small | 480 px | Gallery thumbnails |
| Medium | 1,200 px | Larger gallery displays and mobile detail pages |
| Large | 2,400 px | Individual photograph pages |

The initial image format shall be WebP.

An initial compression quality of approximately 88 shall be evaluated against representative film scans to ensure that film grain, texture and color are preserved adequately.

Image variants shall:

- Preserve aspect ratio.
- Avoid upscaling smaller originals.
- Apply correct image orientation.
- Use a consistent web-compatible color space.
- Remove unnecessary EXIF metadata.

Original high-resolution scans shall remain backed up independently of the website.

### 7.2 Object Naming

Each photograph shall have a stable unique identifier.

Object keys should include a content version or hash to support cache invalidation.

Example:

`photos/photo-id/version-hash/small.webp`

`photos/photo-id/version-hash/medium.webp`

`photos/photo-id/version-hash/large.webp`

### 7.3 Responsive Image Delivery

The application shall use native HTML image attributes, including:

- `src`
- `srcset`
- `sizes`
- `loading`
- `width`
- `height`

The browser shall select the appropriate image variant based on viewport size, display dimensions and device pixel density.

Images above the fold should not be unnecessarily lazy-loaded.

### 7.4 Visibility Changes

Changing a photograph from private to public shall copy its variants into public R2 before updating the associated database record.

Changing a photograph from public to private shall:

1. Ensure all required variants exist in private R2.
2. Remove public objects.
3. Purge corresponding CDN cache entries.
4. Update the database record to reflect private visibility.

Failed transfers shall be recoverable without losing the underlying photograph.

Previously downloaded or browser-cached public photographs cannot be recalled.

---

## 8. Database Design

Cloudflare D1 shall serve as the primary relational database.

### 8.1 Photos

| Field | Type | Description |
|---|---|---|
| id | TEXT | Primary key |
| roll_id | TEXT | Optional foreign key to rolls |
| title | TEXT | Optional photograph title |
| description | TEXT | Photograph description |
| frame_number | TEXT | Optional frame label with numeric, padded and special values |
| frame_missing, frame_value, frame_padding | INTEGER | Generated keys for indexed previous and next frame navigation |
| roll_thumbnail | INTEGER | Whether the photo is selected for the roll thumbnail stack |
| date_taken | TEXT | Optional capture date |
| uploaded_at | TEXT | Ingestion timestamp |
| updated_at | TEXT | Last modification timestamp |
| published_at | TEXT | Publication timestamp |
| width | INTEGER | Display-oriented image width |
| height | INTEGER | Display-oriented image height |
| checksum | TEXT | Original file checksum |
| small_key | TEXT | Small image object key |
| medium_key | TEXT | Medium image object key |
| large_key | TEXT | Large image object key |
| visibility | TEXT | Public or private |
| status | TEXT | Publication lifecycle status |

### 8.2 Rolls

| Field | Type | Description |
|---|---|---|
| id | TEXT | Primary key |
| name | TEXT | Roll identifier |
| camera_id | TEXT | Foreign key to cameras |
| film_stock_id | TEXT | Foreign key to film stocks |
| date_loaded | TEXT | Optional date loaded |
| date_finished | TEXT | Optional date finished |
| description | TEXT | Roll notes |

### 8.3 Cameras

| Field | Type | Description |
|---|---|---|
| id | TEXT | Primary key |
| manufacturer | TEXT | Camera manufacturer |
| model | TEXT | Camera model |
| description | TEXT | Optional camera notes |

### 8.4 Film Stocks

| Field | Type | Description |
|---|---|---|
| id | TEXT | Primary key |
| manufacturer | TEXT | Film manufacturer |
| name | TEXT | Film stock name |
| iso | INTEGER | Film sensitivity |
| format | TEXT | Film format |
| type | TEXT | Color negative, black and white, slide, etc. |

### 8.5 Photo Colors

| Field | Type | Description |
|---|---|---|
| id | INTEGER | Primary key |
| photo_id | TEXT | Foreign key to photos |
| hex | TEXT | Hexadecimal color |
| proportion | REAL | Proportional color coverage |
| rank | INTEGER | Dominance order |
| lab_l | REAL | Perceptual lightness coordinate |
| lab_a | REAL | Perceptual color coordinate |
| lab_b | REAL | Perceptual color coordinate |

The color table has a unique key on photo and rank, and an index on `lab_l` for color search. D1 maintains the index when a palette is replaced.

### 8.6 Relationships

- One camera may be associated with many rolls.
- One film stock may be associated with many rolls.
- One roll may contain many photographs.
- One photograph may contain multiple dominant colors.
- A photograph can have zero or more people tags. A person can be tagged in multiple photographs.

Camera and film stock metadata shall be inherited through the photograph's associated roll.

Migration `0009_photo_people.sql` adds `people` with a stable ID, full name, and unique normalized name, and `photo_people` with a composite primary key and an index on `(person_id, photo_id)`. Deleting a photo removes its tag associations.

### 8.7 Database Requirements

- Enforce foreign key relationships.
- Use parameterized SQL queries.
- Maintain schema migrations. The deployed schema includes the roll thumbnail flag, frame navigation index, color lightness index, retryable storage operations and public sitemap revision.
- Enforce uniqueness of photograph identifiers and ingestion checksums.
- Index frequently filtered columns.
- Index publication status and visibility.
- Support pagination with deterministic ordering.
- Maintain periodic database exports.

No visitor accounts or session tables are required for the initial stateless authentication design.

---

## 9. API Design

### 9.1 Public and Visitor Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/rolls`, `/rolls/:id`, `/gallery`, `/photos/:id` | Render authorized archive pages |
| GET | `/friends`, `/privacy`, `/sitemap.xml` | Friend entry, privacy notice and public sitemap |
| GET | `/media/:id/:key` | Retrieve a published variant from public R2 |
| GET | `/private-media/:id/:key` | Retrieve an authorized published private variant |
| POST | `/api/friends/login`, `/api/friends/logout` | Start or end a friend session |

Archive routes query the shared D1 access layer directly. Roll grids fetch image and accessibility fields from the photos table. Photo details fetch the full metadata and indexed neighbors separately.

### 9.2 Administrative Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/admin/ingest` | Reserve or finalize a photo with a restricted ingestion token on the public Worker |
| GET | `/api/admin/photos` | List photo records in the admin inbox |
| PATCH, DELETE | `/api/admin/photos/:id` | Edit photo metadata or delete a photo |
| GET | `/api/admin/photos/:id/preview` | Preview an image variant |
| PATCH | `/api/admin/photos/bulk` | Update shared metadata or publication status for selected photos |
| POST | `/api/admin/photos/:id/publication` | Publish, unpublish or archive a photo |
| PATCH | `/api/admin/photos/:id/visibility` | Move a photo between visibility buckets |
| GET, POST, PATCH, DELETE | `/api/admin/catalog` | Read and manage cameras, film stocks and rolls |

All administrative endpoints shall require appropriate administrative or restricted ingestion credentials.

---

## 10. Authentication and Security

### 10.1 Friend Authentication

The shared password authentication mechanism shall use stateless signed session tokens.

Cloudflare Worker secrets:

- `FRIEND_PASSWORD_HASH`
- `SESSION_SECRET`

Authentication sequence:

1. Visitor submits the shared password.
2. Worker checks the authentication rate limit.
3. Worker verifies the password against the stored salted hash.
4. Worker generates a signed session token.
5. Worker sets a secure session cookie.
6. Subsequent requests include the session cookie.
7. Middleware verifies the token and determines visitor access.

Session cookies shall use:

- `HttpOnly`
- `Secure`
- `SameSite=Lax`
- `Path=/`
- Explicit expiration

Changing the password and rotating the session signing secret shall invalidate existing friend sessions.

Individual friend sessions cannot be independently revoked under this stateless design.

### 10.2 Administrative Authentication

Cloudflare Access shall protect the administrative dashboard and associated administrative endpoints.

Access shall be restricted to the website owner's authorized identity.

Administrative authentication shall remain independent of friend authentication.

### 10.3 Authorization

Authorization shall be enforced on the server for:

- Gallery queries
- Individual photograph pages
- Search results
- Filter options
- Private image requests
- Administrative operations

Client-side visibility checks shall not be treated as security controls.

### 10.4 Additional Security Requirements

- Enforce HTTPS.
- Rate-limit authentication attempts.
- Validate incoming request data.
- Protect state-changing requests against CSRF.
- Prevent SQL injection through parameterized queries.
- Avoid exposing secrets in client-side bundles.
- Use restricted Cloudflare API credentials.
- Exclude local credential files from version control.
- Prevent unauthorized access through alternate deployment URLs.
- Avoid logging passwords and session tokens.
- Remove sensitive EXIF metadata, including GPS coordinates, from published variants.
- Prevent shared caching of authenticated responses.

---

## 11. Caching Strategy

### 11.1 Browser and CDN Caching

| Resource | Browser cache | CDN cache |
|---|---|---|
| Public image variants | 24 hours | 30 days |
| Private image variants | Disabled | Disabled |
| Versioned CSS | 1 year | 1 year |
| Versioned JavaScript | 1 year | 1 year |
| Versioned fonts | 1 year | 1 year |
| Dynamic gallery HTML | Disabled | Disabled |
| Authentication responses | Disabled | Disabled |
| Administrative responses | Disabled | Disabled |

The public Worker sends `Cache-Control: public, max-age=86400` to browsers and keeps a separate 30-day copy in the Worker edge cache where available. A direct R2 domain needs its own Cloudflare cache rules.

Versioned static assets:

`Cache-Control: public, max-age=31536000, immutable`

Private and authenticated responses:

`Cache-Control: private, no-store`

### 11.2 Cache Invalidation

Image modifications shall generate new versioned object keys.

When a public photograph becomes private, its previous public objects shall be removed and associated CDN entries purged.

Cloudflare cache rules shall not override private response restrictions.

### 11.3 Deferred Caching Mechanisms

The following are not required for V1:

- Database query caching
- Cloudflare KV-based application caching
- Redis
- Dynamic SSR response caching
- Service worker caching

Database indexes, responsive image delivery and pagination shall be prioritized over additional caching infrastructure.

---

## 12. Non-Functional Requirements

### 12.1 Performance

Proposed performance targets:

| Metric | Target |
|---|---|
| Largest Contentful Paint | 2.5 seconds or less |
| Interaction to Next Paint | 200 ms or less |
| Cumulative Layout Shift | 0.1 or less |
| Initial gallery page size | Approximately 30 photographs |
| Initial thumbnail payload | Preferably below 2 MB |

Performance shall be evaluated using representative mobile and desktop network conditions.

Image compression settings shall balance loading performance against the visual characteristics of film photography.

### 12.2 Scalability

The application shall support growth beyond the initial 1 GB photograph collection without requiring architectural redesign.

The application shall:

- Avoid loading the complete archive into browser memory.
- Avoid transferring unnecessary image resolutions.
- Use indexed and paginated database queries.
- Separate image storage from structured metadata.
- Perform computationally expensive image processing locally.

### 12.3 Reliability

The ingestion pipeline shall support safe retries.

If image upload succeeds but database registration fails, the script shall report the failure and support recovery or cleanup.

Publication shall not complete until required image variants are available.

### 12.4 Accessibility

The application shall support:

- Keyboard navigation
- Visible focus indicators
- Meaningful image alternative text
- Accessible form labels
- Sufficient interface contrast
- Responsive layouts
- Reduced-motion preferences

Color filtering shall not rely exclusively on visual color distinctions.

### 12.5 Maintainability

The project shall use:

- A single application repository
- TypeScript
- Reusable Astro and React components
- Shared database access functions
- Centralized authorization logic
- Database migrations
- Environment-specific configuration
- Documented ingestion and deployment procedures

### 12.6 Cost

The application shall prioritize minimal recurring infrastructure costs.

The initial deployment should aim to operate within applicable Cloudflare free-tier allowances, excluding domain registration.

Actual storage, request and execution costs shall be monitored as the collection grows.

### 12.7 Backups

Original photographs shall remain stored independently of the deployed application.

The administrator shall maintain:

- A local original photograph archive
- An independent backup of original scans
- Periodic D1 metadata exports
- Version-controlled application source code

R2 shall not be treated as the sole archival backup.

---

## 13. Repository Structure

| Path | Responsibility |
|---|---|
| `src/pages/` | Public pages, media routes, sitemap, and admin and friend APIs |
| `src/components/gallery/` | Photo grids and gallery controls |
| `src/components/rolls/` | Canister archive and film previews |
| `src/components/admin/` | React dashboard |
| `src/lib/gallery/`, `src/lib/friends/`, `src/lib/admin/` | Gallery queries and interactions, friend authentication, and admin logic |
| `src/layouts/`, `src/styles/`, `public/` | Layouts, styles, and static assets |
| `scripts/` | Upload CLI, shared palette extractor, ingestion client and friend-password hashing |
| `migrations/` | Versioned D1 schema and index changes |
| `astro.config.mjs`, `wrangler.jsonc` | Astro integration and public/admin Worker configuration |

## 14. Implementation Status

| Area | V1 implementation |
|---|---|
| Infrastructure | Public and admin Astro Workers, shared D1, two R2 buckets, and local development through Wrangler |
| Ingestion | Local WebP generation, 256 px palettes, checksum deduplication and resumable cloud uploads |
| Public archive | Gallery and Canister roll browsing, individual rolls and photos, responsive images, privacy notice and sitemap |
| Search | Combined text, metadata, indexed OKLab color filters and friend-only people matching |
| Friend access | Shared passphrase, signed seven-day cookie, rate limiting and protected private media |
| Administration | Cloudflare Access, inbox, private previews, catalog, optional people tags, bulk edits, publication and retryable storage changes |
| Verification | Production smoke checks on both Rolls views, color search, privacy and photo details. The testing requirements below remain the release checklist. |

## 15. Testing Requirements

| Test | Expected result |
|---|---|
| Public gallery request | Only published public photographs returned |
| Authenticated gallery request | All published photographs returned |
| Direct private image URL without session | Access denied |
| Direct private image URL with valid session | Published image returned |
| Expired session | Public-only access |
| Incorrect shared password | Authentication rejected |
| Repeated failed passwords | Rate limiting applied |
| Unauthorized admin API request | Access denied |
| Friend attempts admin operation | Access denied |
| Private photograph search | Excluded from public results |
| Private color palette search | Excluded from public results |
| Duplicate ingestion | Duplicate detected and skipped |
| Failed R2 upload | Photograph not published |
| Failed D1 registration | Recoverable ingestion failure reported |
| Bulk metadata update | All selected photographs updated |
| Public-to-private transition | Public objects removed and CDN purged |
| Mobile image request | Appropriate image variant downloaded |
| Cached public image request | Eligible cached response returned |
| Private image response | Restrictive cache headers present |
| Password rotation and signing-secret rotation | Previous friend sessions rejected |

---

## 16. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Accidental public exposure | Explicit visibility selection and upload confirmation |
| Shared password disclosure | Password and session-secret rotation |
| Private metadata leakage | Centralized server-side authorization |
| Incorrect CDN caching | Separate public and private delivery paths |
| Loss of original scans | Independent backups |
| Duplicate uploads | File checksum validation |
| Inconsistent R2 and D1 state | Retryable ingestion and cleanup procedures |
| Excessive image payloads | Responsive variants, pagination and lazy loading |
| Loss of film grain through compression | Evaluate quality settings against representative scans |
| Increasing infrastructure costs | Monitor storage and request usage |
| Poor color search accuracy | Perceptual color matching and configurable thresholds |
| Excessive architecture complexity | Single application and minimal infrastructure |

---

## 17. V1 Definition of Done

V1 shall be considered complete when:

- The application is deployed to a production domain.
- Photographs can be ingested directly from the administrator's computer.
- Image variants and color palettes are generated automatically.
- Photographs are stored in the correct R2 buckets.
- Photograph metadata is stored in D1.
- Visitors can browse individual photographs and galleries.
- Visitors can search descriptions and filter by metadata and color.
- Friends can unlock private photographs using the shared password.
- Unauthorized visitors cannot retrieve private images or metadata.
- The administrator can curate, edit and publish photographs through the dashboard.
- Public image delivery benefits from browser and CDN caching.
- The website functions on desktop and mobile devices.
- Original photographs and metadata are backed up.
- Security and functional acceptance tests pass.

---

## 18. V2 — Seven-second Clips (approved scope, not yet implemented)

V2 extends the personal archive with exactly seven-second excerpts selected from existing recordings. Photography remains the primary archive: `/` continues to redirect to `/rolls`; clips are independent of rolls and film stocks. The existing photo gallery and filters remain unchanged in this release. Reuse the existing Astro Workers, React admin, D1, camera and people catalogues, friend sessions, Cloudflare Access, restricted ingestion credentials and retryable storage-operation patterns. Do not replace V1 infrastructure or introduce a video streaming service.

### 18.1 Scope and decisions

- A separate local video uploader and localhost visual selection tool; multiple excerpts from one source; explicit public/private choice per excerpt.
- Exactly seven seconds of continuous source footage per clip; originals remain local and unmodified.
- Separate public and private clip R2 buckets, in addition to the two existing photo buckets.
- Dedicated Clips admin inbox/editor, automatic source metadata, editable description, camera, capture timestamp, people tags, poster selection and publication management.
- `/clips` navigation entry and month-grouped archive; static posters initially, silent looping hover previews, direct navigation on touch; no visible per-clip metadata in the index.
- `/clips/:id` dedicated page with full-quality autoplay with sound when allowed, selected poster, date/time, camera and optional description; resolution and frame rate are stored but not publicly displayed.
- Friends can see published private clips alongside public clips. People tags remain friends/admin-only, even on public clips.
- Deferred: unified photo/clip search, clip color palettes and color filtering, final visual styling, 3D camera models, browser uploads of original recordings, visitor accounts, adaptive streaming and additional video quality variants. Keep data suitable for future unified search, but do not alter `/gallery` or implement mixed-media filters in V2.

### 18.2 FR-13 — Local visual selection and ingestion

Provide a separate Node.js/TypeScript CLI (proposed `npm run upload:clips`) with a local browser UI served only on loopback. Reuse existing ingestion client utilities where appropriate. The CLI accepts a source file or directory, including date-organized folders; folder names are organizational hints, not visibility or authoritative capture dates. Initial supported source is the camera's H.264/AAC MP4; other formats may be accepted only when tested. Check required dependencies (FFmpeg, FFprobe, ExifTool, Sharp) and report actionable errors before upload.

Selection workflow:

1. Browse local files and play a selected recording with audio, duration, scrubber and frame stepping for the supported constant-frame-rate source. Use local range-capable file delivery, not cloud upload. Restrict file access to explicitly selected roots; prevent traversal, bind to loopback, protect local state-changing endpoints against cross-origin requests and keep credentials server-side.
2. Select a fixed seven-second interval using a start position (end is calculated). Snap selection to source frame boundaries for the tested 50 fps footage (20 ms increments); show start/end and allow replay of the interval. Never silently stretch, pad or shorten clips. Reject sources shorter than seven seconds or selections extending beyond decodable footage. For other frame rates, define and validate a deterministic output timeline before enabling support.
3. Add one or more distinct selections from the same or different recordings to a persistent local queue. Show filename, start/end, intended visibility, camera and capture timestamp. Require explicit visibility per selection; default UI choice may be private but never silently assume public. Allow editing/removing pending selections.
4. Offer a dry run/summary before any cloud writes. Persist selection manifest and processing state locally so interrupted runs can resume. Record source identity, relative source path, checksum, canonical start position and duration. Never transmit original file path or recording bytes beyond the selected excerpt to the public application.
5. Extract source metadata, derive stable selection identity, reserve or resume a `processing` record using restricted ingestion credentials. Encode full and preview independently from the source selection, extract the default poster, validate outputs, and calculate asset checksums and sizes.
6. Upload verified assets to the appropriate video bucket through the R2 S3-compatible API. Finalize the D1 draft only after all required assets are confirmed present and valid. Never auto-publish. Report completed, skipped, failed and resumable selections with useful errors; retain local originals and manifest.

Duplicate identity: unique source SHA-256 + canonical selection start (integer source-frame index for CFR footage, or normalized integer timestamp for other supported sources) + seven-second duration. Same selection resumes/skips the same record regardless of visibility or encoding settings; different intervals are allowed, including overlapping intervals. Asset versions are independent of clip identity. Do not overwrite published metadata/visibility on ingestion retry. Concurrent reservations must not create duplicates. Recover interrupted uploads and clean orphaned assets safely without deleting referenced objects.

Acceptance: select two intervals from the same recording with different visibility; retry either without duplicate rows; failed encoding/upload never produces a published or incomplete draft; originals are unchanged; no original video is uploaded; queue survives interruption.

### 18.3 FR-14 — Video processing and metadata

The tested source is Canon LEGRIA HF R506, 1920×1080 progressive, 50 fps, H.264, 8-bit YUV420P, limited-range BT.709, AAC stereo 48 kHz. The following are approved initial delivery settings for that source, not requirements to upscale or interpolate other footage.

| Property | Full | Preview | Poster |
|---|---|---|---|
| Format | MP4 / H.264 | MP4 / H.264 | WebP |
| Dimensions | 1920×1080 | 640×360 | 640×360 |
| FPS | 50 | 25 | N/A |
| Duration | 7 seconds | 7 seconds | N/A |
| Frames for tested source | 350 | 175 | 1 |
| Quality | CRF 28 | CRF 28 | 85 (initial) |
| Preset | slow | slow | N/A |
| Audio | AAC-LC 128 kbps stereo | No audio stream | N/A |
| Sample size observed | 3.1 MiB | 339 KiB | 43 KiB |

Sample sizes are from earlier local tests (preview was encoded from an intermediate full clip); they are not guarantees or acceptance limits. Generate each video directly from the original excerpt; generate the initial poster from the source at selection start + 3.5 s via FFmpeg frame extraction and Sharp WebP encoding. Use fast-start MP4, preserve aspect ratio, avoid upscaling, maintain progressive SDR BT.709 and compatible `yuv420p` output, remove unnecessary embedded metadata (including GPS), preserve audio synchronization and source audio where present. Do not synthesize audio for silent inputs. Do not enable HDR/interlaced/unusual formats until conversion and validation are tested. No FFmpeg or ExifTool execution in Workers.

Use FFprobe to verify source and output stream properties, codecs, dimensions, frame counts, timestamps, duration, audio presence/absence and file sizes. For the tested source require exactly 350/175 video frames and seven seconds of video presentation time; account for AAC encoder priming/container rounding rather than rejecting valid files solely for insignificant audio/container rounding. Define and test a bounded audio/container timing tolerance (proposed at most one output video frame); reject truncated selections. Preserve source and output specifications separately. No fixed file-size cap as a quality target; enforce reasonable configurable operational limits and flag outliers for review.

Extract ExifTool camera make/model, DateTimeOriginal and reported timezone before stripping metadata. Use FFprobe for technical stream metadata. Store the unmodified reported recording timestamp, timezone if available, metadata provenance, and estimated clip capture timestamp (recording start + selection offset). Do not assume FFprobe UTC suffix accurately represents camera local time; allow manual correction. Prefer embedded original timestamp, flag missing/ambiguous values for admin review; folder date may be a suggested fallback, never silently use upload time as capture time. Require confirmed capture date before publication for month grouping; time may remain unknown. Reuse existing cameras table, matching normalized make/model; unknown models require admin mapping or explicit creation, never guess. Store original filename, checksum, original duration and trim position for reproducibility; do not expose local paths or source details publicly.

### 18.4 FR-15 — Clips administration and poster editing

Add a Clips section to the existing protected React admin dashboard with paginated inbox/list, status and visibility filters, protected full video and poster previews, editable description, capture date/time, camera assignment, optional people tags, and publication/visibility/delete controls. Display technical metadata and asset sizes in admin only. Reuse the existing people catalogue, normalized-name matching and autocomplete. Support bulk publication/archiving or shared metadata updates where practical; each operation must independently enforce publication and visibility invariants. No need to implement cloud trimming or upload original footage from the dashboard.

Poster editing: use the protected full MP4 in the browser, scrub or step to a desired frame, wait for seek/decode completion, capture with canvas at the intended poster dimensions preserving aspect ratio, preview before saving. Use same-origin protected media or appropriately restricted CORS. Encode WebP in browser where supported (verify actual MIME; provide a compatible fallback or clear error if unsupported). Submit only the selected image and its timestamp to a Cloudflare Access-protected admin endpoint; validate image format, dimensions, size, clip association and timestamp. Do not accept arbitrary object keys. Generate a new versioned poster key in the correct bucket, verify successful write, atomically update the D1 reference and timestamp, then retire old assets and purge/invalidate relevant public caches. If replacement fails, retain the old poster; retries and concurrent edits must be safe. No video re-encoding or local original required. Default poster is sufficient for publication; manual replacement is optional.

Publication lifecycle mirrors V1: processing, draft, published, archived, failed. Visibility is independent of status. Require verified assets and capture date to publish; allow optional description, people, camera/time when unavailable. Admin access is distinct from friend access. Friend/public users cannot preview drafts or perform admin actions.

### 18.5 FR-16 — Clips index

`/clips` is a separate SSR archive with a Clips navigation link. Group authorized published clips by capture month/year (camera-reported/corrected local date), newest month first, newest clip first within each month, stable ID tie-breaker. Display month headings and static poster images only; no individual dates, titles, descriptions, camera, duration labels, people tags or technical metadata in the grid. Accessible names and screen-reader labels are required but must not disclose restricted metadata. Preserve aspect ratio. Styling, exact grid density and layout are deferred.

Use bounded pagination or incremental loading (initial proposed 24 clips per page, deterministic ordering); do not fetch the entire collection. Preserve correct month headings across boundaries and no empty month groups or unauthorized counts. Lazy-load offscreen posters, reserve layout dimensions. Do not attach preview/full video sources to all cards on initial render.

On hover-capable pointer devices, start silent preview on intentional hover (short debounce recommended), loop while hovered, stop/reset and restore poster on pointer exit, page hidden, navigation or card removal. Only one preview active at a time; guard against races when moving quickly between cards; handle loading errors by retaining poster. Fetch preview only when needed, never full video for grid browsing. Respect reduced-motion preference and suppress automatic previews. On touch, tap navigates directly; keyboard activation opens detail without requiring hover. No automatic playback on scroll. Clicking a hovered clip still navigates. Public/friend views use the same structure; unauthorized assets/metadata are absent from responses.

### 18.6 FR-17 — Individual clip page

`/clips/:id` is a stable SSR route. Show selected poster, full-quality video, capture date, capture time if known, camera if known and optional description. No public resolution, frame-rate, bitrate, codec, source filename, trim offset or encoding details. People tags are available only to authorized friends/admin; no leakage through public HTML, JSON, sharing metadata or suggestions. No roll or film stock association. Visible clip numbering/title is not required.

Attempt to play the full clip once with sound inline (`playsinline`), with the poster visible until playback. Show a thin yellow progress bar on a light gray track. Reveal play/pause on the left and sound and fullscreen controls on the right beneath the track on hover. Support keyboard, touch, seeking, replay and manual play if autoplay is blocked. Keep playback stopped until user interaction if sound is blocked. Do not loop or advance automatically. Provide accessible controls and textual context/description when available; review meaningful speech/audio accessibility before publication. Previous/next navigate authorized published clips in deterministic chronological archive order; return to originating Clips page and pagination state. Missing/unauthorized/unpublished clips return an appropriate non-disclosing response. Public clip page canonical and share metadata use public poster; friend/private pages are noindex and no-store.

### 18.7 Storage, delivery, security and cache requirements

Add two R2 bindings/buckets (proposed names `PUBLIC_CLIPS`, `PRIVATE_CLIPS`) to relevant public/admin Worker configurations and local/test environments. Keep both buckets non-public at the origin for V2: no r2.dev or public custom domain bypass. Intended public drafts may reside in public clips bucket but must remain inaccessible until published. All media routes verify current publication, visibility, exact allowed asset key and appropriate authorization before returning cached or origin bytes. Admin draft preview routes require Cloudflare Access independently. Keep ingestion credentials scoped to necessary bucket and endpoint permissions; never expose S3 credentials to local browser UI or deployed client.

Versioned keys: `clips/<id>/<asset-version>/full.mp4`, `preview.mp4`, `poster.webp` (separate poster version allowed). Keys are generated server-side or validated against reserved manifest; no arbitrary R2 key access. Public and private delivery paths remain separate; private responses and authenticated page/API responses use `Cache-Control: private, no-store`. Public published assets may follow V1 browser/edge caching policy (24h/30d) after authorization/publication check, with versioned keys and purge support. Never cache private or draft bytes in shared caches. Previously downloaded public bytes cannot be recalled.

Support GET, HEAD and single HTTP byte ranges, including open-ended and suffix ranges, correct 200/206/416, Content-Type, Content-Length, Accept-Ranges and Content-Range, conditional requests where applicable, and streaming bodies from R2. Handle invalid/multiple ranges deliberately and consistently; do not cache a partial response as a complete object. Test actual edge cache behavior with range requests before relying on it. No buffering entire files in Worker memory. Verify authorization for every range and conditional request, including HEAD.

Minimize D1 reads: indexed exact-ID asset authorization with only required columns, bounded list and neighbor queries, no full-table scans on media routes, reject invalid route/key/variant shapes before D1, no repeated expensive lookups or metadata joins for each range. Do not promise zero D1 reads with current-publication checks; any future cached authorization must demonstrate safe invalidation on unpublish/visibility change and no stale private disclosure. Record measured rows read and requests for grid, hover, detail, range and replay; compare to V1 and report regressions. Do not introduce KV or other cache infrastructure without evidence.

Visibility changes and deletion use recoverable existing storage-operation patterns extended to all three assets. Private→public: copy/verify assets first, switch authorized record only when complete, retire old private copies when safe. Public→private/unpublish/delete: revoke public route authorization before serving any cached bytes, copy/verify private assets as needed, remove obsolete public objects and purge all affected CDN entries and public page/manifest caches; use a durable operation state and retry failures without re-exposing content or losing assets. Keep old data until replacement is verified. Ensure friend logout/expiration cannot retrieve private poster or video ranges. Do not claim browser cache revocation.

SEO: add only published public clip page URLs to existing sitemap revision mechanism; update revision on publish/unpublish/delete/visibility changes. Public pages indexable, direct media/thumbnail indexing discouraged consistently with V1 (appropriate headers and crawler directives, not authorization); public sharing uses selected poster. Private/unpublished URLs, metadata, people and posters excluded. Extend privacy notice if necessary; no additional behavioral analytics required.

### 18.8 D1 schema (proposed logical design)

Use additive migrations; inspect actual existing migrations, naming and DB helpers first. Preserve photos/rolls and existing records. Exact column names may follow repository conventions.

| Clip field(s) | Purpose |
|---|---|
| `id` TEXT PK | Stable clip identifier |
| `camera_id` nullable FK | Shared cameras catalogue |
| `description` nullable TEXT | Optional public description |
| `source_checksum`, `source_filename`, `source_duration_ms` | Reproducibility and deduplication |
| `selection_start_us` or canonical frame index | Stable selection identity |
| `duration_ms` INTEGER | 7000 for published clips |
| `source_recorded_at`, `source_timezone`, `timestamp_provenance` | Raw reported timestamp and interpretation |
| `captured_date`, `captured_time` | Correctable local capture values; date required to publish |
| `source_width`, `source_height`, `source_fps_num`, `source_fps_den` | Source specifications |
| `width`, `height`, `fps_num`, `fps_den`, `has_audio` | Full delivery specifications |
| `full_key`, `preview_key`, `poster_key` | Versioned R2 assets |
| `full_bytes`, `preview_bytes`, `poster_bytes`, asset checksums | Validation and storage reporting |
| `poster_timestamp_ms`, `encoding_version` | Poster provenance and regeneration |
| `visibility`, `status` | Independent access and lifecycle |
| `uploaded_at`, `updated_at`, `published_at` | Lifecycle timestamps |

Use integer/rational time values rather than floating-point dedup keys; enforce unique source selection, valid statuses/visibility, foreign keys, duration and publication constraints where practical. Add `clip_people(clip_id, person_id)` with composite primary key, foreign keys and reverse `(person_id, clip_id)` index; reuse existing people normalization, not duplicate person records. Deleting clip removes associations. Index authorized listing and neighbor access by status, visibility, capture date/time and stable ID; validate query plans for public and friend queries. Add indexes for camera/date and source identity as needed; defer search-specific indexes until design. No clip palette table in V2. Extend durable storage operations and sitemap revision logic as appropriate.

### 18.9 API and repository additions (proposed contracts)

| Method | Route | Purpose |
|---|---|---|
| GET | `/clips`, `/clips/:id` | Authorized archive/detail SSR |
| GET, HEAD | `/clip-media/:id/:key` | Published public asset |
| GET, HEAD | `/private-clip-media/:id/:key` | Published private asset; friend authorization |
| POST | `/api/admin/clips/ingest` | Restricted CLI reserve/finalize/retry |
| GET | `/api/admin/clips` | Protected inbox/list |
| PATCH, DELETE | `/api/admin/clips/:id` | Edit/delete |
| GET, HEAD | `/api/admin/clips/:id/preview` | Protected poster/preview/full by validated variant |
| POST | `/api/admin/clips/:id/poster` | Replace poster |
| POST | `/api/admin/clips/:id/publication` | Publish/unpublish/archive |
| PATCH | `/api/admin/clips/:id/visibility` | Recoverable visibility change |
| PATCH | `/api/admin/clips/bulk` | Optional bounded bulk changes |

Routes are proposals, not existing endpoints. Follow current public/admin Worker boundary and restricted ingestion endpoint pattern, independent authorization, CSRF protection for browser mutations and input validation. Reuse existing catalog endpoint for camera/people management. Suggested additions under `scripts/`, `src/lib/clips/`, `src/components/clips/`, `src/components/admin/`, `src/pages/`, `migrations/` and Worker config; avoid unnecessary repository restructuring. Document local selector setup, credentials, supported source formats, retries, backups and deployment. Keep original videos and selection manifests backed up independently of R2; D1 exports include clip metadata and poster references.

## 19. V2 Implementation Plan — ordered Codex work packages

Implement one phase at a time. Before changing code, inspect the repository, current migrations, upload workflow, media routes, auth helpers, cache invalidation, deployment environments and tests. Treat sections 1–17 as the supplied V1 baseline, not as independent proof of repository state. Report discrepancies and reconcile them before modifying affected components. Keep V1 working throughout; use local/staging fixtures before production. End each phase with a concise summary of functionality, relevant changes, verification commands and results, and remaining issues or deferred checks. Do not deploy to production or run destructive data operations without administrator approval. Do not implement deferred features just because the schema permits them.

| Phase | Work package | Depends on | Completion gate |
|---|---|---|---|
| 0 | Repository audit and implementation mapping | None | Document actual code paths, migrations, auth and storage patterns; identify V1 regression tests; confirm supported source and local tooling |
| 1 | Clip data model and infrastructure | 0 | Additive migrations, clip/people queries, bucket bindings and restricted configuration; V1 unchanged; test access filters and indexes locally |
| 2 | Local processing and ingestion CLI | 1 | Trim by explicit start, extract metadata, generate/validate assets, reserve/upload/finalize drafts, dedup and retry; test multiple selections and failure recovery |
| 3 | Local visual selector | 2 | Local playback, fixed seven-second selection, per-selection visibility, multiple queued excerpts, persisted queue, dry run, invoke existing processing CLI logic |
| 4 | Protected media delivery and publication operations | 1–2 | GET/HEAD/range support, admin draft media, public/private authorization, versioned caching and recoverable visibility/publication/delete operations; security tests pass |
| 5 | Clips admin editor | 3–4 | Inbox, metadata corrections, shared camera/people catalogue, browser poster selection, publication and visibility management; no Worker transcoding |
| 6 | Public/friend archive and detail functionality | 4–5 | `/clips` and `/clips/:id`, month grouping, static posters, one lazy looping hover preview, mobile direct navigation, audible autoplay attempt with playback controls, access-safe navigation |
| 7 | Integration and release hardening | 1–6 | Sitemap/sharing/privacy, accessibility, measured D1/R2/Worker usage, regression/security checks, local/staging smoke tests and documented deployment/rollback |

Phase 2 should expose a non-interactive processing path even though the approved selection workflow is visual; this makes Phase 3 a thin interface over independently testable processing code. Phase 4 should be implemented before opening any anonymous video route. Keep unpublished assets protected throughout. Phase 6 may use minimal functional styling consistent with existing shared components; final visual design is explicitly deferred. A phase is not complete merely because its UI renders; verify the completion gate and relevant tests below. If a gate fails, fix it before proceeding or document an explicit approved exception.

**Risk-based phase verification**

- Verify the changed behavior and affected dependencies against the phase gate. Preserve useful automated tests and reuse them before writing temporary scripts. Rerun passing checks only when changes could affect them. Reuse encoded fixtures while processing is unchanged. Keep output short and inspect detailed logs on failure.
- Thoroughly exercise affected authentication, authorization, private media, publication, destructive operations, storage consistency and data loss risks in the phase that changes them.
- Leave visual review to the owner during styling. Briefly record noncritical checks deferred to Phase 7, including broader browser and mobile coverage. Keep implementation within approved scope and avoid speculative safeguards for low-risk cases.
- Reserve full regression runs for major integration milestones and final predeployment verification.

### 19.1 Deployment and migration sequence

Provision the two non-public clip buckets and scoped credentials; configure local/staging bindings first. Apply additive D1 migrations locally and verify against representative V1 data. Test public/admin Worker builds and environment-specific routing. Prepare production binding and migration instructions, including backup/export and a non-destructive rollback plan. Deploy compatible backend changes before exposing navigation; verify public and private media access before publishing sample clips. Keep existing photo buckets and URLs unchanged. Rollback should disable new routes/navigation or restore compatible Worker builds without deleting originals or clip records; do not automatically reverse destructive migrations. Confirm production configuration and release with owner approval.

## 20. V2 acceptance and regression checklist

Use this cumulative release checklist to select affected tests during development. Review all areas at final integration.

| Area / test | Expected result |
|---|---|
| Source import | Canon test MP4 inspected; capture/camera metadata extracted; original unchanged |
| Selection boundaries | Exactly seven seconds, valid frame-aligned start, out-of-bounds and short recordings rejected |
| Multiple selections | Two distinct excerpts of one source can use different visibility and stable IDs |
| Duplicate/retry | Same selection does not duplicate records or overwrite curated publication state |
| Queue | Local queue survives restart; dry run does not write cloud data |
| Processing failure | No incomplete published/draft record; actionable error and recovery |
| Output verification | 350 full/175 preview frames for tested source, 7s video timeline, correct codecs/dimensions, audio only on full, poster valid |
| Metadata | Source timestamp and offset retained; ambiguous date/time flagged; manual correction changes month/order correctly |
| Camera/people | Shared catalogue reused; duplicate normalized names not created; tag removal works |
| Draft media | Anonymous and friend direct URLs denied even for intended-public drafts; admin preview works |
| Poster replacement | Selected frame saved, new key used, failed replacement retains old poster; videos unchanged |
| Public index | Only published public clips, month headings and posters, no visible individual metadata, bounded query |
| Friend index | Published private clips integrated; no drafts; no signed-out private month/count leakage |
| Hover | Preview requested only after hover, silent and loops; only one active; exit restores poster; rapid pointer changes safe |
| Touch/keyboard/reduced motion | Direct navigation, keyboard accessible, no automatic previews under reduced motion |
| Detail | Full-quality inline autoplay with sound when allowed, otherwise wait for Play, correct poster and date/time/camera/description; no public technical specs |
| Navigation | Previous/next and return preserve authorized ordering and origin state |
| People privacy | Signed-out HTML/JSON/metadata/options contain no tags, including tags on public clips |
| Range delivery | Valid GET/HEAD/206 and 416 behavior, correct bytes/headers; seek/replay works on representative browsers |
| Private authorization | All assets and ranges denied without valid session; logout/expiration enforced; no shared private cache |
| Publication transitions | Publish only with complete assets and date; archive/unpublish revokes anonymous and friend delivery |
| Visibility changes | All three assets moved safely; public authorization revoked, old objects/cache purged; injected failures recover |
| Delete | No orphaned references or public access; recoverable cleanup; other records unaffected |
| SEO/sharing | Published public clip pages in sitemap, selected poster used for sharing, private/draft excluded; revision updates |
| Cost/performance | Bounded indexed list/neighbor/media queries; no unnecessary full downloads; record actual D1 rows read and R2 operations |
| V1 regression | Existing roll views, gallery filters, color search, people search, photo ingestion, photo privacy, admin and sitemap still work |
| Deployment | Public/admin builds succeed; production config reviewed; backup/rollback and smoke-check instructions documented |

## 21. V2 Definition of Done

V2 is complete when the administrator can select multiple seven-second excerpts locally, assign visibility independently, ingest resumable drafts with automatically extracted metadata, curate posters/descriptions/people in the existing protected dashboard, and publish authorized clips to the month-grouped `/clips` archive. Static browsing, silent looping hover previews and full-quality detail playback with sound when allowed work on supported desktop/mobile browsers. Public/private/draft asset and metadata isolation is verified, including range delivery, publication and visibility changes. V1 remains functional, storage and database usage have been measured, and production deployment and recovery procedures are documented. Unified search, clip color palettes and final styling are not release blockers.

## 22. Future development (after V2 Clips)

- Unified search across photographs and clips, including decisions about shared versus media-specific filters, results layout and friend-only people matching.
- Clip color palette representation and extraction, if useful for unified search.
- Final visual refinement of the Clips index and detail pages.
- Interactive 3D camera models (previously contemplated for V2; deferred from this release), dedicated camera collection pages, advanced film stock comparisons, photograph similarity search, collective roll palettes, photography statistics, albums, advanced full-text search and browser-based photograph ingestion.

Future functionality shall build on existing infrastructure without requiring replacement of the V1 architecture.
