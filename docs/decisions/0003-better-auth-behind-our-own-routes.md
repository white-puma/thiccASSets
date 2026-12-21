# 3. Better Auth, behind our own routes

**Accepted**, 21 December 2026, for version 0.1.

## Why

Writing password and session handling ourselves would be a security risk. We will also want two-factor sign-in, passkeys and single sign-on.

## What we chose

Better Auth hashes passwords and manages sessions. Only `src/server/auth` uses it, and its own web addresses are not reachable. Our routes call it, so they get the same access check, limits, audit log and API description as everything else.

Accounts, invitations, reset links, households and roles are our own code.

## What follows

- There is no second, unlisted way to sign in or register.
- Replacing the library would touch one folder.
- When we turn on one of its plugins, we have to write a route for it.
- People open the app over HTTP at home and HTTPS from outside, so the secure mark on cookies is decided for each request.
