# 10. A household's own fields, and templates

**Accepted**, 24 December 2026, for version 0.2.

## Why

A trailer has a number plate, a smoke alarm has a battery type, and a heater has a wattage. A box for each of those on every asset would make the form endless, and somebody would still miss theirs. And whoever adds the tenth pack of batteries does not want to fill in the same nine boxes again.

## What we chose

- **Each household adds the fields it needs**, of six types: text, number with a unit, date, yes or no, one of several choices, and a web address. A field is for every asset, or for some categories with everything inside them.
- **Values are text in a table of their own**, one row for each asset and field, written the same way whatever somebody typed: "1,200" becomes `1200`. One function that the server and the interface share decides what fits a type.
- **The type of a field never changes**, because values would stop fitting. The name, unit, choices and categories can.
- **A choice has an ID**, so renaming one changes it everywhere, and removing one removes it from its assets.
- **Nothing disappears by accident.** An asset that moves to a category without a field keeps what it has in it, and still shows it. When a category is deleted, its fields go along with its assets to the category above.
- **A web address starts with `http` or `https`.** Anything else, such as `javascript:`, is refused.
- **A template is a filled-in form**, kept as one piece. It leaves out what is different for each asset, such as the serial number, the dates and the asset tag. Making an asset copies the template, and there is no link between them after that.
- **What a template mentions may be gone.** It then leaves that out, so deleting a category or a person never has to wait for a template.

## What follows

- The history of an asset keeps the name and the value a field had at the time, so it can still be read after the field is deleted.
- Changing a template does not change the assets that were made with it.
- A household can have 100 fields, and a field can have 100 choices.
- Search finds what is in the fields. Filtering and sorting by one comes with saved views.
