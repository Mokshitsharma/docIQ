# Workflow

Author: Mokshit Sharma

## Set up

```bash
cd backend && npm ci && cp .env.example .env
cd ../frontend && npm ci && cp .env.local.example .env.local
```

## Test

```bash
cd backend
npm test
npm run eval
npm run eval:check
npm run verify:e2e
```

## Branches

The current branch on 2026-11-06 is `hardening-gaps`. Release process: TBD – needs owner input.

## CI

No `.github/workflows` folder exists.

## From edit to deploy

Edit, run tests, commit and push. `render.yaml` describes a Render service. The actual deploy trigger: TBD – needs owner input.
