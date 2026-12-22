# Changelog

Changes that matter to people who run ThiccASSets. Versions follow [semantic versioning](https://semver.org). Until 1.0, a release such as 0.2 may ask you to change something, and says so at the top.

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
