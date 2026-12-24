<p align="center">
  <img src="brand/logo.svg" width="112" alt="">
</p>
<h1 align="center">ThiccASSets</h1>
<p align="center"><em>For all the junk in your trunk.</em></p>

ThiccASSets is a self-hosted app for the things in your home: what you own, where it is, who has it, and when it needs attention. It runs on your own hardware, in one container, with no cloud account and no tracking.

![The People page on a computer, and the home page on a phone in the dark theme](docs/images/overview.png)

## Where it stands

> **Version 0.1 is the foundation. You cannot add assets in it yet.** Assets, locations and photos come with 0.2, and people who like to try unfinished things can already use them in the [`edge` image](docs/install.md#which-image-to-use).

| Works now                                                      | Planned                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Accounts, invitations, five roles, several households          | **0.2** Assets, locations, search, photos, spreadsheets                      |
| People without accounts                                        | **0.3** Pictures of places with markers, QR labels, scanning                 |
| Backups, restore, safe upgrades                                | **0.4** Lending and reminders                                                |
| Light and dark themes, computer and phone                      | **0.5** Maintenance, tasks, calendar                                         |
| Currency, dates, clock, time zone and units for each household | **0.6** Reports, full export, API tokens, single sign-on, two-factor sign-in |

The [roadmap](docs/backlog.md) has the details, [requirements](docs/requirements.md) tracks every feature, and the [changelog](CHANGELOG.md) lists known limits.

## Try it

You need Docker.

```sh
mkdir thiccassets && cd thiccassets
curl -O https://raw.githubusercontent.com/white-puma/thiccASSets/main/docker-compose.yml
docker compose up -d
```

Open `http://<your server>:8080` and create your account. The first person to open it becomes the administrator.

The [install guide](docs/install.md) covers Portainer, Unraid, TrueNAS, Synology, QNAP and Proxmox. Unraid has been confirmed on a real server. The others have not yet, so [reports are very welcome](https://github.com/white-puma/thiccASSets/issues/new/choose).

## Documentation

- **Running it:** [install](docs/install.md) · [configuration](docs/configuration.md) · [HTTPS](docs/https.md) · [backups](docs/backups.md) · [upgrading](docs/upgrading.md) · [troubleshooting](docs/troubleshooting.md)
- **Building it:** [contributing](CONTRIBUTING.md) · [architecture](docs/architecture.md) · [decisions](docs/decisions/README.md) · [API](docs/api.md)

## Your data

Everything stays in one folder on your server. ThiccASSets sends nothing anywhere, loads nothing from the internet, and works on a network with no internet at all.

## Licence

ThiccASSets is free software under the [GNU Affero General Public License, version 3 or later](LICENSE).
