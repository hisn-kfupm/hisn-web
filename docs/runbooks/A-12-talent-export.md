# A-12 · Export قاعدة المواهب

**Who:** the owner only, on the owner's own machine (HR-1, HR-3). Never in a cloud session, CI or a shared computer.

**What you get:** a new folder with `talent.xlsx` (one row per person who hasn't withdrawn) and `cvs/<user id>.pdf`. The script only reads; it changes nothing in either database or in storage.

**Never share the folder**, whole or in part. Companies get only the cleaned files you prepare by hand for the people you nominate.

## Set up, once

You need Node (the version in `.nvmrc`) and a checkout of `main`, with `npm ci` done.

- [ ] **Certificate.** Supabase → any of the projects → Database → Settings → SSL Configuration → download the certificate. Save it outside the repo, and note its full path (`~` doesn't work in the settings below). It isn't secret: it lets the script check that it is really talking to Supabase.
- [ ] **Settings file.** In the repo's root, create `.env.owner.local` in a text editor, with these four lines. Git ignores the file. Type the values straight into it: never into a chat, a ticket, a PR or a terminal command.

  ```
  TALENT_DB_URL="<hisn-talent connection string>?sslmode=verify-full&sslrootcert=<full path of the certificate>"
  PROD_DB_URL="<hisn-prod connection string>?sslmode=verify-full&sslrootcert=<full path of the certificate>"
  TALENT_SUPABASE_URL="https://<hisn-talent project ref>.supabase.co"
  TALENT_SERVICE_ROLE_KEY="<hisn-talent service key>"
  ```

  - Connection strings: the project → **Connect** → **Session pooler**, with the database password in place of the placeholder. Percent-encode special characters in the password (`@` → `%40`, `#` → `%23`, `/` → `%2F`).
  - Service key: **hisn-talent** (not hisn-prod) → Project Settings → API Keys → the secret (`service_role`) key. It can read and delete every CV. It goes nowhere but this file: not Vercel, not GitHub.
- [ ] Only you can read the file:

  ```bash
  chmod 600 .env.owner.local
  ```

## Export

```bash
npx tsx scripts/export-talent.ts
```

It writes `talent-export-YYYY-MM-DD` (today in Riyadh) and prints the number of people, CVs saved and CV problems. For another name, which must start with `talent-export-`, add `--out talent-export-<name>`.

Then check:
- [ ] Every line `row N: CV missing` or `row N: CV not a PDF`: `N` is the row in the sheet. That file wasn't saved; the rest of the row is there. Ask the person for a new CV, or don't nominate them.
- [ ] Open the CVs in an up-to-date viewer: they are files from strangers. The check only looks at how the file starts; it isn't a virus scan.
- [ ] Before contacting people, export again: `Can be contacted`, `Attended events` and withdrawals are as they were when the script ran.
- [ ] Delete old exports. They still hold people who have withdrawn since.

## If it stops

It leaves no folder behind, and never prints a setting's value.

| Message | Do |
|---|---|
| `missing .env.owner.local` | Run it from the repo's root; create the file as above |
| `<NAME> is not in .env.owner.local` | Add that line |
| `<NAME> must end with ?sslmode=…` | Add the ending shown above to that connection string |
| `<NAME> is not a connection string …` | Usually an unencoded special character in the password |
| `cannot open talent-cvs …` | The key is not hisn-talent's service key, or the URL is another project's |
| `cannot download a CV (row N) …` | Storage or the network failed; run it again |
| `talent-export-… already exists` | Delete that folder, or use `--out` |
