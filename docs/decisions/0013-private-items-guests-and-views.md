# 13. Private items, guests and saved views

**Accepted**, 24 December 2026, for version 0.2.

## Why

People who live together do not share everything. Somebody hides a birthday present, keeps a diary, or has something they would rather not explain. And sometimes somebody from outside should see a little: the neighbour who waters the plants needs the shed, not the prices of everything in the house.

## What we chose

### Private items

- **Private means private to one account**, not to a role. A household administrator does not see it either. There is no switch that shows it to them.
- **To everybody else it does not exist.** Its address answers "not found", and it is missing from searches, counts, totals, insurance, tags, related assets, copies, exports, the history and the household's activity.
- **One rule in one file.** `src/server/services/visibility.ts` says who sees an asset. Everything that reads or counts assets has to be told for whom, and does not compile without it. A test asks every address in the app before and after somebody adds private things, and expects the same answers.
- **Only whoever added something can make it private.** Otherwise one person could take what belongs to all out of sight.
- **Its past goes with it.** Making something private also hides what the activity said about it before. When it is shown again, the others see what happens from then on.
- **Whoever leaves takes nothing along.** Their private items stay unseen, and are there again if they come back. An administrator sees only how many there are, and can delete them after that person has left.

### Guests

- **A guest starts with nothing.** Members choose what each guest sees: a location with everything in it, or single assets.
- **Guests have addresses of their own** in the API, which pick out what a guest may read: name, brand, model, category, quantity, description, condition, where it is, photos and manuals. A detail added later stays out until somebody decides that guests may see it.
- **They do not see** prices, serial numbers, owners, notes, tags, a household's own fields, receipts, history or anything private. Searching does not look in those either, or a guest could guess them.
- **A shared location is the top** of what they see. Something shared by itself does not say where it is.
- Sharing ends when somebody stops being a guest.

### Saved views

- **A view is a name for a search with its filters and order.** It is not a copy: what fits it tomorrow is in it tomorrow.
- **Everybody can save views for themselves**, also people who can only read. Members can save one for the whole household. Then only they and administrators can change it.
- Everybody sees in a shared view only what they are allowed to see.

## What follows

- **Private is not encrypted.** Whoever runs the server can read everything through the disk or a backup, and could sign in as somebody with a password reset link. The form says so where somebody ticks the box.
- Two things still hint that something exists: numbers of assets that are skipped, and a tag number that is taken already.
- Deleting a location, category or status that a private item uses works as for any other asset, and does not mention it.
- Locations, categories, tags and people are never private. A location called "Present for Sam" gives it away.
- Private tasks come with tasks, in version 0.5.
