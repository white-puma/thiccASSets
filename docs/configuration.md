# Configuration

ThiccASSets works without any configuration. Settings are environment variables. With Docker Compose, put them in a file called `.env` beside `docker-compose.yml` ([example](../.env.example)), then run `docker compose up -d` again.

Household settings such as currency, time zone and date format are not here. They are in the app, under **Settings → Household**.

| Variable         | Default                      | What it does                                                                                                                                                                             |
| ---------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TZ`             | `UTC`                        | Time zone for the nightly backup and the log, such as `Australia/Sydney`                                                                                                                 |
| `PUID`, `PGID`   | `1000`                       | The user and group that own the data folder. The application runs as this user and refuses to run as root                                                                                |
| `PUBLIC_URL`     | none                         | The address people use, such as `https://things.example.com`. Needed only if your reverse proxy does not pass on the host name                                                           |
| `TRUST_PROXY`    | `false`                      | Whether to believe what a [reverse proxy](https.md) says about visitors. `true` believes the nearest one, if it is on a private address. Or give its addresses: `10.0.0.5,172.18.0.0/16` |
| `BACKUP_ENABLED` | `true`                       | Whether to back up every night                                                                                                                                                           |
| `BACKUP_TIME`    | `03:00`                      | When, as a 24-hour time in the zone above                                                                                                                                                |
| `BACKUP_KEEP`    | `7`                          | How many nightly backups to keep                                                                                                                                                         |
| `UPLOAD_MAX_MB`  | `100`                        | The largest photo or document that can be added, in megabytes. A [proxy](https.md#uploading-large-files) can have a lower limit of its own                                               |
| `LOG_LEVEL`      | `info`                       | `debug`, `info`, `warn`, `error` or `silent`                                                                                                                                             |
| `PORT`           | `8080`                       | The port inside the container. To change the port you open, change the left side of the port mapping, or `THICCASSETS_PORT` with Compose                                                 |
| `HOST`           | `0.0.0.0`                    | The address to listen on. Useful only without Docker                                                                                                                                     |
| `DATA_DIR`       | `/data`                      | Where the data is. In a container, change the volume and not this                                                                                                                        |
| `BACKUP_DIR`     | `backups` in the data folder | Where backups are written                                                                                                                                                                |

These are used only by the Compose file:

| Variable              | Default  | What it does                                        |
| --------------------- | -------- | --------------------------------------------------- |
| `THICCASSETS_VERSION` | `latest` | [Which image](install.md#which-image-to-use) to run |
| `THICCASSETS_PORT`    | `8080`   | The port you open in the browser                    |
| `DATA_PATH`           | `./data` | The folder on your server                           |

If a setting is not valid, the container stops and the log says which one and why.

## What is in the data folder

| Name                 | What it is                                                                            |
| -------------------- | ------------------------------------------------------------------------------------- |
| `thiccassets.sqlite` | The database. `-wal` and `-shm` files beside it belong to it                          |
| `files/`             | Photos and documents, each in a folder of its own. Deleted ones go in the night       |
| `backups/`           | Backups                                                                               |
| `secret.key`         | Signs the sign-in cookies. Created on first start. Losing it only signs everybody out |

## Commands

```sh
docker exec thiccassets thiccassets help
```

| Command              | What it does                                      |
| -------------------- | ------------------------------------------------- |
| `backup`             | Makes a backup now                                |
| `backups`            | Lists the backups                                 |
| `restore <name>`     | Restores a backup at the next start               |
| `reset-link <email>` | Makes a one-time link for choosing a new password |

## Without root at all

The container starts as root only to hand the data folder to `PUID` and `PGID`. To avoid even that, set the owner of the folder yourself and use Docker's own setting, for example `user: '1000:1000'` in the Compose file. You can then remove `cap_add`.
