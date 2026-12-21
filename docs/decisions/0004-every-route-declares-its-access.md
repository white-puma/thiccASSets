# 4. Every route declares its access

**Accepted**, 21 December 2026, for version 0.1.

## Why

The most serious bug this app could have is showing one household's records to another. That usually happens when somebody adds a route and forgets the check.

## What we chose

Each route says who may use it, next to its address. One hook enforces it before any other code. The app refuses to start if a route says nothing. The tests take the list of routes from the running app and try each one as a visitor, as somebody from another household and as every role.

## What follows

- Forgetting the check is an error at once, not a leak later.
- Roles are checked in one small file, `src/shared/access.ts`.
- Rules about single records, such as private items, still belong in the services and need their own tests.
