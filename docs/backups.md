# Backups and restoring

A backup is one file with everything: the database, uploaded files and the key that signs cookies. ThiccASSets makes one:

- every night at `BACKUP_TIME`, and keeps the newest `BACKUP_KEEP` of them
- before it changes the database for a new version, and keeps the newest three
- before a restore, so a restore can be undone, and keeps the newest three
- whenever a server administrator chooses **Server → Backups → Back up now**, or runs `docker exec thiccassets thiccassets backup`. These are never deleted for you

Backups are made while the app is running, and nobody has to stop working.

If the server was off at backup time, the backup is made when it starts again.

> **A backup contains everybody's records and password hashes.** Keep it as safe as the app itself. For that reason the app can make, restore and delete backups, but never sends one to a browser.

## Keeping copies somewhere else

Backups on the same disk do not help when the disk fails. Copy the `backups` folder to another device now and then, or let backups go straight to one:

```yaml
volumes:
  - ./data:/data
  - /mnt/nas/thiccassets-backups:/data/backups
```

A network share is fine for backups, though not for the rest of the data folder.

## Restoring

**In the app:** **Server → Backups → Restore**. The server restarts, and everybody signs in again. People, changes and files added since that backup are gone, but a backup from just before the restore is in the list.

**From the command line:**

```sh
docker exec thiccassets thiccassets backups
docker exec thiccassets thiccassets restore <name>
docker restart thiccassets
```

**On a new server:**

1. [Install](install.md) and start ThiccASSets, but do not go through the setup.
2. Copy the backup file into the `backups` folder of the new data folder.
3. Run the three commands above.

A backup from an older version is upgraded as it is restored. A backup from a newer version is refused: install that version first.

If something goes wrong during a restore, ThiccASSets keeps the data it had and says so in the log.

## Check that yours work

A backup you have never restored is a hope. Once in a while, follow **On a new server** with a copy of your newest backup, on another port and with an empty data folder.

## Backups and exports are different

A backup is for restoring this app. An export, planned for version 0.6 (with spreadsheets from 0.2), is for taking your data elsewhere, and will never contain passwords or keys.
