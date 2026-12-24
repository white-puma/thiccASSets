# 12. Value over time, insurance, related assets and copies

**Accepted**, 24 December 2026, for version 0.2.

## Why

People keep a list like this for the day something is stolen, sold or insured. Then they need to know what it is worth, what it was worth before, and whether the insurance would pay enough. And few things stand alone: a drill has batteries and a charger, a computer has parts that are worth recording, and a camera bag holds a kit.

## What we chose

### Value

- **What somebody says always wins.** "Worth now" is a box that people fill in. The app only works out a value while that box is empty.
- **Two ways to lose value**: the same amount each year until only a rest is left, or the same share of what is left each year. Both start from the price and the day of buying, and both can stop at an amount. Accountants know more ways. Homes do not need them.
- **An estimate is never stored.** It is worked out when somebody looks, so it cannot be out of date.
- **Each value that somebody enters is kept with its day.** A second one for the same day replaces the first. An older day can be added later, such as from an old appraisal. The latest day is what counts as "Worth now".

### Insurance

- **A policy covers everything, one location, or chosen assets.** The first two need no upkeep: what is bought tomorrow is covered as well.
- **A location covers what belongs there**, not what is there today. A drill that is lent out is still insured at home.
- **The app adds up the cost to replace, and compares that with what the policy pays.** Where nobody filled in the cost to replace, it takes the price paid, and then what it is worth. It says how many assets it could not count.
- **Assets in another currency are not counted**, because the app does not know exchange rates yet. It says so instead of guessing.

### Related assets

- **One link between two assets, with one of five kinds**: part, accessory, spare part, consumable, or in a kit. Each asset shows it from its own side, so nobody enters it twice.
- **Assets stay equal.** A part is an asset with its own number, price and history, and can move to another computer. Parts can have parts.
- **Moving something can take along** its parts, its accessories and what is in its kit. Only what is in the same place moves, and what was only visited stays. Spare parts and consumables stay on their shelf.

### Copies

- **The app points out, and people decide.** Two assets may be the same if they share a serial number, a barcode, or a name, brand and model. Two different serial numbers mean two things.
- **"These are different things" is remembered** for those assets, so nobody is asked again.
- While somebody adds an asset, the form says if there is one like it already.

## What follows

- Copies are not merged. One of them goes to the trash, and its photos and details go along. Somebody has to move over what they want to keep first.
- An amount for a number of things is for all of them together, not for each.
- A policy cannot have documents yet, and nobody is reminded when it renews, apart from a mark in the list during the last 30 days. Reminders come in version 0.4.
- When the location of a policy is deleted, the policy covers the level above it. Without one, it covers nothing, and says so.
- Values, links and policies are in backups. A spreadsheet has the latest value and how something loses value, but not older values, links or policies.
