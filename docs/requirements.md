# Requirements

What the original brief asks for, and where each part stands. A requirement is **done** only when it is built and has a test. **Partly** says what is missing. A number such as **0.3** is the version it is planned for, and nothing of it exists yet. What is done but not in a release is in the `edge` image. The [roadmap](backlog.md) describes the versions.

_Last updated on 24 December 2026, for the code that will be 0.2._

## 1. Development approach

| Requirement                                                                   | Status | Where                                                                   |
| ----------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------- |
| Questions, stack, architecture, data model, roadmap and risks before any code | Done   | Plan approved on 21 December 2026, and [decisions](decisions/README.md) |

## 2. Branding

| Requirement                                                  | Status | Where                                                               |
| ------------------------------------------------------------ | ------ | ------------------------------------------------------------------- |
| Name with its exact capitals, and slogan                     | Done   | Everywhere except image and package names, which must be lower case |
| Original logo with a peach and an asset                      | Done   | `brand/logo.svg`: a peach with an asset tag, chosen from three      |
| Logo in headers, sign-in, favicon, home screen and documents | Done   | `scripts/icons.ts` draws every size                                 |
| Light and dark themes                                        | Done   | `e2e/first-start.spec.ts`. Follows the device unless changed        |

## 3. Self-hosting

| Requirement                                                              | Status     | Where                                                                                                                          |
| ------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Images for AMD64 and ARM64                                               | Done       | Built and tested on both kinds of machine by `checks.yml`                                                                      |
| Docker Compose file                                                      | Done       | `docker-compose.yml`                                                                                                           |
| Published to GitHub's registry                                           | Done       | `publish.yml`. Test images today, and releases from 0.1.0                                                                      |
| Data kept when a container is replaced                                   | Done       | `docker/smoke-test.sh`                                                                                                         |
| Ports, variables and folders can be changed                              | Done       | [Configuration](configuration.md), `test/config.test.ts`                                                                       |
| Reverse proxies and HTTPS                                                | Done       | [HTTPS](https.md), `test/proxy.test.ts`                                                                                        |
| No cloud, no paid services, no telemetry, works offline                  | Done       | The content policy blocks everything from outside                                                                              |
| Low memory and processor use                                             | Partly     | 10,000 assets are searched in about 30 ms. A photo from a phone takes [about a second](decisions/0009-photos-and-documents.md) |
| Health checks                                                            | Done       | `docker/healthcheck.ts`                                                                                                        |
| Not root                                                                 | Done       | `docker/smoke-test.sh`                                                                                                         |
| Backup, restore and upgrade                                              | Done       | `test/backup.test.ts`, `test/migrate.test.ts`                                                                                  |
| Offline copies of a backup, downloaded in the browser                    | Done       | Uploading them again, too. `test/backup.test.ts`, `e2e/server.spec.ts`                                                         |
| Guides for Unraid, Proxmox, TrueNAS, HexOS, Portainer, Synology and QNAP | Partly     | [Written](install.md). Only Unraid has been tried on real hardware                                                             |
| Logo and WebUI link in Unraid                                            | Done       | Labels in the `Dockerfile`, checked by `docker/smoke-test.sh`                                                                  |
| Unraid template                                                          | Before 1.0 |                                                                                                                                |

## 4. Assets

| Requirement                                           | Status               | Where                                                                  |
| ----------------------------------------------------- | -------------------- | ---------------------------------------------------------------------- |
| Create, view, change, copy, archive and delete assets | Done                 | `test/assets.test.ts`, `e2e/assets.spec.ts`                            |
| Identification, ownership, places, money and notes    | Done                 | Same files                                                             |
| Photos, receipts, manuals and other files             | Done                 | `test/files.test.ts`, `e2e/files.spec.ts`                              |
| Custom categories, fields, statuses and templates     | Done                 | `test/fields.test.ts`, `e2e/fields.spec.ts`, `test/assets.test.ts`     |
| Individual items and quantities                       | Done                 | `test/assets.test.ts`                                                  |
| Depreciation and value history                        | Done, reports in 0.6 | `test/values.test.ts`, `src/shared/value.test.ts`, `e2e/value.spec.ts` |
| Lifecycle, including sold, donated and disposed       | Done                 | Statuses, archive and trash. `test/assets.test.ts`                     |

## 5. Locations

| Requirement                                              | Status | Where                                       |
| -------------------------------------------------------- | ------ | ------------------------------------------- |
| Unlimited depth, several properties, moving, breadcrumbs | Done   | `test/assets.test.ts`, `e2e/assets.spec.ts` |
| Assets in a place, with or without the places inside it  | Done   | Same files                                  |
| Moving many assets at once                               | Done   | Same files                                  |

## 6. Visual maps

| Requirement                                                    | Status |
| -------------------------------------------------------------- | ------ |
| Pictures of places, markers, zones, zoom, links between levels | 0.3    |
| Marker positions that survive resizing                         | 0.3    |
| Creating markers on a phone and with a keyboard                | 0.3    |

## 7. Custody and lending

| Requirement                                                 | Status                                               |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| Check out, check in, transfer, extend, condition and photos | 0.4                                                  |
| Lending to somebody without an account                      | Partly. The list of people exists. Loans come in 0.4 |
| Overdue loans, reminders and history                        | 0.4                                                  |
| No two checkouts of one thing                               | 0.4                                                  |

## 8. Maintenance

| Requirement                                                    | Status |
| -------------------------------------------------------------- | ------ |
| One-off, recurring, seasonal and usage-based schedules         | 0.5    |
| Checklists, costs, instructions, providers, photos and history | 0.5    |

## 9. Tasks

| Requirement                                                               | Status |
| ------------------------------------------------------------------------- | ------ |
| Tasks, subtasks, checklists, priorities, dependencies, private and shared | 0.5    |
| List, grouped and board views, with filters                               | 0.5    |

## 10. Calendar

| Requirement                                                       | Status    |
| ----------------------------------------------------------------- | --------- |
| Day, week, month and agenda views with everything that has a date | 0.5       |
| Calendar file export and subscriptions                            | 0.5       |
| CalDAV                                                            | After 1.0 |

## 11. Notifications

| Requirement                                           | Status | Where                                                   |
| ----------------------------------------------------- | ------ | ------------------------------------------------------- |
| Jobs that survive restarts and never run twice        | Done   | `test/scheduler.test.ts`. Runs the nightly backup today |
| In-app and email reminders, preferences and intervals | 0.4    |                                                         |
| Browser push, ntfy and Gotify                         | 0.4    |                                                         |
| Webhooks                                              | 0.6    |                                                         |

## 12. People and households

| Requirement                                                             | Status                             | Where                                                                                                                        |
| ----------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Accounts, secure sign-in, profiles and password management              | Done                               | `test/setup-and-accounts.test.ts`                                                                                            |
| Password reset without an email server                                  | Done                               | Same file, and `e2e/server.spec.ts`                                                                                          |
| Household invitations                                                   | Done                               | `test/households.test.ts`                                                                                                    |
| Roles: system administrator, administrator, member, read only and guest | Done                               | `test/permissions.test.ts`                                                                                                   |
| Independent households on one server, and people in several             | Done                               | Same file                                                                                                                    |
| Access enforced by the server                                           | Done                               | Every route, for every role                                                                                                  |
| Shared and private assets and tasks                                     | Assets are done, tasks come in 0.5 | [Private items and guests](decisions/0013-private-items-guests-and-views.md). `test/private.test.ts`, `test/sharing.test.ts` |
| Notification preferences                                                | 0.4                                |                                                                                                                              |
| Two-factor sign-in, OpenID Connect and passkeys                         | 0.6                                |                                                                                                                              |
| Deleting an account                                                     | Partly                             | Accounts can be disabled. Deleting comes in 0.2                                                                              |

## 13. Import and export

| Requirement                                                                       | Status                                                            |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Excel and CSV import with matching, checks, preview and duplicates                | Done. See [spreadsheets](decisions/0011-spreadsheets.md)          |
| Excel and CSV export                                                              | Done                                                              |
| Complete export and import with files, relationships and a manifest. JSON and XML | 0.6                                                               |
| Backups kept apart from exports                                                   | Done. See [Backups](backups.md#backups-and-exports-are-different) |
| No passwords or keys in exports                                                   | 0.6                                                               |

## 14. Dashboard and reports

| Requirement                                                         | Status                                         |
| ------------------------------------------------------------------- | ---------------------------------------------- |
| Widgets that can be arranged                                        | 0.6. The home page shows the basics until then |
| Inventory, insurance, value, maintenance, loan and disposal reports | 0.6                                            |

## 15. Search, labels and scanning

| Requirement                                          | Status                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| Search, filters, sorting and saved views             | Done, also for a household's own fields. `test/views.test.ts` |
| QR codes, printable labels and scanning with a phone | 0.3                                                           |

## 16. More for assets

| Requirement                                                                  | Status                                                                                                                          |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Activity and audit log                                                       | Done for everything that exists. `test/households.test.ts`                                                                      |
| Relationships, components, bulk changes, duplicate detection, trash          | Done. See [related assets](decisions/0012-value-insurance-and-related-assets.md). `test/related.test.ts`, `test/assets.test.ts` |
| Warranties, insurance, stock levels and usage logs                           | Partly. Warranty dates, insurance and stock levels are done. Reminders come in 0.4, and usage logs with maintenance in 0.5      |
| Shopping lists, suppliers, projects, kits, spare parts, replacement planning | Partly. Kits and spare parts are done. The rest comes in 0.5 to 1.x                                                             |
| Reading receipts on the server itself, Home Assistant                        | After 1.0                                                                                                                       |

## 17. Interface

| Requirement                                                             | Status | Where                                                                                                  |
| ----------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| Works on computers, tablets and phones                                  | Done   | Every browser test runs at desktop and phone size. Real iPhones and Android phones have not been tried |
| Contrast, keyboard use and screen reader labels to WCAG 2.2 AA          | Done   | Automatic checks on every page. No person who uses a screen reader has tried it                        |
| Validation messages, loading and empty states, confirmations and toasts | Done   | `e2e/household.spec.ts`                                                                                |
| Install on a phone                                                      | 0.3    | Can be added to the home screen today, without offline use                                             |

## 18. Regions and languages

| Requirement                                                  | Status                     | Where                                                 |
| ------------------------------------------------------------ | -------------------------- | ----------------------------------------------------- |
| Currency, date, time, time zone and units for each household | Done                       | `src/web/lib/regional.test.ts`                        |
| Australian dollars, dates, time zones and metric units       | Done                       | `e2e/first-start.spec.ts`                             |
| Schedules that stay right over daylight saving               | Done for backups           | `test/scheduler.test.ts`. Recurring work comes in 0.5 |
| Ready for translation                                        | Done                       | All text is in `src/web/locales/en.json`              |
| A choice of language                                         | When there is a second one |                                                       |

## 19. Security and reliability

| Requirement                                                         | Status | Where                             |
| ------------------------------------------------------------------- | ------ | --------------------------------- |
| Password hashing, sessions, input checks, rate limits and audit log | Done   | `test/setup-and-accounts.test.ts` |
| No household can read another's records                             | Done   | `test/permissions.test.ts`        |
| No administrator can read what others keep private                  | Done   | `test/private.test.ts`            |
| Protection against forged requests                                  | Done   | `test/setup-and-accounts.test.ts` |
| Safe migrations, with a backup first                                | Done   | `test/migrate.test.ts`            |
| Warning when two people edit the same thing                         | Done   | `test/households.test.ts`         |
| Nothing secret in logs or the repository                            | Done   | `src/server/logger.ts`            |
| Safe uploads and private downloads                                  | Done   | `test/files.test.ts`              |

## 20. API

| Requirement                            | Status | Where                             |
| -------------------------------------- | ------ | --------------------------------- |
| Documented API                         | Done   | `/api/docs`, `e2e/server.spec.ts` |
| Tokens that can be limited and revoked | 0.6    |                                   |
| Webhooks                               | 0.6    |                                   |

## 21. GitHub

| Requirement                                                    | Status | Where                                               |
| -------------------------------------------------------------- | ------ | --------------------------------------------------- |
| Documents, templates and licence                               | Done   | This repository                                     |
| Tests, code quality, dependency and security checks            | Done   | `checks.yml`, `codeql.yml`, `dependabot.yml`        |
| Images for both processors, and releases                       | Partly | `publish.yml` has not run yet                       |
| Semantic versions, and stable tags apart from development ones | Done   | [Which image to use](install.md#which-image-to-use) |

## 22. Tests

| Kind                                                                           | Status            | Where                                                                                                       |
| ------------------------------------------------------------------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------- |
| Unit, API, permission, migration, backup and restore                           | Done              | `test/`                                                                                                     |
| Whole journeys at two screen sizes                                             | Done              | `e2e/`                                                                                                      |
| Container                                                                      | Done              | `docker/smoke-test.sh`                                                                                      |
| Import and export, thousands of assets, large uploads, lending, recurring work | With each feature | Thousands of assets: `test/assets.test.ts`. Spreadsheets: `test/import.test.ts`, `e2e/spreadsheets.spec.ts` |

## 23 and 24. Roadmap and ways of working

| Requirement                                  | Status | Where                                                              |
| -------------------------------------------- | ------ | ------------------------------------------------------------------ |
| Roadmap, backlog, traceability and decisions | Done   | [Roadmap](backlog.md), this page, [decisions](decisions/README.md) |
