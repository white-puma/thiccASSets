# 1. One container with SQLite

**Accepted**, 21 December 2026, for version 0.1.

## Why

People will install this on Unraid, TrueNAS, a NAS or an old PC, and many of them are not technical. A second container for a database is one more thing to configure, upgrade and back up.

## What we chose

One container. The database is one SQLite file in write-ahead mode, through Drizzle. Search will use SQLite's own full-text index.

A trial with 10,000 assets in 2,000 locations, nested 60 deep, counted everything under the top location in 1.8 ms and searched text in 0.6 ms.

## What follows

- Installing is one image and one folder. A backup is a copy of a few files.
- One change is written at a time, and only one copy of the app can run. That suits households, not hundreds of busy users.
- The database must be on a local disk. The app warns when it finds itself on a network share.
- PostgreSQL was the alternative. Changing later would mean rewriting the search and parts of the queries.
