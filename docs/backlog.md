# Roadmap and backlog

Each phase ends in a release you can install, and the next one starts only when its test passes. Every phase also brings permission tests, an upgrade test from the release before, and updated documents.

| Phase                              | Version | What it brings                                                                                                     | Done when                                                                           |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 1. Foundation                      | 0.1     | Sign-in, households, roles, themes, logo, container images, tests, backup and restore                              | A fresh install restores from a backup, and no household can read another's records |
| 2. Assets and places               | 0.2     | Assets, categories, custom fields, photos and documents, the location tree, search, spreadsheet import and export  | Thousands of assets in deep locations can be added, moved, found and exported       |
| 3. Maps and labels                 | 0.3     | Pictures of places with markers, QR labels, scanning, installing on a phone                                        | Somebody can go from a floor plan to the right shelf on a phone                     |
| 4. Lending and reminders           | 0.4     | Checking out and in, loans, custody history, notifications                                                         | A drill is lent, a reminder arrives once, and the history is complete               |
| 5. Maintenance, tasks and calendar | 0.5     | Schedules, meters, tasks, checklists, chore rotation, the calendar                                                 | Recurring work stays right over a change to daylight saving                         |
| 6. Reports and integrations        | 0.6     | Dashboard, reports, complete export and import, API tokens, webhooks, single sign-on, two-factor sign-in, passkeys | A full export goes into an empty installation with nothing lost                     |
| 7. Stable                          | 1.0     | Security review, speed, help texts, the first promise not to break things                                          | Confirmed installs on the platforms we name                                         |
| 8. After 1.0                       | 1.x     | Reading receipts, Home Assistant, CalDAV, what the community asks for                                              |                                                                                     |

[Requirements](requirements.md) tracks each item of the original brief.

## Next: phase 2

Not started. In rough order:

1. Location tree, with a type on each level, moving, and a refusal to make loops
2. Assets with identification, ownership, places, money and notes. Individual items and quantities, including split quantities
3. Categories, custom fields, statuses, tags and templates
4. Photos and documents: checks by content, limits, HEIC conversion, location data removed, private downloads
5. Search, filters, saved views, bulk changes
6. Trash that keeps things for 30 days, and a page that shows disk use
7. Import from Excel and CSV with matching, checks and a preview. Export to both
8. Private items that household administrators cannot see, and sharing with guests

## Found along the way

| What                                                                              | Why                                                                                      | When       |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------- |
| Unraid template for Community Applications                                        | Fills in Unraid's form and gives an update button                                        | Before 1.0 |
| Confirmed install steps for TrueNAS, HexOS, Synology, QNAP, Proxmox and Portainer | Nobody has tried them on real hardware                                                   | Before 1.0 |
| Uploading a downloaded backup in the browser                                      | Restoring on a new server means copying the file into a folder first                     | 0.2        |
| Deleting an account                                                               | Only disabling exists today. Deleting has to decide what happens to the person's records | 0.2        |
| Letting people other than server administrators create a household                | Needs a server setting                                                                   | 0.2        |
| Load each area's page only when it is opened                                      | The interface is one 200 KB download. Fine now, not when maps and the calendar arrive    | 0.3        |
| A second language                                                                 | The texts are ready for it. Needs a translator                                           | Any time   |
| Shopping list, suppliers, projects, kits, spare parts, replacement planning       | From the brief. Smaller than the phases, and each needs assets first                     | 0.5 to 1.x |
