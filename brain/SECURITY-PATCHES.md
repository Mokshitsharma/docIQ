# Security patches

Author: Mokshit Sharma

## 2026-11-06

| File | Issue type | Fix |
|---|---|---|
| `frontend/package.json`, lock file | `next` critical and `postcss` high advisories | `next` 16.4.5, `postcss` 8.5.32 with an override. Frontend production audit now reports 0. |
| `.gitignore` | Sensitive and generated file types not fully covered | Added missing patterns, with `.env.example` and `.env.local.example` left tracked. |

No application code changed. Backend tests before and after: 63 passed, 0 failed.

## Secret scan

- Tracked sensitive files: none.
- `backend/.env` and `frontend/.env.local` are ignored by git and were not opened in the final review.
- No credential patterns matched in tracked files or history.

## Remaining risks

| Risk | Severity | Reason not fixed |
|---|---|---|
| Next.js moved from 14 to 16 without a build | High until built | Free memory was under 4 GB, so the frontend build was not run. Run `npm run build` in `frontend/`. To revert, restore `next`, `postcss` and `overrides` in `frontend/package.json` and the lock file. |
| `/metrics` has no authentication (`backend/src/index.js:65`) | Medium | Depends on whether the host restricts it. |
| `CORS_ORIGIN=*` reflects any origin and only logs a warning in production (`backend/src/index.js:34`) | Medium | Set an explicit value in production. Failing at startup would change behaviour. |
| `results/index.sqlite` is tracked | Low | See `_reports/docIQ_untrack.txt`; not run. |

## Keys to rotate

None exposed through git.

## Repository history

History holds 4 commits matching the attribution trailer search. Recommended mode: fresh.
