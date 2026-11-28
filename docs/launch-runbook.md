# Domain switch: hisn-sa.org from the teaser to the new project

**Rehearsal (A-16):** on `rehearsal.hisn-sa.org`. Move it teaser → new project → teaser, certificates included, and time every step.
**Launch (A-17):** the same steps on hisn-sa.org, right after the teaser signups are copied (`docs/runbooks/A-09-teaser-migration.md`, step 6 points here).

**Who:** the owner only. You need Cloudflare (hisn-sa.org zone), both Vercel projects, and the GitHub `production` environment.

**Why the minutes matter:** on launch day the teaser's form is already frozen (A-9 step 3) when the switch starts. The teaser form shows an error until the new site is serving hisn-sa.org, so the switch total is roughly how long that lasts. The rollback total is how long a bad launch lasts.

**Status:** _not rehearsed yet._ Every `__` is a value to fill in during the rehearsal. A-16 is done when none remain in the two timed tables.

## Before the rehearsal

- [ ] The TTL on the hisn-sa.org records is 1 min (lowered in A-8). Cloudflare → hisn-sa.org → DNS → Records, TTL column.
- [ ] The new project is deployed: the latest **Main** run on GitHub shows `migrate-dev` → `migrate-prod` → `deploy` green (A-8), and the private production address serves the site.
- [ ] No CAA record blocks Vercel's certificates. Empty output is fine; otherwise the list must include `letsencrypt.org`:

```bash
dig +short CAA hisn-sa.org
```

- [ ] Record how hisn-sa.org is set up today. Launch day moves exactly these, and only the rehearsal's CNAME is rehearsed:

| What | Today |
|---|---|
| Cloudflare record for `hisn-sa.org` (type, target, proxy status) | __ |
| Cloudflare record for `www.hisn-sa.org`, if any (type, target, proxy status) | __ |
| Domains on the teaser Vercel project (Settings → Domains), with any redirect between them | __ |
| Are the teaser and the new project in the same Vercel team? | __ |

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
3. If Vercel asks for a `TXT` record to verify the domain (it does when the domain belongs to another Vercel team or account), add it in Cloudflare too.
4. Wait for "Valid Configuration" and the certificate; check with the commands above (the teaser answers).

| | Value |
|---|---|
| Teaser project's DNS target for `rehearsal.hisn-sa.org` | __ |
| Minutes from adding the domain to a working certificate | __ |

### 2. Switch: teaser → new project

Start a timer at each step and write down the minutes when the step's check passes.

| # | Step | Check | Minutes |
|---|---|---|---|
| S1 | Teaser Vercel project → Settings → Domains → `rehearsal.hisn-sa.org` → Remove. | The domain is gone from the teaser's list. | __ |
| S2 | New Vercel project → Settings → Domains → Add `rehearsal.hisn-sa.org`. Note the DNS target it shows. If it asks for a `TXT` record, add it in Cloudflare (that time counts here). | The domain is listed on the new project. | __ |
| S3 | Only if S2's target differs from the teaser's: Cloudflare → `rehearsal` CNAME → change the target to S2's value. Keep it DNS only. If the target is the same, write `0` and skip. | `dig` returns the new target. | __ |
| S4 | Wait for the certificate. | Vercel shows "Valid Configuration"; `curl` gets the new project's `307` to `/ar` with no SSL error. | __ |
| | **Switch total** | | __ |

| | Value |
|---|---|
| New project's DNS target (from S2) | __ |
| Does it differ from the teaser's? | __ |
| Did either project ask for a `TXT` verification record? | __ |
| What visitors saw between S1 and S4 (Vercel error page, SSL error, the teaser) | __ |

### 3. Rollback: new project → teaser

The same moves in reverse.

| # | Step | Check | Minutes |
|---|---|---|---|
| R1 | New Vercel project → Settings → Domains → `rehearsal.hisn-sa.org` → Remove. | The domain is gone from the new project's list. | __ |
| R2 | Teaser Vercel project → Settings → Domains → Add `rehearsal.hisn-sa.org`. Add a `TXT` record if asked. | The domain is listed on the teaser. | __ |
| R3 | Only if the targets differ: Cloudflare → `rehearsal` CNAME → set the target back to the teaser's value. Otherwise write `0` and skip. | `dig` returns the teaser's target. | __ |
| R4 | Wait for the certificate. | Vercel shows "Valid Configuration"; `curl` gets the teaser's `200` with no SSL error. | __ |
| | **Rollback total** | | __ |

### 4. Time a production redeploy

On launch day the switch ends with a redeploy so `SITE_URL` takes effect, and the rollback ends with one too. Time it now, without changing anything:

GitHub → Actions → **Main** → the latest run on `main` → job `deploy` → **Re-run this job** → approve the `production` environment. The job pulls the current production env from Vercel, so the next time it runs it picks up a changed `SITE_URL`.

| | Minutes |
|---|---|
| From "Re-run this job" to the `deploy` job green | __ |

### 5. Clean up

1. Teaser Vercel project → Settings → Domains → remove `rehearsal.hisn-sa.org`.
2. Cloudflare → delete the `rehearsal` CNAME (and any `TXT` record added for it).
3. Fill in the **Status** line at the top with the rehearsal date, and the expected launch totals below.

| Expected on launch day | Minutes |
|---|---|
| Switch (S1–S4 + redeploy) | __ |
| Rollback (R1–R4 + redeploy) | __ |

## Launch day: hisn-sa.org

Start only after A-9 step 5 ends with `COMMIT`. The teaser form is frozen from that point, so go straight on.

Do each step for every domain in the "Today" table above (`hisn-sa.org`, and `www.hisn-sa.org` if the teaser has it). The rehearsal used a CNAME on a subdomain. For the bare `hisn-sa.org`, use the record type and value the new project shows in step 2. It may differ from the rehearsal's.

### Switch

1. Teaser Vercel project → Settings → Domains → remove each domain.
2. New Vercel project → Settings → Domains → add each domain, with the same redirect between them as on the teaser. Add any `TXT` record it asks for.
3. If the targets differ: update each Cloudflare record to what the new project shows. Keep **DNS only**.
4. Wait for "Valid Configuration" and the certificate on each domain. Check with `dig` and `curl` (`307` to `/ar`).
5. Vercel → new project → Settings → Environment Variables → Production → `SITE_URL` = `https://hisn-sa.org`.
6. Redeploy: re-run the `deploy` job as in rehearsal step 4.
7. Back to A-17 for the checks after the switch.

Write the actual minutes per step in the launch notes.

### Rollback (back to the teaser)

1. New Vercel project → Settings → Domains → remove each domain.
2. Teaser Vercel project → Settings → Domains → add each domain back, with the redirect from the "Today" table.
3. If the targets differ: set each Cloudflare record back to its "Today" value. Keep **DNS only**.
4. Wait for "Valid Configuration" and the certificate on each domain (`curl` gets the teaser's `200`).
5. Vercel → new project → Production → `SITE_URL` = the private production address. Then redeploy as in rehearsal step 4.
6. Unfreeze the teaser: `docs/runbooks/A-09-teaser-migration.md` → Rollback, step 2.
