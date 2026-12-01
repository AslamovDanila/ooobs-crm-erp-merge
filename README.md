# CRM + 1C client merge (OOOBS test task)

Transitively merges CRM leads (`/api/v3/crm`) and 1C clients (`/api/v3/erp`),
normalises contacts, drops spam / contactless records and keeps shared
("service") contacts out of the merge.

**Live JSON:** https://aslamovdanila.github.io/ooobs-crm-erp-merge/result.json

Alias endpoint: https://t9hf7l.csb.app/result (same payload, `application/octet-stream`).

## Result

| metric | value |
| --- | --- |
| `crm_fetched` | 17 |
| `erp_fetched` | 11 |
| `records_dropped` | 5 |
| `duplicates_merged` | 7 |
| `unique_clients` | 16 |

All pages were fetched (`total_pages` = 4 for CRM and 3 for 1C).

Service contacts that were **not** used for merging and were removed from the
output:

```
+74951234567
info@bestcompany.ru
```

## How it works

1. **Fetch** every page of both sources, sending `X-Auth-Token` (env
   `OOOBS_TOKEN`, fallback `ooobs-task-2026`).
2. **Normalise**
   - phone: digits only; `8XXXXXXXXXX` and `XXXXXXXXXX` are converted to
     `+7XXXXXXXXXX`; anything that is not 11 digits starting with `7`
     is rejected (`123`, `не указан`, `abc`);
   - email: `trim().toLowerCase()` plus a basic syntax check.
3. **Drop before merging**
   - CRM records with `status: "spam"` (two bot leads);
   - records that have neither a valid phone nor a valid email
     (`L9`, `L12`, `C7`).
   - Total dropped: **5**.
4. **Detect service contacts.** A contact is considered shared when it occurs
   on 3+ records **and** those records fall apart into 3+ groups once that
   contact is ignored. This distinguishes a company switchboard
   (`+74951234567`, used by four employees with four different personal
   emails) or a generic mailbox (`info@bestcompany.ru`, used by three guests
   with three different phones) from a genuinely personal contact. For
   example `ivan@x.ru` also appears 3 times, but two of those records share
   the same personal phone, so it is not a service contact and the person is
   merged.
5. **Merge** the remaining records with union-find, transitively, by any
   phone/email intersection, across both sources.
6. **Build each client**
   - `name` from the record with the freshest `updated_at` / `changed`;
   - `amount` = sum of all CRM `amount` and 1C `balance`;
   - unique phones/emails with service contacts excluded;
   - sorted `sources` (`crm` / `erp`);
   - clients are sorted by name so repeated runs are byte-for-byte identical
     (idempotent, no duplicates are created).

## Project layout

```
lib/aggregate.js      normalisation, service-contact detection, merge
server.js             plain Node server -> GET /result
api/result.js         Vercel serverless handler
vercel.json           rewrites /result -> /api/result
scripts/build.js      regenerates result.json
result.json           idempotent snapshot used as fallback / static hosting
index.html            static landing page (GitHub Pages)
test/merge.test.js    assertions for stats, traps, amounts, idempotency
```

## Run locally

```bash
npm start            # http://localhost:3000/result
npm run build        # refresh result.json
npm test             # unit + integration assertions
```

No third-party dependencies are required (Node 18+).

## Deploy

The repository is ready for Vercel/Render:

- Vercel: import the repo, the `/result` rewrite serves `api/result.js`.
- Render/Railway/Fly: start command `node server.js`, health check `/health`.

The token is read from `OOOBS_TOKEN` (see `lib/aggregate.js`); it is not
committed to any secret store, the fallback is only the public demo token from
the task statement.
