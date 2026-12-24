# Backups and restoring

A backup is one file with everything: the database, uploaded files and the key that signs cookies. ThiccASSets makes one:

- every night at `BACKUP_TIME`, and keeps the newest `BACKUP_KEEP` of them
- before it changes the database for a new version, and keeps the newest three
- before a restore, so a restore can be undone, and keeps the newest three
- whenever a server administrator chooses **Server → Backups → Back up now**, or runs `docker exec thiccassets thiccassets backup`. These are never deleted for you, and neither are backups you upload

Each backup holds every photo and document again. **Server → Storage** shows how much room they take. If it is too much, set `BACKUP_KEEP` lower.

Backups are made while the app is running, and nobody has to stop working.

If the server was off at backup time, the backup is made when it starts again.

> **A backup contains everybody's records and password hashes.** Keep it as safe as the app itself.

## Keeping copies somewhere else

Backups on the same disk do not help when the disk fails, so keep a copy on another device.

**In the app:** **Server → Backups → Download**. You enter your password again, because the file holds everything, and the download appears in the activity list. If your browser warns that the download is not secure, that is because you open the app over plain [HTTP](https.md).

**By itself:** let backups go straight to another device:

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

1. [Install](install.md) and start ThiccASSets, and go through the setup. What you enter there is replaced later, so anything will do.
2. **Server → Backups → Upload a backup**, and choose the file you downloaded. The app checks it and adds it to the list. Nothing else changes yet.
3. Choose **Restore** beside it, then sign in with the email address and password from the old server.

Behind a reverse proxy, a large file may be refused. See [HTTPS](https.md#uploading-large-files).

Version 0.1 has no upload yet. There, or if you cannot use the browser, copy the file, with the name it had, into the `backups` folder of the new data folder and run the three commands above.

A backup from an older version is upgraded as it is restored. A backup from a newer version is refused: install that version first.

If something goes wrong during a restore, ThiccASSets keeps the data it had and says so in the log.

## Check that yours work

A backup you have never restored is a hope. Once in a while, follow **On a new server** with a copy of your newest backup, on another port and with an empty data folder.

## Backups and exports are different

A backup is for restoring this app. An export is for taking your data elsewhere, and never contains passwords or keys. From version 0.2, **Assets → ⋮ → Export to a spreadsheet** makes an Excel or CSV file of your assets, without photos and documents. A complete export is planned for version 0.6.
