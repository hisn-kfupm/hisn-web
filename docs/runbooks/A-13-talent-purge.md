# A-13 · Delete from قاعدة المواهب

**Who:** the owner only, on the owner's own computer (HR-1). Never in a cloud session, CI or a shared computer. Works on Windows, macOS and Linux.

**What it deletes:** talent rows and log rows, and CV files through Supabase Storage. **There is no undo.** Every command only counts until you add `--apply`.

**What it leaves:** for each purged person (`--user`, `--expired`), a record in hisn-prod's `email_deliveries` that their "your talent form is open" email is already handled, so the site never sends it, even if they attend an event later. It holds their address and nothing they answered. They can still open the form themselves.

It doesn't delete the person's account, profile or registrations. For a full account deletion, run `--user` first, then delete the account in the Supabase dashboard.

## Set up, once

The same as the export: [A-12-talent-export.md](A-12-talent-export.md), "Set up, once". It uses the same `.env.owner.local`; there is nothing to add. `TALENT_DB_URL`, `TALENT_SUPABASE_URL` and `TALENT_SERVICE_ROLE_KEY` must all be **hisn-talent**'s.

Never paste a value from that file into a chat, a ticket, a PR or a terminal command. The script never prints one.

Run every command below from the repo's root, on an up-to-date `main`. On Windows, use PowerShell; the commands are the same on every system.

## One person, on request

First make sure that the request really comes from that person: it was sent from the same address. Count:

```bash
npx tsx scripts/purge-talent.ts --user <email>
```

It prints `would delete 1 people, 2 rows, 2 files …`. `rows` is every time they submitted or withdrew. `0 people` means that the address is on no submission, and that no account with it uploaded a CV: check the spelling. (With `--apply` an account that has no talent data still gets the email record.) More than `1 people` means that the address was used by more than one account; all of them would be deleted.

If the counts make sense, delete:

```bash
npx tsx scripts/purge-talent.ts --user <email> --apply
```

Then delete that person from your own computer too: old `talent-export-…` folders, the files you prepared for companies, and the Recycle Bin or Trash.

## Uploads never submitted

CVs uploaded more than 24 hours ago that no submission refers to. Once a month is enough. Count:

```bash
npx tsx scripts/purge-talent.ts --orphans
```

Delete:

```bash
npx tsx scripts/purge-talent.ts --orphans --apply
```

## Expired

Everyone whose last update was more than two years ago. An update is a submission, an edit or a withdrawal; signing in or attending an event doesn't count. Once a month is enough: nothing runs by itself, and the privacy page promises this period. The period is `TALENT_RETENTION_MONTHS` (24) in `lib/config/retention.ts`.

Nobody can be expired before two years after the first submission, so until then this prints zeros. Count:

```bash
npx tsx scripts/purge-talent.ts --expired
```

Delete:

```bash
npx tsx scripts/purge-talent.ts --expired --apply
```

## Then check

- [ ] The last line starts with `deleted`, with the same counts as before.
- [ ] Run the counting command again: it prints zeros.

Supabase's own database backups, if the project has them, keep deleted rows until each backup expires.

## If it stops

Run the same command again: it finds whatever is left. Counts can be lower the second time, because the files that were already deleted aren't counted. It never prints a setting's value. Messages that aren't here are in A-12's table.

| Message | Do |
|---|---|
| `usage: …` | Give exactly one of `--user <email>`, `--orphans`, `--expired` |
| `--user needs an email address` | The address has no `@` |
| `retention not set` | `TALENT_RETENTION_MONTHS` is `null` in your checkout: update `main` |
| `cannot delete the CV files …` | Storage or the network failed; run it again |
| `the CV files are still there …` | `TALENT_DB_URL` and `TALENT_SUPABASE_URL` are different projects. No row was deleted |
