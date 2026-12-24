# 11. Importing and exporting spreadsheets

**Accepted**, 24 December 2026, for version 0.2.

## Why

Many people already have a list of what they own, in Excel, in Google Sheets or in another app. Nobody types that again. No two of those lists look the same: one has a column "Room", another "Where", and dates and prices come in every shape. And people want to be able to leave, with everything they put in.

## What we chose

- **The browser reads and writes the files.** The server gets rows of text and numbers, never a file that somebody made elsewhere. A damaged or hostile spreadsheet can at most stop that one browser tab.
- **One library, [hucre](https://github.com/productdevbook/hucre)**, which has no dependencies of its own and reads Excel, OpenDocument and CSV. It is loaded only when somebody opens or makes a spreadsheet, and is not in the server at all. The first plan named two packages, one to read Excel and one to write it. This one does both, and other formats as well.
- **Columns are guessed, and people correct the guess.** The app knows its own names for them, and what people and Homebox call them. It also finds the row with the column names if there is a title above it.
- **Checking and importing run the same code**, so the preview shows what will happen. Nothing changes before the button is pressed, and then everything is added or nothing is.
- **Nothing in a row is lost.** A price that cannot be read or a column that has no place goes in the notes, in the words it came in, and the preview points it out.
- **One clear date decides for all of them.** With "25/12/2024" anywhere in the list, "03/04/2025" is in April. Without such a date, it is read the way the household writes dates.
- **Missing locations, categories and people are added**, unless somebody says not to. "Home › Garage" and "Home > Garage" are both ways to a location.
- **What is there already is left out**: an asset with the same serial number, or with the same name, brand and model. Somebody can choose to add it anyway.
- **Assets keep their number** if no other asset has it, so that labels stay right.
- **An export has the same columns an import knows**, in the household's own words. Something kept in several locations has a row for each, and only the first has the prices, so that adding up a column gives the right answer.

## What follows

- Importing only adds. It does not change an asset that exists, even if the spreadsheet says something else.
- One import can have 5,000 rows, and takes about 3 seconds for that on an ordinary computer. The server answers nobody else meanwhile. Longer lists have to be split.
- Photos, documents and history are not in a spreadsheet. They come with the complete export in version 0.6.
- A location that an import adds gets a likely type, such as a room inside a home. Somebody may have to correct that.
- In CSV files, text that starts with `=`, `+`, `-` or `@` gets a `'` in front. Otherwise, a spreadsheet app could run it as a formula. An import takes it off again.
