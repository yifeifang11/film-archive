# Film Archive — Technical Product Requirements Document

| Version | Status | Project |
|---|---|---|
| 1.1 | V1 deployed | Personal Film Photography Archive |

---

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

Interactive 3D camera models are reserved for V2.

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

## 18. Future Development — V2

Potential extensions include:

- Video ingestion and playback
- Interactive 3D models of cameras owned by the administrator
- Dedicated camera collection pages
- Advanced film stock comparisons
- Photograph similarity search
- Collective color palettes for entire rolls
- Photography statistics and visualizations
- Albums and curated collections
- Advanced full-text search
- Browser-based photograph ingestion

V2 functionality shall build on the existing application, database and storage architecture without requiring a replacement of the V1 infrastructure.
