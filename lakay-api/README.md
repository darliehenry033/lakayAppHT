# LAKAY API

NestJS + Prisma + PostgreSQL backend for the LAKAY marketplace (REST, `/api/v1`). Anyone can browse; signed-in users can list properties, upload photos, save favorites and send inquiries to owners; admins review new listings.

## Run it locally

```bash
cp .env.example .env
docker compose up -d          # PostgreSQL (PostGIS image) + MinIO (S3-compatible photo storage)
npm install
npx prisma migrate dev --name init
npm run db:seed               # admin@lakay.local, owner@lakay.local, 12 sample listings
npm run start:dev             # http://localhost:3000/api/v1/health
```

Seeded passwords come from `SEED_PASSWORD` in `.env`. Change it, and both JWT secrets, before deploying anywhere.

## Endpoints

| Area | Endpoint |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` |
| Browse (public) | `GET /properties?listingType&propertyType&rentalDurationType&department&commune&q&currency&minPrice&maxPrice&bedrooms&furnished&sort&page&limit`, `GET /properties/:id` |
| Owners | `POST /properties`, `GET /properties/mine`, `PATCH /properties/:id`, `DELETE /properties/:id` |
| Photos | `POST /uploads/presign` returns `{url, fields, key}`; the browser POSTs the file to `url` with `fields`, then sends `imageKeys: [key]` when creating or editing a listing |
| Favorites | `POST /favorites`, `GET /favorites`, `DELETE /favorites/:propertyId` |
| Inquiries | `POST /inquiries`, `GET /inquiries/sent`, `GET /inquiries/received`, `PATCH /inquiries/:id/status` |
| Admin | `GET /admin/properties/pending`, `PATCH /admin/properties/:id/review` with `{decision: "APPROVE" | "REJECT", note?}` |

New listings start as `PENDING` and only appear in public search once an admin approves them. An owner who edits a listing's content sends it back to review. Rental listings default to `MONTHLY` for compatibility with the current HTML prototype; the API also accepts `NIGHTLY`, `WEEKLY`, `YEARLY` and `FLEXIBLE`. Listing publication approval is recorded separately from owner/property verification. Admin review decisions are stored in `PropertyReview` history. Photo uploads are limited to JPEG/PNG/WebP, 5 MB each, enforced by the storage policy, and a user can only attach keys under their own folder.

## Database improvements in progress

The current schema remains backward-compatible with the existing API while adding:

- Rental duration (`NIGHTLY`, `WEEKLY`, `MONTHLY`, `YEARLY`, `FLEXIBLE`), minimum/maximum stay, deposit amount and availability date.
- A distinct `VerificationStatus`; the legacy `verified` boolean remains temporarily for compatibility and must not be interpreted as ownership proof.
- Append-only `PropertyReview` records so publication decisions have a reviewer and timestamp history.
- Search filtering by rental duration and supporting indexes.

The next planned database refactor is to separate the physical `Property` record from one or more `PropertyListing` advertisements. That is intentionally not part of this additive step because it requires coordinated changes to properties, favorites, inquiries, seed data and the HTML/API contract. Do not manually rename or drop the current `Property` table before that migration is prepared.

## Validation and local testing

After installing dependencies and setting `.env`:

```bash
npm run db:format
npm run db:validate
npx prisma migrate dev --name init
npm run db:generate
npm run build
npm run db:seed
npm run start:dev
```

Then check `GET http://localhost:3000/api/v1/health` and browse `GET http://localhost:3000/api/v1/properties`. This project currently has no committed migration history; if your local database was previously created with `prisma db push`, back it up before adopting Prisma Migrate and follow Prisma's baseline workflow rather than blindly running the migration command.

## Status of this code

Written and type-checked against everything except the Prisma-generated types, which could not be generated in the sandbox it was written in. It has not been run against a database. Expect to fix small things on first run (`npx prisma generate` and `npm run build` will show them).

## Not built yet

Messaging threads, notifications, support tickets and listing reports, email verification and password reset, refresh-token revocation, accent-insensitive search (enable the `unaccent` extension), map/radius search (PostGIS is in the Docker image; latitude and longitude are stored as plain numbers for now), cleanup of deleted photos in storage, automated tests.

## Deploying

Any host that runs Node and PostgreSQL works (Railway, Render, Fly.io plus Neon or Supabase). Use S3, Cloudflare R2 or similar for photos: set `S3_ENDPOINT`, `S3_BUCKET`, the keys, and `S3_PUBLIC_BASE_URL`, and allow CORS on the bucket for your site. Set `CORS_ORIGINS` to your web and app domains.

## Connecting the LAKAY page

The prototype page keeps listings in a shared test database. To switch it to this API, replace its `db` calls with `fetch` calls to the endpoints above; the listing fields line up with the Prisma schema.
