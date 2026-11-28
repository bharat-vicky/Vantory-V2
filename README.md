# Vantory

A career and recruitment platform for candidates, companies, and academic institutes. Built with Next.js 15, React 19, TypeScript, Tailwind CSS, Prisma 6, MongoDB, and Google Gemini.

Features include resume editing and PDF export, ATS analysis, job applications, AI mock interviews, preparation workspaces, institute analytics, and support tickets.

## Local setup

Use Node.js 22 and npm. Run `npm ci` for reproducible installs using the committed lockfile.

Copy `.env.example` to `.env` and replace placeholders locally. Never commit credentials.

- `MONGODB_URI`: authenticated MongoDB connection string, using Atlas or a self-hosted replica set. Prisma transactions require a replica set. URL-encode special characters in credentials.
- `JWT_SECRET`: a unique random secret of at least 32 characters.
- `NEXT_PUBLIC_APP_URL`: `http://localhost:3000` for development.
- Google OAuth, Gemini, and SMTP settings: configure these to enable corresponding features. Authentication emails require working SMTP.

Generate a secret locally:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Initialize the selected development database, then start the app:

```sh
npm run db:generate
npm run db:push
npm run dev
```

Prisma's MongoDB connector uses `db push`, rather than SQL migrations. Database backups are local-only and ignored.

## Checks before pushing

```sh
npm run security:check
npm run security:history
npm run typecheck
npm run lint
npm test
npm run build
npm audit
git status --short
git diff --cached --stat
```

The secret checker scans tracked and non-ignored files for common credential patterns and values from the local `.env`; `security:history` also checks reachable Git objects. It reports paths and credential names without printing values. Pattern checks cannot guarantee detection of every secret. If a credential was committed, rotate it and remove it from history before publishing.

Keep `.env.example`, this README, and technical documentation under `docs/` in the repository. Internal planning and research documents, credentials, local databases, build output, and agent configuration are ignored. Ignore rules do not remove earlier commits; previously committed documents remain available in history.

## Deploy to Vercel

1. Push the reviewed source and lockfile to GitHub, then import the repository into Vercel.
2. Select the **Next.js** framework preset, repository root, and **Node.js 22.x**. Use `npm ci` to install and `npm run build` to build. Keep default Next.js output settings; static export cannot serve this app's API routes.
3. Add environment variables in Vercel before building. Use separate databases and credentials for Preview and Production. Keep production credentials out of untrusted pull request previews.
4. Set `MONGODB_URI`, a random `JWT_SECRET`, and `NEXT_PUBLIC_APP_URL` with the exact HTTPS deployment domain. Configure Atlas network access and a database user with the permissions the app needs.
5. Set Google OAuth credentials and `GOOGLE_REDIRECT_URI` to `https://YOUR-DOMAIN/api/auth/google/callback`. Register that exact callback in Google Cloud. Use separately configured OAuth credentials for previews if needed.
6. Configure `GEMINI_API_KEY`, model names, and SMTP credentials. Set the support recipient and optional `SMTP_FROM`. Only public URLs and contact information belong in `NEXT_PUBLIC_*` variables; this prefix exposes values to browsers.
7. Run `npm run db:push` once from a trusted environment configured for the intended production database. Review schema changes before repeating it. The build generates Prisma Client; it does not change the schema.
8. Deploy and check registration/login, OAuth, password reset and verification emails, resume PDF export, ATS/AI requests, jobs, and support ticket delivery. `/api/health` checks app availability; it does not verify database or provider connectivity.

Optional code execution requires a separately hosted, patched Judge0 service with execution network access disabled. Configure `JUDGE0_URL` and `JUDGE0_TOKEN` only on the server. The rest of the platform, including quizzes, works without this service; code checks remain explicitly unavailable until it is configured.

For the owner's selected AWS deployment with the site, authenticated MongoDB replica set and Judge0 on one EC2 instance, see [the single-host deployment package](infra/single-host/README.md). That package keeps data and execution ports unpublished, bounds resources and leaves public ingress disabled until migration and verification. It is prepared configuration, not an already-completed server migration; the shared-host risk and lack of failover still apply.

### Production reliability checks

- Use `GEMINI_MODEL=gemini-3.5-flash-lite` and `INTERVIEW_MODEL=gemini-3.5-flash-lite`, or a reviewed model that is accessible to your API key. The previous `gemini-2.5-flash` default returned HTTP 404 for this project. The transport recovers unavailable legacy 2.5 models with the supported default and records the actual model in assessment metadata.
- Run `node scripts/check-platform-services.mjs` for safe configuration checks. `--list-models` queries supported model names; `--probe-ai` sends a tiny synthetic JSON request. `node --import tsx scripts/check-platform-services.mjs --probe-assessment` validates a synthetic SQL interview answer through the real transport and rubric. These probes use no candidate records but consume a small amount of API usage. Never print environment values or raw provider errors.
- Authentication throttling uses atomic `AuthRateLimit` records in MongoDB rather than instance-local counters. Prisma generation is required after pulling these changes; the normal build already does it. Run `node scripts/setup-rate-limit-index.mjs` once against the target database to create the TTL index for expired counters. This creates an index only in the rate-limit collection; it does not change user/resume/application records. The limiter works without the TTL index, but expired records otherwise need cleanup.
- Basic `/api/health` remains a process-availability check. `GET /api/internal/readiness`, protected by `Authorization: Bearer <CRON_SECRET>` with a secret of at least 32 characters, checks database reachability and reports integration configuration without exposing keys. A `configured_not_probed` integration status is not proof that its provider is healthy.
- `AI_REQUEST_FAILED` and `INTERVIEW_OUTPUT_REJECTED` logs contain failure categories and validation metadata, not candidate content. Use these to distinguish inaccessible models, quota/auth errors, timeouts, incomplete output and invalid response formats.
- Before production release, verify PDF exports and AI feedback in the deployed environment, install the rate-limit TTL index, and review the public data-use and usage-guideline pages with the platform operator. Those pages describe product behavior; commercial terms and a jurisdiction-specific retention policy still need operator review.

### Troubleshoot sign-in availability

`Sign-in is temporarily unavailable.` is the login route's generic HTTP 503 response for an unexpected server error. Invalid credentials produce HTTP 401 with a different message. Check the runtime error after `Login failed due to an unexpected server error.` in Vercel Logs to identify the failing dependency.

Run `npm run auth:check` on each local network. This read-only diagnostic loads environment files using Next.js rules and checks production JWT requirements, MongoDB SRV/TXT and host DNS, TCP reachability, and Prisma user/session reads. It never prints credentials or account data and does not test passwords, SMTP, or database writes. It tests the local configuration, not Vercel's deployed environment.

If only one network works, check Atlas Network Access for that network's public IP, DNS SRV resolution, and outbound MongoDB ports. For Vercel, allow the deployment's outbound addresses in Atlas; allowing only your laptop's IP is insufficient. Standard Vercel deployments use dynamic outbound IPs; MongoDB's [Vercel integration documentation](https://www.mongodb.com/docs/atlas/reference/partner-integrations/vercel/) describes the `0.0.0.0/0` access-list requirement for that setup. This permits connection attempts from any IPv4 address while database authentication remains required; use restricted access when your deployment provides fixed outbound IPs.

Confirm Production has the intended `MONGODB_URI` (including the correct database name), a valid random `JWT_SECRET`, and the HTTPS app URL. Redeploy after changing Vercel environment variables. Unverified accounts also require working SMTP to send verification links. Do not disable password checking or email verification to work around an unavailable dependency.

Support retries use an external scheduler that sends **POST** to `/api/internal/support-dispatch` with `Authorization: Bearer <CRON_SECRET>`. Use an independent random secret of at least 32 characters. Vercel Cron invokes routes using GET, so this POST endpoint cannot be scheduled directly with a Vercel cron entry.

The rate limiter stores counters in process memory. Limits are not shared across Vercel instances and reset on cold starts. Use a shared store before relying on strict global quotas or abuse protection.

### Verification and remaining limitations

The preparation checks passed all 126 unit tests, TypeScript checks, lint (with existing warnings), and a production build. The build ran locally on Node.js 20.15; use Node.js 22 for deployment and repeat external service checks there.

The production dependency audit reports zero vulnerabilities. The full audit still reports seven high severity findings through the unpatched `braces` dependency in Tailwind 3 and ESLint build tooling. Avoid `npm audit fix --force` without reviewing proposed framework and Tailwind major upgrades. Recheck advisories before deployment and plan the tooling upgrade or replacement.

Reference documentation: [Vercel Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [public framework environment variables](https://vercel.com/docs/environment-variables/framework-environment-variables), and [Vercel Cron](https://vercel.com/docs/cron-jobs).

### Authentication URLs in production
Set `AUTH_APP_URL=https://YOUR-PUBLIC-DOMAIN` on the server and `GOOGLE_REDIRECT_URI=https://YOUR-PUBLIC-DOMAIN/api/auth/google/callback`. Register the exact callback in the Google Cloud OAuth client. `AUTH_APP_URL` takes precedence over `NEXT_PUBLIC_APP_URL` for authentication redirects and verification/reset email links. Localhost values are development-only; public sign-in repairs stale local callbacks to the public app origin. If a canonical callback host differs from the current host, sign-in moves to that host before setting state cookies. OAuth cookies remain host-bound, HTTP-only and short-lived. Production emails fail safely when no public origin is available. Start a fresh sign-in after changing these settings; an old authorization code cannot repair the failed flow.

### Managed access and platform credits rollout
This rollout is disabled by default. Do not enable `MANAGED_ACCESS_ENABLED` until the owner and existing users have managed credentials. Back up the target database first, generate Prisma Client, and apply the additive schema/index changes with the reviewed `prisma db push` command against the intended target (never use force-reset or accept data loss). New unique indexes on credentials and operation IDs are required for concurrency safety.

Run `node --import tsx scripts/enroll-owner.mts` interactively on the operator's trusted machine. It pins the approved account to `vantory-owner`, verifies its existing password and a newly enrolled authenticator, revokes sessions, and writes an ignored `.env.owner` file. It does not promote the account into a broad legacy role. Transfer owner settings privately to the deployment; never print the file in assistant tools or commit it. Keep the authenticator secret in a password manager and protect the local file with owner-only filesystem permissions. The script refuses to overwrite existing enrollment. Operator-controlled environment/database access is needed for recovery; there is no public MFA reset endpoint.

At `/owner`, sign in with owner credentials and authenticator, create member accounts, allocate credits and save prices/caps. Owner checks use the pinned database user ID and a server-side MFA timestamp, expiring after 30 minutes. Legacy sessions without managed credentials fail authorization when managed access is enabled. Public signup and Google routes are blocked, but existing records are retained. Existing members require an administrator-issued managed ID before rollout; password and account administration never exposes stored hashes or plaintext passwords.

Pricing defaults: ATS 3, AI enhancement 2, career review 2, interview booking 10/18/25/35 for up to 10/20/30/60 minutes, reassessment 2, code execution 1. Quizzes, resume editing/export and applications remain free. Paid services default to paused until the owner enables them. User caps default to 50 credits per UTC day and 500 per UTC month; platform cap is 500 credits per UTC day. These are internal credits, not AWS money or provider spending caps.

Each charged API requires confirmation of its current price and a stable idempotency key. Reservations, wallet changes and counter updates share one database transaction; completed responses replay to the owning user. Failed responses return credits and quota. Uncertain operations stay pending and require owner review after 15 minutes; do not rerun them under a new key. Owner refunds are audited. Interview booking charges apply when the interview session is created; a later start/AI failure can require owner compensation. Existing interviews without a credit booking cannot start, answer or generate audio in managed mode. Provider replay rate limits still apply to interview speech. Credit controls do not replace AWS/Gemini billing limits.

Before activation, validate with an isolated replica-set database and synthetic accounts: owner enrollment and replay rejection; role access; concurrent low-balance requests; cross-instance caps; failed-provider refunds; idempotent retries; member cost confirmation; pending-operation review; suspension/session revocation; and all chargeable services. Unit tests simulate transactional failures but do not establish live MongoDB concurrency or production load capacity. Keep the existing deployment as the recovery path until these checks pass.

Run `node --import tsx scripts/check-managed-credits.mts --run-isolated` to exercise reservations, duplicate requests, global caps and refunds against real MongoDB transactions. It uses a randomly named synthetic QA database on the configured cluster and removes only that database afterward; it never targets the database named in the original URI. If cleanup fails, it prints the exact synthetic database name for operator cleanup. The cluster must permit creation of a separate database. This is a correctness check, not a load test.
