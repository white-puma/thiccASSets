# 7. Backups can be downloaded, with your password

**Accepted**, 22 December 2026, for version 0.1. Replaces one part of [decision 5](0005-one-backup-file.md): "Backups cannot be downloaded in the browser."

## Why

A backup that stays on the server is lost with the server. Many people never open their server's folders, so copying the file from there is a step they would skip.

The first reason against it still stands: a backup holds everybody's records and password hashes, so somebody who finds a browser left signed in should not be able to take it all away.

## What we chose

- Only server administrators can download a backup, and they enter their password again each time.
- The right password gives a link that works for five minutes, and only for the same signed-in person. The browser then downloads the file by itself, so a large backup needs no extra memory.
- Every download is in the server's activity list. The link is kept out of the log.

## What follows

- After ten tries, right or wrong, five minutes have to pass.
- The file is not encrypted. Whoever has it can read it, so the app says so before each download.
- Putting a downloaded backup on a new server meant copying it into the `backups` folder in 0.1. Since 0.2 it can be uploaded in the browser. The upload is checked like any other backup, and nothing changes until somebody restores it.
