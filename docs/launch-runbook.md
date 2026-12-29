# Domain switch: hisn-sa.org from the teaser to the new project

**Rehearsal (A-16):** on `rehearsal.hisn-sa.org`. Move it teaser → new project → teaser, certificates included, and time every step.
**Launch (A-17):** the same steps on hisn-sa.org, right after the teaser signups are copied (`docs/runbooks/A-09-teaser-migration.md`, step 6 points here).

**Who:** the owner only. You need Cloudflare (hisn-sa.org zone), both Vercel projects, and the GitHub `production` environment.

**Why the minutes matter:** on launch day the teaser's form is already frozen (A-9 step 3) when the switch starts. The teaser form shows an error until the new site is serving hisn-sa.org, so the switch total is roughly how long that lasts. The rollback total is how long a bad launch lasts.

**Status:** rehearsed on 28 Nov 2026. The rollback total was timed. The switch total is an estimate: it wasn't stopwatch-timed. The individual steps weren't timed separately. Expected on launch day: switch about 8 min, rollback about 6 min.

**Rehearsal finding:** each time a domain was added, Vercel asked for a `TXT` record at `_vercel` ("linked to another Vercel account"), with a **new value every time**. This happened on both projects. The launch-day steps below include it: add each value as a new record, and delete them after launch.

## Before the rehearsal

- [x] The TTL on the hisn-sa.org records is 1 min (lowered in A-8). Cloudflare → hisn-sa.org → DNS → Records, TTL column. (28 Nov: 1 min.)
- [x] The new project is deployed: the latest **Main** run on GitHub shows `migrate-dev` → `migrate-prod` → `deploy` green (A-8), and the private production address serves the site. (28 Nov: green, site served.)
- [x] No CAA record blocks Vercel's certificates (28 Nov: none). Empty output is fine; otherwise the list must include `letsencrypt.org`:

```bash
dig +short CAA hisn-sa.org
```

- [x] Record how hisn-sa.org is set up today. Launch day moves exactly these, and only the rehearsal's CNAME is rehearsed:

| What | Today (28 Nov 2026) |
|---|---|
| Cloudflare record for `hisn-sa.org` (type, target, proxy status) | `CNAME` → `ee5870cb1a0f6724.vercel-dns-017.com`, DNS only |
| Cloudflare record for `www.hisn-sa.org`, if any (type, target, proxy status) | None |
| Domains on the teaser Vercel project (Settings → Domains), with any redirect between them | `hisn-sa.org` only (plus the project's own `vercel.app` address); no redirect |
| Are the teaser and the new project in the same Vercel team? | Yes |

## Commands used to check each step

Run these from any machine. `1.1.1.1` asks a public resolver, so the answer is what visitors see, not your machine's cache.

```bash
dig +short rehearsal.hisn-sa.org @1.1.1.1
```
```bash
curl -sI https://rehearsal.hisn-sa.org/ | head -n 5
```

How to tell which site answers:
- **New project:** `/` redirects to `/ar` (status `307`, a `location:` header ending in `/ar`).
- **Teaser:** `/` answers `200` with no redirect.
- **Certificate not ready:** curl fails with an SSL error. Vercel also shows the domain without "Valid Configuration".

On launch day use `hisn-sa.org` (and `www.hisn-sa.org` if it is in the table above) in place of `rehearsal.hisn-sa.org`.

## Rehearsal

### 1. Set up `rehearsal.hisn-sa.org` on the teaser

Not timed for launch (hisn-sa.org is already on the teaser), but it gives the teaser's DNS target.

1. Teaser Vercel project → Settings → Domains → Add `rehearsal.hisn-sa.org`. Vercel shows the DNS record it expects.
2. Cloudflare → DNS → Add record: type `CNAME`, name `rehearsal`, target = the value Vercel showed, **Proxy status: DNS only** (grey cloud), TTL 1 min.
3. If Vercel asks for a `TXT` record to verify the domain, add it in Cloudflare too: a new record named `_vercel` with the value shown. On 28 Nov it asked every time a domain was added, on both projects, although they are in the same team.
4. Wait for "Valid Configuration" and the certificate; check with the commands above (the teaser answers).

| | Value |
|---|---|
| Teaser project's DNS target for `rehearsal.hisn-sa.org` | `ee5870cb1a0f6724.vercel-dns-017.com` |
| Minutes from adding the domain to a working certificate | ~5 |

### 2. Switch: teaser → new project

Start a timer at each step and write down the minutes when the step's check passes.

| # | Step | Check | Minutes |
|---|---|---|---|
| S1 | Teaser Vercel project → Settings → Domains → `rehearsal.hisn-sa.org` → Remove. | The domain is gone from the teaser's list. | not timed separately |
| S2 | New Vercel project → Settings → Domains → Add `rehearsal.hisn-sa.org`. Note the DNS target it shows. If it asks for a `TXT` record, add it in Cloudflare (that time counts here). | The domain is listed on the new project. | not timed separately |
| S3 | Only if S2's target differs from the teaser's: Cloudflare → `rehearsal` CNAME → change the target to S2's value. Keep it DNS only. If the target is the same, write `0` and skip. | `dig` returns the new target. | 0 (same target) |
| S4 | Wait for the certificate. | Vercel shows "Valid Configuration"; `curl` gets the new project's `307` to `/ar` with no SSL error. | not timed separately |
| | **Switch total** | | ~5 (estimated, not stopwatch-timed) |

| | Value |
|---|---|
| New project's DNS target (from S2) | `ee5870cb1a0f6724.vercel-dns-017.com` |
| Does it differ from the teaser's? | No |
| Did either project ask for a `TXT` verification record? | Yes, both. Each time a domain was added, Vercel asked for a `TXT` record at `_vercel` ("linked to another Vercel account"), with a new value every time. This happened even though both projects are in the same team. |
| What visitors saw between S1 and S4 (Vercel error page, SSL error, the teaser) | not recorded |

### 3. Rollback: new project → teaser

The same moves in reverse.

| # | Step | Check | Minutes |
|---|---|---|---|
| R1 | New Vercel project → Settings → Domains → `rehearsal.hisn-sa.org` → Remove. | The domain is gone from the new project's list. | not timed separately |
| R2 | Teaser Vercel project → Settings → Domains → Add `rehearsal.hisn-sa.org`. Add a `TXT` record if asked. | The domain is listed on the teaser. | not timed separately |
| R3 | Only if the targets differ: Cloudflare → `rehearsal` CNAME → set the target back to the teaser's value. Otherwise write `0` and skip. | `dig` returns the teaser's target. | 0 (same target) |
| R4 | Wait for the certificate. | Vercel shows "Valid Configuration"; `curl` gets the teaser's `200` with no SSL error. | not timed separately |
| | **Rollback total** | | 3 (timed) |

### 4. Time a production redeploy

On launch day the switch ends with a redeploy so `SITE_URL` takes effect, and the rollback ends with one too. Time it now, without changing anything:

GitHub → Actions → **Main** → the latest run on `main` → job `deploy` → **Re-run this job** → approve the `production` environment. The job pulls the current production env from Vercel, so the next time it runs it picks up a changed `SITE_URL`.

| | Minutes |
|---|---|
| From "Re-run this job" to the `deploy` job green | 3 |

On 28 Nov the re-run also re-ran both migrate jobs (`migrate-dev` and `migrate-prod`); the 3 minutes include them.

### 5. Clean up

1. Teaser Vercel project → Settings → Domains → remove `rehearsal.hisn-sa.org`.
2. Cloudflare → delete the `rehearsal` CNAME (and any `TXT` record added for it).
3. Fill in the **Status** line at the top with the rehearsal date, and the expected launch totals below.

| Expected on launch day | Minutes |
|---|---|
| Switch (S1–S4 + redeploy) | ~8 |
| Rollback (R1–R4 + redeploy) | ~6 |

## Sign-in limits per visitor (once, before launch day)

Supabase Auth limits sign-in by IP address. The site calls it from Vercel, so until this is done every visitor shares one limit. The order matters: the key and the deploy first, the setting last. Never paste the key anywhere but Vercel: it reads and writes everything in `hisn-prod`.

1. Supabase → Hisn Prod → `hisn-prod` → Settings → API Keys → Secret keys → create a new one named `vercel_auth_ip`. It must start with `sb_secret_`; the older `service_role` key is not accepted for this.
2. Vercel → `hisn-web` project → Settings → Environment Variables → add `SUPABASE_SECRET_KEY` with that key: **Production** only, **Sensitive** on.
3. Redeploy: re-run the `deploy` job as in rehearsal step 4.
4. Supabase → `hisn-prod` → Authentication → Rate Limits → turn on **IP address forwarding**.
5. On the same page, check the limits counted per IP address. Everyone on the campus Wi-Fi may share one address.
   - Code checks (token verifications): keep at **60 per 5 minutes**. It is what slows down someone guessing codes. For a big event, raise it only to about the size of the hall, and lower it to 60 again afterwards.
   - Sign-in requests (codes sent): can stay at **150**.

   The site's own limit is 500 wrong codes from one network in ten minutes, and it never counts right ones.
6. Check: sign in on a phone off the Wi-Fi. Supabase → `hisn-prod` → Logs → Auth: the `/verify` line shows the phone's own address, not one of Vercel's.

To undo: turn the setting off, or remove the variable and redeploy. Sign-in works either way.

## Sign-in email (`hisn-dev` and `hisn-prod`, each time `supabase/templates/otp.html` changes)

Supabase sends the sign-in code itself, so its template is pasted by hand. Do it after the deploy that carries `public/email/header-ar.png` and `header-en.png`, on `hisn-dev` first, then `hisn-prod`.

1. Open `<site address>/email/header-ar.png` in a private window, then `header-en.png`: each shows Hisn's logo on a dark green band.
2. Supabase → the project → Authentication → URL Configuration → **Site URL** = that same site address, without a slash at the end. The picture's address starts with it.
3. Authentication → Emails → Templates → **Magic Link**:
   - Subject: `{{ if eq .Data.locale "en" }}{{ .Token }} — your Hisn sign-in code{{ else }}{{ .Token }} — رمز الدخول إلى حصن{{ end }}`
   - Body, in the source view: delete what is there and paste the whole of `supabase/templates/otp.html`. Save.
4. The same subject and body in **Confirm signup**: a person's first sign-in uses that one.
5. Sign in with an address that has an account, then with a new one. Both emails show the logo and the code, and read well with images off. On an iPhone the whole email fits the screen, and in dark mode the whole band stays dark green.

## Launch day: hisn-sa.org

Start only after A-9 step 5 ends with `COMMIT`. The teaser form is frozen from that point, so go straight on.

Do each step for every domain in the "Today" table above (`hisn-sa.org`, and `www.hisn-sa.org` if the teaser has it). The rehearsal used a CNAME on a subdomain. For the bare `hisn-sa.org`, use the record type and value the new project shows in step 2. It may differ from the rehearsal's.

### Switch

1. Teaser Vercel project → Settings → Domains → remove each domain.
2. New Vercel project → Settings → Domains → add each domain, with the same redirect between them as on the teaser.
3. Vercel will ask for a `TXT` record at `_vercel` ("linked to another Vercel account"). Copy the value it shows **now**: the value is new every time a domain is added, so values from the rehearsal won't work. In Cloudflare → DNS → Add record, add a **new** record: type `TXT`, name `_vercel`, content = that value. Leave any existing `_vercel` records in place.
4. If the targets differ: update each Cloudflare record to what the new project shows. Keep **DNS only**.
5. Wait for "Valid Configuration" and the certificate on each domain. Check with `dig` and `curl` (`307` to `/ar`).
6. Vercel → new project → Settings → Environment Variables → Production → `SITE_URL` = `https://hisn-sa.org`.
7. Redeploy: re-run the `deploy` job as in rehearsal step 4.
   Then `hisn-prod` → Authentication → URL Configuration → **Site URL** = `https://hisn-sa.org`, so the sign-in email's logo loads from there.
8. With the deploy from step 7 live and English hidden (`SITE_LOCALES` unset or `ar`), run `scripts/launch/arabic-sign-in-codes.sql` once on `hisn-prod`, so accounts made in English get their sign-in code in Arabic too. From the repo root at `main`, with `PROD_DB_URL` set as in `docs/runbooks/A-09-teaser-migration.md`:

   ```bash
   psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/launch/arabic-sign-in-codes.sql
   ```

   It prints `UPDATE` and the number of accounts changed; `UPDATE 0` is fine. Running it again changes nothing. Skip it if English is shown (`ar,en`).
9. Back to A-17 for the checks after the switch.
10. After launch, once no rollback is needed: Cloudflare → DNS → delete the `_vercel` `TXT` records added for the switch.

Write the actual minutes per step in the launch notes.

### Rollback (back to the teaser)

1. New Vercel project → Settings → Domains → remove each domain.
2. Teaser Vercel project → Settings → Domains → add each domain back, with the redirect from the "Today" table.
3. Vercel will ask for a `TXT` record at `_vercel` again, with a new value. Copy the value it shows now. In Cloudflare, add it as a **new** `TXT` record named `_vercel`; don't edit or reuse the switch's record.
4. If the targets differ: set each Cloudflare record back to its "Today" value. Keep **DNS only**.
5. Wait for "Valid Configuration" and the certificate on each domain (`curl` gets the teaser's `200`).
6. Vercel → new project → Production → `SITE_URL` = the private production address, and the same address as `hisn-prod`'s Site URL. Then redeploy as in rehearsal step 4.
7. Unfreeze the teaser: `docs/runbooks/A-09-teaser-migration.md` → Rollback, step 2.
8. Once things have settled: Cloudflare → DNS → delete the `_vercel` `TXT` records added on launch day (the switch's and the rollback's).
