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

## Now: phase 2

| Part                                                                                                                                   | Status |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Location tree, with a type on each level, moving, and a refusal to make loops                                                          | Done   |
| Assets with identification, ownership, locations, money and notes. Single items and quantities, including split quantities             | Done   |
| Categories, statuses and tags                                                                                                          | Done   |
| Search, filters and bulk changes                                                                                                       | Done   |
| Trash that keeps things for 30 days                                                                                                    | Done   |
| Uploading a downloaded backup in the browser                                                                                           | Done   |
| Photos and documents: checks by content, limits, HEIC conversion, location data removed, private downloads. A page that shows disk use | Done   |
| Custom fields and templates                                                                                                            | Done   |
| Import from Excel and CSV with matching, checks and a preview. Export to both                                                          | Done   |
| Value history, depreciation, insurance, related assets and duplicates                                                                  | Done   |
| Private items that household administrators cannot see, sharing with guests, and saved views                                           | Done   |

## Found along the way

| What                                                                              | Why                                                                                               | When          |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------- |
| Unraid template for Community Applications                                        | Fills in Unraid's form and gives an update button                                                 | Before 1.0    |
| Confirmed install steps for TrueNAS, HexOS, Synology, QNAP, Proxmox and Portainer | Nobody has tried them on real hardware                                                            | Before 1.0    |
| Deleting an account                                                               | Only disabling exists today. Deleting has to decide what happens to the person's records          | 0.2           |
| Letting people other than server administrators create a household                | Needs a server setting                                                                            | 0.2           |
| Load each area's page only when it is opened                                      | The interface is one 225 KB download. Fine now, not when maps and the calendar arrive             | 0.3           |
| Backups that do not repeat every photo                                            | Each backup holds all photos and documents again, so seven nightly ones take seven times the room | Before 1.0    |
| Changing assets with a spreadsheet, not only adding them                          | An import leaves out what is there already, even if the spreadsheet has newer details             | 0.6           |
| Private locations, categories and people                                          | Only assets can be private, so a location's name can give something away                          | If people ask |
| A second language                                                                 | The texts are ready for it. Needs a translator                                                    | Any time      |
| Merging two copies of an asset                                                    | Today, one of them goes to the trash with its photos and details                                  | 0.6           |
| Documents with an insurance policy                                                | Only assets can have documents. A policy can be a link in its notes                               | 0.4           |
| Shopping list, suppliers, projects, replacement planning                          | From the brief. Smaller than the phases, and each needs assets first                              | 0.5 to 1.x    |
