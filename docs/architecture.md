# Architecture

One Node.js program serves the web interface and the API, runs the scheduled jobs, and keeps everything in one SQLite file, with photos and documents beside it. There is one container and nothing else to run. The reasons are in [decisions](decisions/README.md).

```mermaid
flowchart LR
  B[Browser] -->|HTTP| A
  subgraph Container
    A[Access check] --> R[Routes] --> S[Services] --> D[(SQLite)]
    J[Scheduler] --> S
    J --> K[Backups]
  end
  D --- V[/data/]
  K --- V
```

## Where things are

| Folder                       | What is in it                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/shared`                 | Roles, permissions, and the schema of every request and answer. Used by both sides                         |
| `src/server/http`            | Routes. Each one says who may use it, checks the input and calls a service                                 |
| `src/server/services`        | The rules, one file for each area. The only code that changes records                                      |
| `src/server/db`              | Tables, the connection and the migration runner                                                            |
| `src/server/auth`            | Passwords and sessions. The only code that touches Better Auth                                             |
| `src/server/backup`          | Making and restoring backups                                                                               |
| `src/server/files`           | What a file is, and the copies made of a picture                                                           |
| `src/server/scheduler`       | Jobs that survive restarts                                                                                 |
| `src/server/lifecycle.ts`    | What happens at start: restore if asked, back up, migrate, listen                                          |
| `src/web`                    | The interface: React, with pages, components and one file of text for each language                        |
| `src/web/lib/spreadsheet.ts` | Reading and writing [spreadsheet files](decisions/0011-spreadsheets.md), which only happens in the browser |
| `migrations`                 | Plain SQL, made by `npm run db:generate` and never edited after a release                                  |
| `test`, `e2e`                | Server tests, and browser tests                                                                            |
| `docker`                     | The container's start script, health check and smoke test                                                  |

## Who may do what

`src/shared/access.ts` is the only place that says what a role can do. Every route declares its access:

```ts
config: {
  access: 'public';
} // anybody
config: {
  access: 'user';
} // anybody signed in
config: {
  access: 'system-admin';
} // server administrators
config: {
  access: {
    household: 'people.write';
  }
} // members whose role has this capability
```

- **The app does not start** if a route forgets to declare it.
- The check runs before the route's own code. Services then read only records with that household's ID.
- Somebody outside a household gets the same "not found" as for a household that does not exist, so addresses reveal nothing.
- Server administrators manage accounts, households and backups, and see how much room each household takes. They do not see inside a household they do not belong to. Somebody with access to the server's disk or to a backup file can, of course, read everything, so downloading a backup [asks for the password again](decisions/0007-downloading-backups.md).
- **Private assets** belong to one account, whatever the role of anybody else. `src/server/services/visibility.ts` is [the only place that says who sees an asset](decisions/0013-private-items-guests-and-views.md), and services cannot read assets without saying for whom.
- The interface hides what a role cannot do, but only as a courtesy.

The permission tests read the list of routes from the running app, so a new route is tested without anybody remembering to add it.

| Role          | Now                                                                                                                           | Later                  |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Administrator | Everything in the household except what others keep private, including members, settings, activity and emptying the trash     |                        |
| Member        | Manage assets, locations, categories, statuses, fields, templates and the list of people. Choose what guests see. See members | Manage loans and tasks |
| Read only     | See all of that, and change nothing but their own saved views                                                                 |                        |
| Guest         | See what is shared with them, without prices, serial numbers, notes, receipts or history                                      |                        |

## Data

IDs are UUIDv7, so they sort by time and reveal nothing about how many records exist. Times are stored in UTC and shown in the household's time zone.

| Table                                           | What it holds                                                                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `user`, `account`, `session`, `verification`    | Accounts, password hashes and sessions                                                                                             |
| `password_reset`, `invitation`                  | One-time links. Only a hash of the link is stored                                                                                  |
| `household`, `membership`                       | Households, and each person's role in them                                                                                         |
| `person`                                        | Anybody who owns, borrows or looks after something, with or without an account                                                     |
| `location`                                      | The tree of locations. Each one says what kind it is and what it is inside                                                         |
| `asset`                                         | One item, or a number of the same thing. Also says who added it, and to whom it is private                                         |
| `stock`                                         | [Where each asset is](decisions/0008-where-assets-are.md), and how many are there                                                  |
| `co_owner`, `tag`, `tagging`                    | Who else owns an asset, and its tags                                                                                               |
| `category`, `status`                            | Lists each household can change. A status can mean that something is gone                                                          |
| `custom_field`, `field_category`, `field_value` | [Fields a household added](decisions/0010-fields-and-templates.md), the categories they are for, and what each asset has in them   |
| `template`                                      | What a new asset can start with                                                                                                    |
| `asset_file`                                    | The name, kind and size of each [photo and document](decisions/0009-photos-and-documents.md). The files themselves are in `files/` |
| `valuation`                                     | [What an asset was worth](decisions/0012-value-insurance-and-related-assets.md), one line for each day somebody said so            |
| `asset_link`                                    | Which two assets belong together, and whether one is a part, accessory, spare part or consumable of the other, or in its kit       |
| `not_copy`                                      | Pairs of assets that look the same, and that somebody said are different things                                                    |
| `policy`, `insured_asset`                       | Insurance policies, and what is covered by those that cover only chosen assets                                                     |
| `share`                                         | Which location or asset is [shared with which guest](decisions/0013-private-items-guests-and-views.md)                             |
| `saved_view`                                    | A search with its filters and order, under a name                                                                                  |
| `server_setting`                                | What server administrators choose in the interface, such as who can create a household                                             |
| `audit_log`                                     | Who changed what, and when. Also the history of each asset                                                                         |
| `job`                                           | When each scheduled job runs next, and how the last run went                                                                       |
| `schema_migration`                              | Which migrations have run                                                                                                          |

Prices are whole numbers of the smallest unit, such as cents, and each asset has its own currency.

Records people edit have a `version`. A change says which version it started from, and is refused if somebody else changed the record in between.

The tables planned for later versions are listed in the [roadmap](backlog.md).

## Starting, upgrading and restoring

1. If a restore was asked for, back up the current data, check the chosen backup and its checksum, and swap the data over. If that fails, swap it back.
2. Refuse a database that has migrations this version does not know.
3. If there are new migrations, make a backup, then run each in its own transaction and check every link between tables.
4. Start the scheduler. A job that was missed runs once, now.

## Security

- Passwords are hashed with scrypt. Sessions are random tokens in `HttpOnly`, `SameSite` cookies, and end when the password changes.
- Changes must come from the page's own address, which stops other websites from using a visitor's session.
- Sign-in, setup and one-time links allow 10 tries in 5 minutes from each address.
- A strict content security policy allows no outside scripts, fonts or images. Nothing is loaded from the internet, and nothing is sent there.
- What an uploaded file is comes from its content. Only pictures and PDF files open in the browser, and pictures are [made anew](decisions/0009-photos-and-documents.md) in a process of their own.
- The log leaves out cookies and secret links.
- The container runs as an ordinary user with no root powers and a read-only file system.
