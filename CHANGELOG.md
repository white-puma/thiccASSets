# Changelog

Changes that matter to people who run ThiccASSets. Versions follow [semantic versioning](https://semver.org). Until 1.0, a release such as 0.2 may ask you to change something, and says so at the top.

## [Unreleased]

What will be version 0.2. It is in the `edge` image now, and [the roadmap](docs/backlog.md) says what is still to come before the release.

### Added

- Locations in a tree as deep as you like, from a property down to a box, that can be moved with everything inside
- Assets with a category, status, condition, tags, serial number and other details, an owner and co-owners, prices in any currency, and a warranty date
- Numbers of the same thing, kept in one location or split over several, with a mark when they run low
- Where an asset is now and where it belongs, with one button to put it back
- The history of each asset: who moved or changed it, and what it was before
- Search in every detail and in the names of locations, owners and tags, with filters and sorting
- Moving, archiving or changing many assets at once
- A trash that keeps assets for 30 days
- Categories and statuses you can change to suit your home, with the statuses in the order you like
- Your own fields, such as a number plate or a battery type: text, numbers with a unit, dates, yes or no, choices and web addresses, for every asset or only some categories
- Templates that fill in a new asset, made from scratch or from an asset you have
- Importing from Excel, OpenDocument and CSV files under **Assets → ⋮**, also from a list that was made elsewhere. You say what each column is and see what happens before anything is added. There is an empty sheet to start with
- Exporting to Excel or CSV: one asset, the ones you selected or filtered, or everything. The file can be imported again
- Photos of an asset, several at a time or straight from a phone's camera, with a viewer you can swipe through. iPhone photos are converted, and the place where a photo was taken is removed
- Receipts, manuals, warranties and any other file kept with an asset
- What an asset was worth over time, and an estimate that goes down each year until you enter a value yourself
- Insurance policies under **Assets → ⋮ → Insurance**: what they cover, when they renew, and whether you are insured for enough to replace it all
- Related assets: parts, accessories, spare parts, consumables and kits. Moving something can take along what belongs to it
- **Assets → ⋮ → Find copies** shows what may have been added twice, and the form for a new asset says so too
- Private assets that only you can see, not even household administrators. Whoever runs the server can still reach them in the database and in backups
- Sharing a location or single assets with guests, who can look at them but do not see prices, serial numbers, notes, receipts or history
- Saved views: a search with its filters and order under a name, for yourself or for everybody in the household
- Filtering and sorting by your own fields
- Deleting an account, by its owner under **Settings** or by a server administrator under **Server → Accounts**. The household keeps what that person added
- Deleting a household, by the last person in it
- A choice under **Server → Households** to let everybody with an account create a household
- A page under **Server → Storage** that shows what takes room
- Uploading a downloaded backup in the browser, so that moving to a new server needs no copying of files

### Changed

- On a phone, People, Settings and Server are now under **More**

### Fixed

- Restoring the oldest of three "Before a restore" backups failed, because making the next one removed it first

## [0.1.0]

The first version. It has accounts, households and backups, but **no assets yet**. Those come in 0.2.

### Added

- First-start setup that creates your account and household, then closes registration
- Invitations by link, with no email server needed
- Five roles, checked by the server on every request, and people who belong to several households
- A list of people without accounts, such as children, neighbours and tradespeople
- Currency, time zone, date format, clock and units for each household
- Password reset by a one-time link from an administrator or the command line, a list of signed-in devices, and disabling accounts
- A record of who changed what
- Nightly backups, backups by hand, restore from the interface or the command line, and an automatic backup before each upgrade
- Downloading a backup in the browser, after entering your password again
- Light and dark themes, for computers and phones
- API documentation at `/api/docs`
- Container images for AMD64 and ARM64 that run without root powers
- The logo and a WebUI link in Unraid's Docker tab

### Known limits

- Install steps for TrueNAS, HexOS, Synology, QNAP, Proxmox and Portainer have not been tried on real hardware
- Accounts can be disabled but not deleted
- Only server administrators can create more households
- A new email address is not checked, because no email is sent
- The app needs a connection to the server. It does not work offline on a phone
- Two-factor sign-in, passkeys and single sign-on come in 0.6
