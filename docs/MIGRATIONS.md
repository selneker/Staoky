# Migrations

Schema changes use **drizzle-kit** with SQL files committed in `drizzle/`.
Migrations are forward-only: never edit an applied migration, add a new one.

## 1. Workflow (development)

```bash
# 1. Edit src/db/schema.ts
# 2. Generate SQL + snapshot
npm run db:generate        # writes drizzle/000N_*.sql and updates meta/
# 3. Review the SQL (drizzle-kit can guess wrong on renames/drops)
# 4. Apply to the development Neon branch
npm run db:migrate
# 5. Run the tests against the test branch (after applying there too)
npm run typecheck && npm test
```

The migration table is `drizzle.__drizzle_migrations`; `db:migrate` applies
only what is missing and is safe to re-run.

## 2. Branch strategy on Neon

| Branch | Migration action |
| --- | --- |
| `development` | `npm run db:migrate` locally after generation |
| `test` | apply once before the first integration run, and again after every schema change |
| `main` (production) | applied deliberately during a deploy window |

For a schema change:

1. Create a Neon branch from `main` to rehearse: apply the migration, run
   `npm run test:integration` against it.
2. Merge the code and the migration file in the same change.
3. Deploy the Worker **after** the migration is applied if the migration is
   additive; if the code requires the new schema, apply first, then deploy.
4. Never deploy code that expects a column the database does not have yet.

`test` and production both start empty except for migrations; they are not
clones of development data (use `neon branches create --branch development`
if you need a data clone for debugging, but never point tests at it).

## 3. Writing safe migrations

Postgres DDL is mostly transactional, but on a live table prefer expand →
migrate → contract:

1. **Expand**: add nullable columns, new tables, new indexes
   (`CREATE INDEX CONCURRENTLY` cannot run inside a transaction; drizzle-kit
   emits plain `CREATE INDEX` — for large tables, run the concurrent version by
   hand and mark the migration as applied).
2. **Deploy** code that writes both old and new shapes.
3. **Backfill** in batches (a script or SQL), not in one statement.
4. **Contract**: drop the old column/table in a later migration, after the
   previous deploy is stable.

### Enum changes

Adding a value: `ALTER TYPE … ADD VALUE 'X'` is fine in Postgres 12+ but cannot
run inside the same transaction that uses the new value — split it into its own
migration if needed. Removing a value requires recreating the type; do it in a
separate, reviewed migration.

### Renames

drizzle-kit asks interactively or generates a drop+add. A drop deletes data.
Prefer `ALTER TABLE … RENAME COLUMN` written by hand in the generated SQL, then
update `src/db/schema.ts`.

### Constraints and indexes on existing data

Check for violations first:

```sql
SELECT count(*) FROM orders WHERE supplier_reference IS NULL;
```

If a `NOT NULL` or unique index would fail, backfill first, then add it.

## 4. Production procedure

```bash
# from a trusted machine, with the production DATABASE_URL in the environment
DATABASE_URL='postgresql://…' npm run db:migrate

# verify
psql "$DATABASE_URL" -c "select * from drizzle.__drizzle_migrations order by created_at desc limit 5;"
```

Notes:

- `db:seed` refuses production. Create plans/games via the admin API instead.
- Take note of the Neon PITR window before a destructive migration; a restore
  is the only rollback for a dropped column.
- Do not run migrations from the Worker: it has no shell, and the runtime
  should never hold DDL privileges.

## 5. Rollback

There is no automatic down migration. To undo:

- **Additive changes** (new column/table/index): safe to leave; deploy the
  previous Worker version.
- **Data-destroying changes**: restore the branch to a point in time *before*
  the migration in Neon, then re-apply the migrations that should remain. This
  loses everything written after that point, so prefer expand/contract.
- **Bad deploy without schema change**: redeploy the previous version with
  `wrangler rollback` / the Cloudflare dashboard.

## 6. Checklist for every schema change

- [ ] `src/db/schema.ts` updated and typecheck passes
- [ ] Generated SQL reviewed (no accidental drop)
- [ ] Migration applied to `development`
- [ ] Migration applied to `test`, integration suite green
- [ ] Migration rehearsed on a branch from `main`
- [ ] Migration and code merged together
- [ ] Production migration applied and recorded before deploying code that
      needs it
- [ ] Backup/PITR window confirmed for destructive changes

## 7. Passwordless authentication migration (0001)

`0001_dapper_mephistopheles.sql` switches the identity model:

- creates `auth_challenges` and the `auth_method` / `auth_purpose` enums;
- adds `sessions.token_hash` and **deletes existing session rows** (the old
  refresh tokens are meaningless under cookie sessions — everyone signs in
  again);
- drops `customers.password_hash`, `admin_users.password_hash`,
  `admin_users.totp_secret`, `admin_users.totp_confirmed_at`;
- drops `auth_tokens` and the `token_kind` enum;
- makes `customers.phone` and `customers.full_name` nullable (signup is
  email-only; the profile fills them in later).

Because the drop columns are destructive, deploy the migration and the new
code together. If the migration must be reverted, restore the branch with Neon
point-in-time restore — a down migration would not recreate password hashes.
