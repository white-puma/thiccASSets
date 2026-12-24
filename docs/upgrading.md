# Upgrading

```sh
docker compose pull
docker compose up -d
```

On other platforms, use their usual **update** button. Your data stays in the data folder.

What happens on the first start of a new version:

1. If the database needs changes, ThiccASSets makes a backup first.
2. Each change is applied completely or not at all.
3. The app starts. If a change failed, it does not start, the database is as it was, and the log says why.

Read [CHANGELOG.md](../CHANGELOG.md) before you upgrade. Until version 1.0, a release such as 0.2 may ask you to change something, and the changelog says so at the top. Fixes such as 0.1.1 never do.

## Going back

An older version refuses to open a database that a newer one has changed, because it could damage it. To go back:

1. Set `THICCASSETS_VERSION` to the old version, such as `0.1.0`.
2. Stop the container: `docker compose down`.
3. Move `thiccassets.sqlite` and the `-wal` and `-shm` files beside it out of the data folder.
4. Start the old version: `docker compose up -d`.
5. [Restore](backups.md#restoring) the `pre-upgrade` backup from the command line, and restart.

Anything entered since the upgrade is not in that backup.

A backup from a newer version cannot be restored in an older one, and an upload of one is refused.
