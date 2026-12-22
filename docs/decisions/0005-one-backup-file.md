# 5. One backup file, restored at start

**Accepted**, 21 December 2026, for version 0.1.

## Why

People need backups they can trust without stopping the app or knowing about databases.

## What we chose

A backup is a `.tar.gz` with a manifest, a consistent copy of the database, the uploaded files and the cookie key. The manifest holds the version and a checksum of the database. A restore is only written down as a request. The next start carries it out, before anything has the database open, after backing up what is there now.

Backups cannot be downloaded in the browser. _([Decision 7](0007-downloading-backups.md) has since replaced this part.)_

## What follows

- A backup contains password hashes, so a stolen administrator session cannot be used to take a copy of everything. People copy backups from the server's folder instead.
- A restore needs a restart. The app does that itself when asked from the interface.
- Backups hold every household. Taking out one household's data is the job of the export, which comes in version 0.6.
