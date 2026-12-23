# MyloNex AWS deployment and verification

Last checked: 15 December 2026 (Asia/Kolkata).

**Scope update:** The user requires an AWS-hosted application stack. Follow [AWS-migration-plan.md](AWS-migration-plan.md) for the current migration order. The earlier Render-origin repair proposal is historical context, not the target architecture. Identity and storage are still Supabase dependencies until explicitly migrated; EC2/RDS alone do not constitute a complete AWS cutover.

### Confirmed Amplify routing failure

The user supplied `https://mylonexuser.amplify.app/auth/login`. Direct HTTP checks on 15 December confirmed `/` returns 200 HTML, while `/auth/login` returns 404 plain text `Not Found`. The frontend is deployed, but its client routes lack a SPA fallback.

Added `mylonex_fr/amplify.jsonc` with the existing Vite build settings and `"spa_fallback": "/index.html"`. This is the Gen 3 setting documented at https://docs.aws.amazon.com/amplify/latest/userguide/migrate-app.html. It preserves built-file routing and missing-asset 404s. Published the configuration to GitHub `main` as commit `b4be959` on 15 December. The GitHub connector write was rejected by integration permissions; the normal local Git push succeeded. Only the frontend configuration was committed.

After AWS sign-in, the console confirmed production deployment `vmqqzny8te` succeeded for `b4be959`, but routes still returned 404. The config inside `mylonex_fr` was insufficient for this Git-connected deployment. Added a repository-root `amplify.jsonc` containing the app name and SPA fallback, leaving console build settings intact, and pushed commit `e11ec46c3509cccbe511efdb19017d2bf5c09688`.

Verified live after that push: `/auth/login` and `/auth/signup` return 200; sign-in renders, survives reload and navigates to the signup form; unauthenticated `/buyer/dashboard` opens sign-in. No browser console errors were captured during those page checks. A nonexistent `.js` asset still returns 404, confirming assets are not blindly rewritten to HTML.

Separate remaining issue: the deployed `VITE_API_URL` points to Render. A preflight with the exact origin `https://mylonexuser.amplify.app` returns 204 but no `Access-Control-Allow-Origin`, so browser API requests remain blocked by CORS. Page routing is fixed; successful authentication and authenticated application actions have not been verified. Configure an approved API origin/proxy or finish AWS HTTPS integration before declaring full launch readiness.

## Current status

This records verified work, not a completed production cutover. The AWS frontend is deployed at `https://mylonexuser.amplify.app` and page routing is repaired. Do not treat a visible homepage or login form as proof that authentication, API access or database writes work.

| Component | Verified state |
| --- | --- |
| Existing frontend, `https://mylonexuser.vercel.app` | Homepage, sign-in, sign-in reload and signup render in a fresh browser session. No console errors observed during those checks. Login submission was not tested. |
| Main domain, `https://mylonex.com` | Displays “Access denied” and a temporary under-construction message. |
| AWS backend | `mylonex-api` systemd service active; local `/api/v1/health` returns `ok`; `/api/v1/ready` returns `ready`. |
| AWS public backend access | Backend binds to loopback port 4000. Nginx is inactive as of this check. Public HTTPS is not verified. |
| RDS | Backend readiness confirms a working database connection. |
| Amplify frontend | Deployed at `https://mylonexuser.amplify.app`; sign-in/signup rendering, sign-in reload and unauthenticated dashboard routing verified after repository-root SPA fallback fix. Render API CORS remains unresolved. |

## Architecture and deployment performed

The repository contains `mylonex_fr` (React/Vite) and `mylonex_br` (Fastify/TypeScript/Prisma). Authentication and file storage continue to use Supabase; application data was copied to RDS PostgreSQL. Existing Vercel/Render services were retained during migration.

AWS resources were created in Sydney (`ap-southeast-2`) because the account's Free Plan project was assigned to that region. No region/account upgrade was performed.

1. Created a private PostgreSQL 17 RDS instance, `mylonex-db`, with database `mylonex`. Selected a Single-AZ micro instance, 20 GiB encrypted storage, one-day backup retention and deletion protection. The account rejected the original longer backup retention setting.
2. Created Amazon Linux 2023 EC2 instance `mylonex-api`: t3.micro, 16 GiB encrypted gp3 disk, standard CPU credits and IMDSv2 required. Installed Node 24, Git, PostgreSQL client and Nginx; configured 2 GiB swap.
3. Restricted RDS TCP 5432 inbound access to the backend EC2 security group. RDS has no public access. SSH was restricted to the setup workstation's IP; a changed workstation IP may require an authorized update.
4. Fetched backend commit `89f42b791da782160c27ee03471ad2b7fe115369`. Installed dependencies, generated Prisma Client and compiled TypeScript successfully. A dependency audit reported four high findings in Prisma CLI dependencies; omission/pruning did not resolve all findings. No major Prisma upgrade was applied.
5. Exported the source database's public application schema and data into a private backup. Excluded public-schema recreation/comment and the Supabase-specific `rls_auto_enable()` helper for RDS compatibility. Restored the prepared SQL in one transaction.
6. Verified the snapshot's 29 application tables and 1,291 rows. This is a migration snapshot, not proof of synchronization with later writes to the old database. A final synchronization/cutover procedure remains necessary.
7. Created a dedicated `mylonex_app` runtime database role with application table/sequence permissions. Retained RLS and added policies scoped to this role. The application does not use the database master account.
8. Configured `/etc/mylonex/api.env` as root-owned mode 0600. Supabase credentials remain server-side. WhatsApp and Postmark delivery were disabled for AWS testing to avoid duplicate production notifications.
9. Configured the systemd service under the unprivileged `mylonex` user, running `/usr/bin/node-24 dist/index.js` from `/opt/mylonex/app/mylonex_br`, bound to `127.0.0.1:4000` with restart-on-failure.
10. Fixed Prisma's TLS trust configuration by selecting the Sydney RSA2048 RDS root certificate from the AWS trust bundle. Certificate verification remains enabled. The runtime URL uses the selected certificate at `/etc/mylonex/certs/rds-root.pem`.

## Frontend settings prepared

| Setting | Value |
| --- | --- |
| Repository/branch | `amitmylonex/mylonexuser`, `main` |
| Root | `mylonex_fr` |
| Framework | Vite |
| Install/build | `npm ci` / `npm run build` |
| Output | `dist` |
| Authentication configuration | Existing Supabase project; only URL and publishable key belong in frontend variables |
| API URL in prepared form | `https://mylonexuser.onrender.com` (existing backend, not EC2) |

The local frontend production build passed on 14 December. The Amplify form required a service role; no successful submission was recorded in this chat. Verify the actual deployed app rather than assuming the form settings are live.

## Diagnosing a homepage that works but other pages fail

The application uses real paths such as `/auth/login`, `/auth/signup`, `/auth/callback` and `/buyer/dashboard`. Its links can trigger full document requests. Static hosting must return `index.html` for application routes while serving assets normally.

If a direct `/auth/login` request returns a hosting 403/404 instead of the app shell, configure a **200 rewrite**, not a redirect, for SPA routes. Preserve API routes and static assets. This is a suspected failure mode until the affected deployment is tested; it was not reproduced on the existing Vercel address.

If the page renders but API requests fail, check the built `VITE_API_URL`, HTTPS, API health/readiness and CORS for the exact frontend origin. The existing Render backend did not return an allow-origin header for an arbitrary Amplify preview origin during the 14 December preflight check. Do not use plain HTTP APIs from an HTTPS page or expose port 4000 publicly as a workaround.

If password recovery or email confirmation fails, check Supabase's allowed redirect URLs for the final frontend domain and callback paths. Test with a designated test account; do not create production accounts or send real notifications merely to check page rendering.

## Remaining launch checks

### CORS remediation prepared on 15 December

The active Amplify frontend calls Render, not EC2. Render was running commit `44337f8` before this change and automatically began building `ae574ae565d508be0e59100dda05e9fd31bd2a6f` after it was pushed. That commit adds `ADDITIONAL_FRONTEND_ORIGINS`: exact origin validation, a shared buyer/supplier origin allowlist for CORS and write guards, and regression coverage for trusted/untrusted origins. Existing `FRONTEND_ORIGIN` continues to control primary callback URLs; `ADMIN_ORIGIN` is separate. Backend build passed; 20 relevant tests passed, with one database-dependent test skipped.

Prepared, but not yet saved, a single Render environment entry: `ADDITIONAL_FRONTEND_ORIGINS=https://mylonexuser.amplify.app`. Saving/redeploying awaits the action-time confirmation required by the browser tool's security-access policy. No secrets or existing environment values were changed. Verify preflight for both Vercel and Amplify, denial for an unrelated origin, API health/readiness, and real browser login after the change is saved and deployed. A prepared form is not a live fix.

- Obtain and test the actual AWS frontend URL; verify root, direct sign-in/signup, reloads, protected-route behavior and static assets.
- Configure a verified public HTTPS route to the AWS backend and the exact frontend CORS origin, then rebuild the frontend with the final API URL.
- Check Supabase callback configuration, login and authorized application actions with a test account.
- Plan final source-data synchronization, rollback and a controlled worker cutover before changing production traffic.
- Resolve or assess the dependency audit findings; verify the selected Amplify plan and AWS credit balance. EC2/RDS costs are separate from frontend hosting.

## Operations and private artifacts

Use the private deployment record in `.deployment-private/ec2/deployment-state.json` for resource IDs and connection details. Private backup/restore files are in `.deployment-private/rds-migration/`. These locations and SSH keys must remain excluded from Git. Never copy backend `.env`, RDS credentials or Supabase secret keys into frontend settings or this document.

On EC2, use `systemctl status mylonex-api`, `journalctl -u mylonex-api` and local health/readiness requests to diagnose service failures. Inspect logs privately because application errors can contain sensitive data. Take a backup before changing database contents. Do not use Prisma schema push to reconstruct the migrated production database.
