# Deployment

TrustGuard runs on free tiers only. This page covers how each piece is deployed. Environment variables and account setup are in [environment.md](environment.md).

| Piece | Where | Deploys from |
|---|---|---|
| Web app and API (`apps/web`) | Vercel, Hobby plan | Git push |
| Database | Supabase, free plan | Migrations run by hand |
| Worker, checker and proxy | Oracle Cloud Always Free VM | Docker Compose, not deployed yet |

## Web app on Vercel

The Vercel project is owned by the GitHub account that owns the repo, since Vercel can only import repos its GitHub app can see.

### Project settings

| Setting | Value |
|---|---|
| Root Directory | `apps/web` |
| Framework Preset | Next.js |
| Install / build commands | Vercel defaults. It installs from the repo root because of the pnpm workspace. |
| Node.js Version | 24.x |
| Production branch | `main` (see the note below) |

Environment variables: the six listed in [environment.md](environment.md), with a production `AUTH_SECRET` that is different from any local one. `AUTH_TRUST_HOST` is not needed on Vercel.

### Production branch during a phase

Work for each phase happens on a `phase-N` branch and only reaches `main` when the phase is done. Production tracks `main`; each `phase-N` branch gets Vercel preview deployments. Before phase 1 was merged, `main` didn't contain the app at all, so production temporarily tracked `phase-1` (Settings, Environments, Production, Branch Tracking) and was switched back to `main` after the merge.

Vercel's Root Directory picker on the import screen only lists folders that exist on the default branch. If the folder isn't on `main` yet, import with the default root, let the first build fail, then type `apps/web` into Settings, Build and Deployment, Root Directory, which accepts any path.

### OAuth callbacks

Production needs its own GitHub OAuth app, because a GitHub OAuth app takes a single callback URL:

- Homepage: `https://<production domain>`
- Callback: `https://<production domain>/api/auth/callback/github`

The Google client is shared with local development. Add the production domain as an authorized origin and `https://<production domain>/api/auth/callback/google` as a redirect URI.

## Worker, checker and proxy

These run with Docker Compose on an Oracle Cloud Always Free VM. Compose publishes no ports, so only SSH needs to be reachable.

Oracle often answers "Out of capacity" for the free shapes; try again later. Meanwhile any machine with Docker 28 or newer can run the same stack from the repo with `docker compose --env-file apps/web/.env.local up -d --build`. It only connects out, and it restarts whenever Docker does, so scans work while that machine is on.

1. Create an instance with shape `VM.Standard.A1.Flex`, 2 OCPUs and 12 GB of memory (at least 2 OCPUs, because the checker asks for 2 CPUs), image Canonical Ubuntu 24.04 (the aarch64 build), and your SSH public key. Keep the default SSH ingress rule and add no others.
2. SSH in and clone the repo:

   ```bash
   ssh ubuntu@<public ip>
   git clone https://github.com/Yash150406/TrustGuard.git ~/trustguard
   ```

3. From your machine, copy over a `.env` that holds `DATABASE_URL` and whichever reputation keys you have ([environment.md](environment.md), section 6), and nothing else:

   ```bash
   scp vm.env ubuntu@<public ip>:trustguard/.env
   ```

4. On the VM, run the setup script. It takes the branch to deploy, `main` by default:

   ```bash
   bash ~/trustguard/deploy/setup-vm.sh
   ```

   It installs Docker from Docker's apt repo (28 or newer is needed for the isolated networks), adds a 2 GB swapfile if there's no swap, checks out the branch, starts the stack and waits until all three services log that they're ready. The first build takes several minutes. It's safe to run again.

Log out and back in once afterwards so `docker` works without `sudo`. To update later:

```bash
cd ~/trustguard && git pull && docker compose up -d --build
```

Logs: `docker compose logs -f` from `~/trustguard`, or name one service, e.g. `docker compose logs -f worker`.

The first start creates the queue tables in a separate `pgboss` schema, which Supabase's REST API doesn't expose. Until then, starting a scan answers "Scanning isn't set up yet".

## Database migrations

Migrations live in `packages/db/drizzle` and are applied by hand with the Supabase session pooler connection (port 5432), not the transaction pooler the app uses:

```powershell
cd packages/db
node --env-file=../../apps/web/.env.migrate ../../node_modules/.pnpm/node_modules/drizzle-kit/bin.cjs migrate
```

`apps/web/.env.migrate` holds a single `DATABASE_URL` line with the session pooler string and is gitignored. Run migrations before deploying code that depends on them.

Every table has row level security enabled with no policies (see issue #2). That keeps Supabase's REST API from reading anything, while the app, which connects as the table owner, is unaffected. New tables need RLS too; `packages/db/src/schema.test.ts` fails if one is missing.

## After deploying

- `https://<production domain>/api/health` returns `{"ok":true}`.
- `curl -sI https://<production domain>/` shows the Content-Security-Policy, Strict-Transport-Security and X-Content-Type-Options headers.
- Signing in with GitHub and with Google both land on the app.
