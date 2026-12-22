# Security

## Reporting a problem

Please **do not open a public issue** for something that could put people's data at risk.

Use [**Report a vulnerability**](https://github.com/white-puma/thiccASSets/security/advisories/new) on the Security page of this repository. Only the maintainers can see it. Tell us the version, what an attacker needs, what they could do, and how to repeat it.

This is a small volunteer project. We aim to answer within a week, to fix serious problems before anything else, and to credit you if you would like that.

## Which versions get fixes

Only the newest release. Before 1.0 there are no older versions with separate fixes.

## What we want to hear about

- Reading or changing records of a household you do not belong to, or going beyond your role
- Getting around sign-in, invitations or reset links
- Running code, or reading files the app should not show
- Secrets in logs, answers or the repository

## What the app does not protect against

- Somebody with access to the server's disk, or to a backup file. They can read everything
- Somebody listening on your network, if you use plain HTTP. See [HTTPS](docs/https.md)
- A server administrator. They manage accounts, can download backups with their password, and can restore the whole server

[Architecture](docs/architecture.md#security) describes the protections in place.
