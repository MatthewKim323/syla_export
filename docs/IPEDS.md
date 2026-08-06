# IPEDS institution directory

Syla uses a local snapshot of the U.S. Department of Education's Integrated
Postsecondary Education Data System for school autocomplete and academic
calendar suggestions.

## Sources

- `HD{year}.zip`: institution identity, aliases, location, website, and type
- `IC{year}.zip`: predominant academic calendar (`CALSYS`)
- Join key: `UNITID`

The import is pinned to collection year 2024 by default. IPEDS labels that
release as 2024-25. The files are downloaded directly from NCES and are not
checked into this repository.

## Refresh

Apply database migrations first, then run:

```sh
cd apps/web
pnpm ipeds:sync
```

Use `pnpm ipeds:sync -- --dry` to download, parse, and validate without touching
the database. Pass `--year=2025` after NCES publishes both matching files.

The importer stages and validates the complete snapshot inside one transaction.
It upserts by `UNITID`, marks older rows non-current, and never deletes an
institution that an existing user may reference. Each completed refresh is
recorded in `institution_directory_releases`.

## Calendar handling

`CALSYS=1` and `CALSYS=2` map directly to semester and quarter. Other reported
systems remain unresolved in Syla's binary product model, so onboarding asks the
student to choose. The student always confirms the suggestion before it becomes
canonical for billing and term language.
