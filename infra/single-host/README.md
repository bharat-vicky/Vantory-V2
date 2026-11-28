# Vantory, MongoDB and Judge0 on one AWS EC2 instance

Deployed on November 29, 2026 with HTTPS, the application, authenticated MongoDB, and private Judge0 services. Source collection counts, indexes and content fingerprints were checked before owner setup. Real code execution, credit concurrency, provider connectivity, and an independent database backup restore passed. Detailed evidence is in the private operator status file. The first scheduled EBS snapshot and automatic budget stop have not yet fired; their configuration was verified. These checks do not establish capacity for an unspecified crowd.

The owner explicitly selected one host after being told that Judge0 uses privileged containers. Docker networks and resource limits reduce accidental exposure and contention; they do not isolate a privileged sandbox escape from the site's database or credentials. Host failure takes down all services. A single-node replica set supports transactions but provides no database failover.

## Before server changes

Verify the current AWS plan, remaining credits, expiry and credit eligibility. Earlier trial notes do not establish today's status. Respect the owner's current credit and tax allowances, kept in the private operator status file. Do not upgrade the account to paid billing or assume budgets stop charges. Review costs before provisioning or resizing; an authorization limit is not an AWS-enforced cap.

Use a reviewed Ubuntu 22.04 x86_64 host with at least 8 GiB RAM, encrypted gp3 storage sized for the compiler image, MongoDB data and measured growth, and Docker Compose 2.30+. The old 2 GiB Judge0 instance is insufficient for this combined stack. Use Standard CPU-credit mode on a T instance. Keep IMDS disabled before allowing code execution, attach no AWS credentials/role accessible to that host, and expose only 80/443 publicly. Use temporary operator access with a restricted source; do not publish MongoDB, PostgreSQL, Redis, Judge0 or the app's port 3000. Review the existing shutdown timer before reusing the old host. No script here changes AWS settings or reboots the host.

Judge0 1.13.1 requires cgroup v1; follow its upstream Ubuntu procedure during a scheduled maintenance window. Run `bash infra/single-host/check-host.sh` afterward. Resolve any failures before startup. The image tags select fixed major versions (Judge0 is fixed to 1.13.1); record tested image digests for a production release and review security updates. Do not blindly upgrade database majors.

Keep IMDSv2 enabled with token required and hop limit 1 during the first Ubuntu boot so cloud-init can retrieve user data and the imported SSH key. Once bootstrap completes, it disables further cloud-init runs. Verify key-based SSH, then disable the metadata endpoint through EC2 and confirm the state before starting Judge0. Do not attach an instance role. Disabling metadata before the first boot prevents initialization.

If CloudShell is unavailable, EC2's launch console can still be used to prepare a direct deployment. `bootstrap-host.sh` is secret-free user data for a **new** Ubuntu 22.04 x86_64 host: it checks RAM, schedules the required compatibility reboot, resumes via systemd, and installs Docker from its official repository. It grants no IAM role or Docker-group membership, starts no application services, and installs a 24-hour staging shutdown timer. The stopped disk still consumes credits. Before production, replace that trial timer with an explicitly reviewed operating plan; do not silently disable it. Host provisioning still requires verified billing eligibility. Promotional credit terms exclude applicable transaction taxes; credits alone do not establish zero out-of-pocket billing.

## Private configuration and initialization

From the reviewed repository checkout on that host:

```sh
sudo python3 infra/single-host/prepare.py --domain YOUR.PUBLIC.HOSTNAME
```

The hostname must resolve to this server and cannot be the existing `vercel.app` hostname. Use a domain you control, or a temporary public-IP hostname for staging. Configuration is generated once under `/etc/vantory-single-host`, outside the checkout and image build context; reruns refuse to overwrite it. MongoDB uses a replica set with authentication, a separate application account with `readWrite` only on `vantory`, and a separate backup account. Judge0's PostgreSQL database is separate from Vantory's MongoDB.

Privately supply the existing Gemini key and desired model settings in `app.env`; never paste secrets into chat. Owner enrollment is separate and remains private. The generated app JWT key intentionally invalidates old sessions when the new host becomes active. Cloud voice and managed login start disabled. Preserve the old site's configuration for rollback. Environment files use Compose's raw format; do not add shell quoting around values.

For the commands below, the function avoids repeating private configuration paths:

```sh
dc() { sudo docker compose --env-file /etc/vantory-single-host/compose.env -f infra/single-host/compose.yaml "$@"; }
dc build app operations
dc up -d mongo
dc run --rm mongo-init
```

No public ingress starts yet. Do not use `docker compose config` without `--quiet` or `--no-env-resolution`: resolved output contains secrets. Do not start this project alongside the old Judge0 stack without reviewing port ownership, RAM, the old timer and volumes first. Separate project names prevent accidental reuse of existing database volumes.

## Move existing Atlas records

Do not initialize an empty replacement and silently lose existing accounts. Before copying, take and verify an Atlas backup and schedule a write freeze on the old site. Use MongoDB Database Tools to dump the selected source database as BSON and restore into the **empty** `vantory` target database, preserving ObjectIds and indexes. Store source credentials in a protected tools configuration file rather than command history or chat. Do not use `--drop`, `--force-reset`, or `--accept-data-loss`. Do not restore Atlas administrator/system databases or source users over the new service accounts. If the target contains application records, stop and investigate.

Compare per-collection counts and sample ownership relationships between source and target. Apply the reviewed additive schema and indexes:

```sh
dc run --rm operations npm run db:push
dc run --rm operations node scripts/setup-rate-limit-index.mjs
dc up -d app judge-db judge-redis judge0-server judge0-worker
```

Check MongoDB authentication, write permissions, replica-set elections, real concurrent low-balance credit requests, duplicate request replay and refunds. The app account intentionally cannot create sibling databases; the isolated QA database checker needs a separate temporary operator connection if used. Do not weaken the application user's role to make that check run.

Prisma schema synchronization does not preserve the custom MongoDB TTL index; recreate it with the command above after every `db:push`. The Judge0 entrypoint wrapper suppresses upstream environment dumping and submission debug logging. The app bundles its existing font assets locally so builds need no Google Fonts connection.

Complete private owner enrollment from the tools container after the approved owner record is migrated:

If the owner explicitly authorizes a forgotten-password reset before first enrollment, the operator may first run `node --import tsx scripts/reset-owner-password.mts --reset-approved-owner` interactively in the operations container. It accepts no password argument or environment value, requires a password of at least 12 characters, revokes old sessions and authentication links, and refuses to reset an already-enrolled owner. Never execute its interactive steps through assistant tools or capture its terminal output.

```sh
dc run --rm -it operations node --import tsx scripts/enroll-owner.mts
```

The authenticator secret appears only in the operator's private terminal. Its output file is `/etc/vantory-single-host/owner/.env.owner` on the host. Privately transfer those values to `owner.env`, keep managed access disabled while validating, issue managed IDs to existing members, then explicitly enable it and recreate the app. Do not run enrollment through assistant tools or expose its terminal output. Keep recovery material securely.

Enrollment now renders an offline QR code for the authenticator; no external QR service receives the key. With explicit authorization for an initial password reset, `scripts/enroll-owner.mts --reset-approved-owner-password` combines masked password confirmation with QR enrollment in one private flow. It refuses already-enrolled owners. Set `MANAGED_ACCESS_ENABLED=true` in the private `compose.env` after enrollment is verified; the app's Compose environment setting takes priority over the setup file's initial false value.

## Verify before publication

```sh
dc exec -T app node --input-type=module < infra/single-host/verify.mjs
```

Also verify actual login, owner MFA/replay rejection, all roles, account creation/reset/suspension, credits, PDF export, interview/preparation, applications and real browser microphone behavior. Health checks alone do not establish those functions or provider health. Validate Gemini quotas separately; platform credits are not an AWS/Gemini dollar cap.

Create and restore-test a MongoDB backup before DNS cutover:

```sh
dc run --rm backup
```

Backups use `mongodump --oplog` and include the administrative account metadata needed for a consistent restore. Each archive is checked with gzip and gets a SHA-256 checksum; that does not substitute for a restore test. Keep them private on encrypted storage. A backup on this same host is not disaster recovery: set up an encrypted off-host destination with verified billing eligibility, a retention policy and a tested restore procedure before production use. Off-host storage and automatic deletion are not configured here. Monitor disk use and backup failures; the backup refuses to start with less than 2 GiB free, but this is not a reservation of disk space.

After a successful backup and restore test, schedule daily backups if the checkout is at `/opt/vantory` (adjust both unit paths first if it is elsewhere):

```sh
sudo install -m 644 infra/single-host/vantory-backup.service infra/single-host/vantory-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vantory-backup.timer
```

The timer runs near 02:15 UTC and catches up after a reboot. Check `systemctl status vantory-backup.timer` and protected service logs. It is only activated by the explicit commands above, not by building or starting the app.

Only after these checks, owner setup and current credit protection are verified:

```sh
dc --profile public up -d proxy
```

Caddy obtains HTTPS certificates for the configured hostname. Keep Atlas and the previous deployment intact through a rollback window. Switch DNS only after verification; once writes reach the new database, rollback requires reconciling those new records rather than simply switching back. Do not delete old resources automatically.

The current Vercel configuration redirects all paths to the AWS hostname, preserving the old URL as an entry point. It is a temporary redirect so rollback does not depend on a permanently cached destination. Update its destination when a custom domain is configured. The standalone AWS server does not use `vercel.json`.

The owner approved replacing the 24-hour staging stop with two AWS Budgets stop actions monitoring gross usage and service charges after credits, both before taxes. Thresholds and notification addresses are kept privately. A service-only role can stop this EC2 instance through SSM; it cannot start or terminate instances. Billing data is delayed, and storage, Elastic IP and snapshots still accrue after a stop: these controls are not a guaranteed billing cap. Standard CPU-credit mode remains enabled. Consistent daily MongoDB backups and daily encrypted EBS snapshots retaining three copies are configured.

One Judge0 worker, a bounded queue, per-execution CPU/memory/time/process limits, container memory/CPU bounds and rotating logs constrain resource consumption. They are not proof of capacity for a crowd. Load-test with a stated concurrency target before launch, watch latency/RAM/disk/CPU-credit exhaustion, and reject excess work gracefully. High availability and horizontal scaling require more than one server.

References: [Judge0 release and host requirements](https://github.com/judge0/judge0/releases/tag/v1.13.1), [MongoDB replica-set authentication](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set-with-keyfile-access-control/), [Prisma MongoDB requirements](https://www.prisma.io/docs/orm/v6/overview/databases/mongodb), [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output).
