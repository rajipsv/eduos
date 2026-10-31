# Tutorsala test site (staging)

The test site is a private copy of Tutorsala with its **own database**. New features go there
first; you check them on the test site's link; then they go live on www.tutorsala.com.

```
work → branch "staging" → test site (Vercel preview + Neon "staging" database) → check → merge to "main" → live site
```

## One-time setup (about 15 minutes)

### 1. Neon: create the test database
1. Neon console → your project → **Branches** → **Create branch**.
2. Name: `staging`. Parent: your main (production) branch. Include data: **current data**.
   It is a separate copy, so nothing done on it touches the live data.
3. Open the new branch → **Connect**. Copy two connection strings:
   - **Pooled** (host contains `-pooler`): for Vercel.
   - **Direct** (host without `-pooler`): for running migrations from this computer.

### 2. Vercel: make sure the live database stays live-only
Vercel → project → **Settings → Environment Variables**. Each variable has checkboxes for
*Production*, *Preview* and *Development*.

- Open `DATABASE_URL`. It must be ticked for **Production only**. If *Preview* is ticked,
  untick it. Otherwise the test site would write to the live database.
- Do the same for `SMTP_PASS` / `SMTP_*`, `RESEND_API_KEY`, `JWT_SECRET`, `JWT_REFRESH_SECRET`,
  `SECRETS_ENCRYPTION_KEY`, `CRON_SECRET`: **Production only**.

### 3. Vercel: add the test site's own settings
Add these with only **Preview** ticked (and, if offered, branch = `staging`):

| Name | Value |
|---|---|
| `DATABASE_URL` | the Neon **staging** pooled connection string |
| `JWT_SECRET` | a new random value (different from live) |
| `JWT_REFRESH_SECRET` | another new random value |
| `SECRETS_ENCRYPTION_KEY` | a new random value; centers' saved WhatsApp/AI keys won't open on the test site, which is fine |
| `APP_URL` | the test site link from step 5, e.g. `https://eduos-git-staging-yourname.vercel.app` |
| `EMAIL_TEST_RECIPIENTS` | your own email(s), comma-separated. The test site emails **only** these addresses |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | optional: same as live if you want to test emails |

Random values: run `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

### 4. This computer: `.env`
Add a line (never commit `.env`):
```
STAGING_DATABASE_URL=<the Neon staging DIRECT connection string>
TEST_DATABASE_URL=<the same>   # makes `npm run test:db` and local test servers use the test database
```

### 5. Vercel: keep the test site private
Vercel → **Settings → Deployment Protection** → *Vercel Authentication* on for Preview
(Standard Protection). Only people signed in to your Vercel team can open it.

The test site's fixed link appears after the first push of the `staging` branch, under
Deployments, as `<project>-git-staging-<team>.vercel.app`.

## Day to day
1. Changes are committed to the `staging` branch and pushed. Vercel builds the test site.
2. If the change adds a database migration: `npm run migrate:staging`.
3. Check it on the test site (a **TEST SITE** ribbon shows at the bottom of every page).
4. When it's good: merge `staging` into `main` and push. That deploys the live site.
   Then run `npm run migrate` if there was a migration.

## Refreshing the test data
Neon → Branches → `staging` → **Reset from parent** copies the latest live data again.
Afterwards run `npm run migrate:staging` if the test site has migrations the live site doesn't yet.
