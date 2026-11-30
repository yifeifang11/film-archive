# Film Archive — Technical Product Requirements Document

**Version:** 1.0  
**Status:** Draft  
**Project:** Personal Film Photography Archive  
**Release:** V1

---

## 1. Product Overview

Film Archive is a personal photography website designed to showcase, organize and preserve a growing collection of film photographs.

The website will provide a photography-first browsing experience, allowing visitors to explore photographs through their associated metadata, descriptions and color palettes. A shared password will grant friends access to additional photographs that are not intended for public viewing.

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

- Photography gallery
- Individual photograph pages
- Responsive image delivery
- Photograph descriptions and metadata
- Automatic color palette extraction
- Text-based search
- Metadata-based filtering
- Color-based filtering
- Shared-password authentication
- Public and private image storage
- Local photograph ingestion pipeline
- Administrative dashboard
- Bulk metadata editing
- Publication management
- Browser and CDN caching

### 4.2 Out of Scope — V1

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
- Implement pagination or incremental loading.
- Allow visitors to select a photograph to open its individual page.
- Display only photographs the visitor is authorized to access.
- Support chronological sorting.

**Acceptance criteria**

- Visitors can browse the collection without downloading the entire archive.
- Photographs are displayed without unintended cropping or distortion.
- Private and unpublished photographs are excluded from unauthorized gallery responses.
- The gallery functions on desktop and mobile devices.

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
- Previous and next photograph navigation
- Link back to the gallery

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

`/gallery?camera=canon-ae1&film=portra-400&year=2026`

**Acceptance criteria**

- Visitors can apply and remove multiple filters.
- Filtered results reflect all active criteria.
- Refreshing the page preserves URL-based filter state.
- Filter options, counts and results do not reveal private metadata to unauthorized visitors.

### FR-05 — Color Palette Extraction

The local ingestion pipeline shall automatically extract dominant colors from each photograph.

**Requirements**

- Use the `extract-colors` library for color quantization.
- Downsample photographs before color analysis.
- Extract representative hexadecimal color values.
- Calculate the approximate proportion of each dominant color.
- Store the resulting palette in D1.
- Display the palette on individual photograph pages.

The palette should initially contain up to six representative colors.

Palette extraction shall occur during ingestion rather than during visitor requests.

### FR-06 — Color-Based Filtering

Visitors shall be able to discover photographs containing particular dominant colors.

**Requirements**

- Provide a selection of common color categories or a color picker.
- Compare the selected color against stored photograph palettes.
- Support approximate color matching rather than requiring identical hexadecimal values.
- Consider the proportional coverage of matching colors.
- Combine color filtering with metadata and text filters.

The initial implementation should use a perceptual color distance metric, such as distance in OKLab color space.

The matching threshold and minimum color coverage shall be configurable.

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

A proposed session lifetime is seven days.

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

`npm run upload -- "$HOME/Desktop/Film Photos/Roll 001"`

The script should support a `private/` subdirectory within each roll directory for photographs requiring password protection.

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

Such photographs will not appear in the gallery while in draft status, but their underlying public image URLs may remain accessible. Photographs requiring confidentiality must be uploaded to private R2 from the beginning.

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
| React | Interactive UI and administrative dashboard |
| Cloudflare Workers | Application execution and hosting |
| Cloudflare D1 | Relational metadata database |
| Cloudflare R2 | Photograph object storage |
| Cloudflare CDN | Public photograph delivery and caching |
| Cloudflare Access | Administrative authentication |
| jose | Session token signing and verification |
| Wrangler | Cloudflare development and deployment |

Drizzle ORM and Zod may be introduced for type-safe database access and input validation respectively.

### 6.3 Rendering Strategy

The application shall use a hybrid rendering strategy.

| Page | Rendering strategy |
|---|---|
| Homepage | SSG if independent of visitor authentication |
| About page | SSG |
| Gallery | SSR |
| Individual photograph | SSR |
| Roll gallery | SSR |
| Search results | SSR |
| Administrative dashboard | Authenticated page with React interactivity |

Astro shall execute server-side rendering within Cloudflare Workers through the Cloudflare adapter.

The browser shall receive generated HTML containing photograph URLs rather than embedded photograph binaries.

React hydration shall be limited to components requiring client-side interactivity.

### 6.4 Public Image Delivery

Public photographs shall be served directly from public R2 through a custom domain and Cloudflare CDN.

Example:

`https://photos.example.com/photo-id/medium.webp`

Request sequence:

1. Browser requests a gallery page.
2. Worker queries D1 for authorized photograph metadata.
3. Astro generates HTML containing image URLs.
4. Browser requests public images through the CDN.
5. CDN returns cached images or retrieves them from public R2.

Public image delivery shall not require application Worker execution.

### 6.5 Private Image Delivery

Private photographs shall be served through an authenticated Worker endpoint.

Example:

`https://example.com/api/images/photo-id/large`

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
| frame_number | INTEGER | Optional frame number |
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

The separate color table supports color filtering without requiring repeated parsing of JSON palettes.

### 8.6 Relationships

- One camera may be associated with many rolls.
- One film stock may be associated with many rolls.
- One roll may contain many photographs.
- One photograph may contain multiple dominant colors.

Camera and film stock metadata shall be inherited through the photograph's associated roll.

### 8.7 Database Requirements

- Enforce foreign key relationships.
- Use parameterized SQL queries.
- Maintain schema migrations.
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
| GET | `/api/photos` | Retrieve authorized photograph metadata |
| GET | `/api/photos/:id` | Retrieve individual photograph metadata |
| GET | `/api/filters` | Retrieve authorized filter options |
| GET | `/api/images/:id/:size` | Retrieve an authorized private image |
| POST | `/api/auth/login` | Verify shared password |
| POST | `/api/auth/logout` | Clear authentication cookie |

Gallery SSR may query the shared database access layer directly rather than making HTTP requests to its own API.

### 9.2 Administrative Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/admin/ingest` | Register ingested photographs |
| GET | `/api/admin/photos` | Retrieve administrative photo records |
| PATCH | `/api/admin/photos/:id` | Update photograph metadata |
| PATCH | `/api/admin/photos/bulk` | Perform bulk metadata updates |
| POST | `/api/admin/publish` | Publish selected photographs |
| POST | `/api/admin/archive` | Archive selected photographs |
| PATCH | `/api/admin/photos/:id/visibility` | Change photograph visibility |
| DELETE | `/api/admin/photos/:id` | Delete photograph |
| POST | `/api/admin/rolls` | Create roll |
| POST | `/api/admin/cameras` | Create camera |
| POST | `/api/admin/film-stocks` | Create film stock |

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

These durations are initial configuration targets.

Public image responses:

`Cache-Control: public, max-age=86400, s-maxage=2592000`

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

## 13. Proposed Repository Structure

```text
film-archive/
├── src/
│   ├── pages/
│   │   ├── index.astro
│   │   ├── about.astro
│   │   ├── gallery.astro
│   │   ├── photos/
│   │   │   └── [id].astro
│   │   ├── rolls/
│   │   │   └── [id].astro
│   │   ├── admin/
│   │   │   └── index.astro
│   │   └── api/
│   │       ├── auth/
│   │       ├── photos/
│   │       ├── images/
│   │       └── admin/
│   ├── components/
│   │   ├── gallery/
│   │   ├── filters/
│   │   ├── admin/
│   │   └── ColorPalette.astro
│   ├── layouts/
│   ├── lib/
│   │   ├── auth/
│   │   ├── db/
│   │   ├── storage/
│   │   ├── colors/
│   │   └── validation/
│   ├── types/
│   ├── styles/
│   └── middleware.ts
├── scripts/
│   ├── upload.ts
│   ├── resize.ts
│   ├── palette.ts
│   └── checksum.ts
├── migrations/
├── tests/
├── public/
├── astro.config.mjs
├── wrangler.jsonc
├── package.json
├── .gitignore
└── README.md
```

---

## 14. Implementation Roadmap

### Phase 1 — Infrastructure and Foundation

- Initialize Astro and TypeScript project.
- Configure React integration.
- Configure Cloudflare adapter and Wrangler.
- Create D1 database.
- Create public and private R2 buckets.
- Implement database migrations.
- Configure development and production environments.

**Deliverable:** Functional application deployed to Cloudflare Workers.

### Phase 2 — Photograph Ingestion

- Implement local Node.js upload script.
- Integrate Sharp.
- Integrate extract-colors.
- Generate responsive image variants.
- Implement duplicate detection.
- Implement visibility selection.
- Upload image variants to R2.
- Register draft metadata in D1.
- Implement ingestion failure recovery.

**Deliverable:** Reliable local-to-cloud photograph ingestion pipeline.

### Phase 3 — Core Photography Website

- Implement gallery.
- Implement individual photograph pages.
- Display photograph metadata.
- Display extracted color palettes.
- Implement responsive images.
- Implement pagination and lazy loading.
- Configure public image CDN delivery.
- Configure browser caching.

**Deliverable:** Functional public photography archive.

### Phase 4 — Search and Filtering

- Implement description search.
- Implement camera filtering.
- Implement film stock filtering.
- Implement roll filtering.
- Implement date filtering.
- Implement color-based filtering.
- Support combined filters and URL-based state.

**Deliverable:** Searchable and filterable photography collection.

### Phase 5 — Authentication and Privacy

- Implement shared-password verification.
- Implement signed session cookies.
- Implement authentication middleware.
- Implement rate limiting.
- Implement private image delivery.
- Enforce metadata authorization.
- Test private photograph isolation.

**Deliverable:** Secure friend-only photograph access.

Private photographs shall not be made available through the deployed application before this phase is complete.

### Phase 6 — Administrative Dashboard

- Configure Cloudflare Access.
- Implement React administrative dashboard.
- Implement draft photograph inbox.
- Implement metadata editing.
- Implement bulk metadata assignment.
- Implement publication management.
- Implement visibility changes.
- Implement photograph deletion.

**Deliverable:** Complete photograph management workflow.

### Phase 7 — Testing and Release

- Conduct functional testing.
- Conduct authentication and authorization testing.
- Evaluate image quality.
- Evaluate mobile performance.
- Verify caching configuration.
- Verify upload recovery.
- Test backup and restoration procedures.
- Configure production domain.
- Deploy V1.

**Deliverable:** Production-ready Film Archive V1.

---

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