# LAKAY database phase 1 — test checklist

This checklist is for the additive schema update in this branch. It does not claim that the database has already been run or tested.

## Before changing a local database

1. Back up any existing local PostgreSQL database.
2. Check whether `prisma/migrations/` exists. The supplied ZIP had no committed migration history.
3. If this is a fresh database, create the first migration with `npx prisma migrate dev --name init`.
4. If the database already exists from `prisma db push`, do not run a new migration blindly. Use Prisma's baseline workflow after taking a backup.

## Static and build validation

```bash
npm ci
npm run db:format
npm run db:validate
npm run db:generate
npm run build
```

## Database and API smoke tests

```bash
docker compose up -d
npx prisma migrate dev
npm run db:seed
npm run start:dev
```

In another terminal:

```bash
curl http://localhost:3000/api/v1/health
curl "http://localhost:3000/api/v1/properties?listingType=RENT&rentalDurationType=MONTHLY"
```

Expected: health returns `{ "ok": true }`; the property endpoint returns a paginated `{ items, total, page, limit }` response.

## Functional checks to perform

- Create a rental listing without `rentalDurationType`: it should default to `MONTHLY` for compatibility with the existing prototype.
- Create a rental listing with `NIGHTLY`, `WEEKLY`, `MONTHLY`, `YEARLY`, and `FLEXIBLE`: each should persist and be filterable.
- Create a sale listing with rental-only fields: API should reject it.
- Set `minimumStayDays` greater than `maximumStayDays`: API should reject it.
- Approve a listing as an admin: status becomes `ACTIVE`, `listingReviewedAt` is set, `verified` remains false, and a `PropertyReview` row is created.
- Reject a listing as an admin: status becomes `REJECTED` and a `PropertyReview` row is created.
- Confirm non-admin users cannot access admin review endpoints.

## Not covered in this phase

The physical-property / advertisement split, location reference tables, PostGIS geography columns, conversations, support tickets, and verification-document storage remain future migrations. Keep the existing `Property` table intact until the coordinated refactor is prepared.
