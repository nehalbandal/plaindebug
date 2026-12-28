# Deployment

The site runs on one Cloudflare Worker, `agent-devtools`, serving static files. It is built by Cloudflare Workers Builds from this repository.

`npm run build:all` builds every app and merges them into the root `dist/`, which `wrangler.jsonc` publishes.

## Dashboard settings

**Workers & Pages > agent-devtools > Settings > Build.** Production and "Preview base" (PR builds) are configured separately, and both must be checked.

| Setting | Production | Preview base |
| --- | --- | --- |
| Root directory | `/` | `/` |
| Build command | `npm run build:all` | `npm run build:all` |
| Deploy command | `npx wrangler deploy` | `npx wrangler preview` |

These live in Cloudflare, not in the repo. The table records what they should be; check the dashboard before assuming.

`wrangler preview` needs the `previews` block in `wrangler.jsonc`. Node's version comes from `.nvmrc`.

## Check after a deploy

CI runs `npm run check:publish` after the build. It reads `assets.directory` from `wrangler.jsonc` and fails if a page, or a file a page loads, is missing. CI also runs browser smoke tests against that build. Neither can see the dashboard settings, so after a deploy run them against the live address:

```sh
SMOKE_URL=https://your-live-address npm run test:smoke
```

## Incidents

### PR build: "assets.directory does not exist" (2026-12-28)

- **Cause:** Preview base had root directory `apps/web` and build command `npm run build`, so `dist/` was never created.
- **Still failing after fixing the settings:** each branch Preview keeps the settings it was created with. Pushing again, even an empty commit, does not refresh them.
- **Fix:** correct Preview base, then push under a new branch name.

### Live site: both tools returned 404 (2026-12-28)

- **Cause:** `assets.directory` had been changed to `./apps/web/dist` to get the PR build passing. That folder holds only the landing page.
- **Fix:** restore `./dist`. When a build fails, check the dashboard settings before changing the publish folder.

## References

- [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)
- [Builds API reference](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/ci-cd/builds/api-reference.mdx) (can update existing Previews)
