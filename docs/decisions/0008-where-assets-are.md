# 8. Where assets are, their history, and search

**Accepted**, 24 December 2026, for version 0.2.

## Why

Three questions come up on almost every page: where is it, what happened to it, and how do I find it. Each could have its own set of tables that has to agree with the others. When they disagree, somebody walks to the wrong shelf.

## What we chose

- **One table says where things are.** Each row of `stock` is an asset, a location and a number. A single item has one row. Twelve chairs in two rooms have two. Where a single item _belongs_ is a separate field on the asset, so that a drill on loan to the garden table still knows its drawer.
- **One tree of locations.** A property, a room and a box are all locations, and each says what kind it is. Nothing limits how deep they go. A move that would put a location inside itself is refused.
- **The history is the activity log.** Moves, changes and new owners are written there in the same transaction as the change, with the names as they were on that day. There is no second table of past locations or owners.
- **Search reads every asset.** Each asset keeps its own words in one column, in lower case and without accents. The names of its locations, category, owners, tags and status are looked up at the moment of the search, so renaming a room needs no rebuilding.

## What follows

- The full-text index of SQLite is not used. It finds only the beginnings of words, and part of a serial number is a common thing to look for. With 10,000 assets in 2,000 locations nested 60 deep, a search takes about 30 milliseconds. A test keeps an eye on that.
- Search has no ranking and forgives no typing mistakes.
- Deleting an asset for good leaves its lines in the household's activity list.
- Deleting a location moves what is inside it up one level. It never deletes an asset.
