# Backups, email and restore (server)

All settings are environment variables on the sync server. Nothing here is needed to run the app locally.

## Operator backups (F07)
| Variable | Meaning |
|---|---|
| `BACKUP_DIR` | Folder for `marginalia-YYYYMMDD-HHMMSS.sqlite.gz` snapshots (taken with `VACUUM INTO`, so consistent while the server runs) |
| `BACKUP_EVERY_HOURS` | How often (default 24) |
| `BACKUP_KEEP` | How many snapshots to keep; older ones are deleted |
| `BACKUP_WEBDAV_URL`, `BACKUP_WEBDAV_USER`, `BACKUP_WEBDAV_PASS` | Also upload each snapshot with HTTP PUT |

Restore one account from a snapshot: `node server/restore-backup.mjs <email> <file.sqlite.gz>`.
Snapshots contain what the server holds: sealed records for end-to-end encrypted accounts, readable records for others. Protect and purge them like the database.

## Email backup for users (I07)
`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (`tls`, `starttls` or `none`), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Without them the sync dialog says email is not set up. Only accounts with end-to-end encryption on can use it. Tested with a fake SMTP server only.

## Notes in a folder (I06)
Import and export dialog > "A folder on this computer". Chromium browsers only. Press Write to copy notes out, Read to bring edits back.
