# A-12 · Export قاعدة المواهب

**Who:** the owner only, on the owner's own computer (HR-1, HR-3). Never in a cloud session, CI or a shared computer. Works on Windows, macOS and Linux.

**What you get:** a new folder with `talent.csv` (one row per person who hasn't withdrawn) and `cvs/<user id>.pdf`. The script only reads; it changes nothing in either database or in storage.

**Never share the folder**, whole or in part. Companies get only the cleaned files you prepare by hand for the people you nominate.

## Set up, once

### 1. The repo

You need Node (the version in `.nvmrc`) and a checkout of `main`, with `npm ci` done.

On Windows, keep the checkout inside your own user folder, such as `C:\Users\<you>\hisn-web`: other accounts on the computer can't open it there. Not in Desktop, Documents or any other folder that OneDrive copies to the cloud, and not directly under `C:\`. On any system, use an account with a password and turn on disk encryption (BitLocker or Device encryption; FileVault on a Mac).

Run every command below from the repo's root. On Windows, use PowerShell.

### 2. The certificate

Supabase → any of the projects → Database → Settings → SSL Configuration → download the certificate. Save it outside the repo, in a folder with no spaces in its path. It isn't secret: it lets the script check that it is really talking to Supabase.

### 3. A private settings file

Create the file empty and close it to everyone else **before** the secrets go in. Git ignores it.

**Windows (PowerShell):**

```powershell
New-Item .env.owner.local
```
```powershell
icacls .env.owner.local /inheritance:r /grant:r "${env:USERNAME}:F"
```
```powershell
icacls .env.owner.local
```

The last one must list one account only, yours, with `(F)`. Then open the file:

```powershell
notepad .env.owner.local
```

**macOS or Linux:**

```bash
touch .env.owner.local
```
```bash
chmod 600 .env.owner.local
```

Then open it in a text editor.

### 4. The settings

Type these four lines into the file. The values go straight into it: never into a chat, a ticket, a PR or a terminal command.

```
TALENT_DB_URL="<hisn-talent connection string>?sslmode=verify-full&sslrootcert=<full path of the certificate>"
PROD_DB_URL="<hisn-prod connection string>?sslmode=verify-full&sslrootcert=<full path of the certificate>"
TALENT_SUPABASE_URL="https://<hisn-talent project ref>.supabase.co"
TALENT_SERVICE_ROLE_KEY="<hisn-talent service key>"
```

- **Certificate path:** the full path; `~` doesn't work. On Windows write it with forward slashes, `C:/Users/<you>/supabase.crt`: backslashes break it.
- **Connection strings:** the project → **Connect** → **Session pooler**, with the database password in place of the placeholder. Percent-encode special characters in the password (`@` → `%40`, `#` → `%23`, `/` → `%2F`).
- **Service key:** **hisn-talent** (not hisn-prod) → Project Settings → API Keys → the secret (`service_role`) key. It can read and delete every CV. It goes nowhere but this file: not Vercel, not GitHub.

## Export

The same on every system:

```bash
npx tsx scripts/export-talent.ts
```

It writes `talent-export-YYYY-MM-DD` (today in Riyadh) and prints the number of people, CVs saved and CV problems. For another name, which must start with `talent-export-`, add `--out talent-export-<name>`.

### Open it in Excel

Import the file instead of double-clicking it. Double-clicking shows the Arabic correctly, but Excel then drops the first 0 of the mobile numbers, and on a computer set to an Arabic region it may put each row in one cell.

1. New workbook → **Data** → **From Text/CSV** → choose `talent.csv`.
2. File origin `65001: Unicode (UTF-8)`, delimiter **Comma**, data type detection **Do not detect data types**.
3. **Load**. Excel may add a row `Column1, Column2 …` above the real headers.
4. If you save it as a workbook, save it inside the same folder: it is the same personal data.

A cell that starts with `'` (such as `'+966…`) is meant to: without it Excel would run the cell as a formula. Leave out the `'` when you copy the value.

### Then check

- [ ] Filter `CV file` for `missing` and `not a PDF`. Those files weren't saved; the rest of the row is there. Ask the person for a new CV, or don't nominate them. (The script prints the same people as `row N`, counting the header as row 1.)
- [ ] Open the CVs in an up-to-date viewer: they are files from strangers. The check only looks at how the file starts; it isn't a virus scan.
- [ ] Before contacting people, export again: `Can be contacted`, `Attended events` and withdrawals are as they were when the script ran.
- [ ] Delete old exports, from the Recycle Bin or Trash too. They still hold people who have withdrawn since.

## If it stops

It leaves no folder behind, and never prints a setting's value.

| Message | Do |
|---|---|
| `missing .env.owner.local` | Run it from the repo's root. On Windows, check that the file isn't named `.env.owner.local.txt` |
| `<NAME> is not in .env.owner.local` | Add that line |
| `<NAME> must end with ?sslmode=…` | Add the ending shown above to that connection string |
| `<NAME> is not a connection string …` | Usually an unencoded special character in the password |
| `TALENT_SERVICE_ROLE_KEY has a space …` | Copy the key again, on one line, between plain `"` quotes |
| `ENOENT: no such file …` | The certificate's path is wrong; on Windows, check for backslashes |
| `cannot open talent-cvs …` | The key is not hisn-talent's service key, or the URL is another project's |
| `cannot download a CV (row N) …` | Storage or the network failed; run it again |
| `talent-export-… already exists` | Delete that folder, or use `--out` |
| Windows: `running scripts is disabled on this system` | Type `npx.cmd` instead of `npx` (and `npm.cmd` instead of `npm`) |
