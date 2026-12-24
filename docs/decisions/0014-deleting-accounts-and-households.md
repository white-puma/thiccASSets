# 14. Deleting accounts and households

**Accepted**, 24 December 2026, for version 0.2.

## Why

Until now an account could only be disabled, and a household could not be removed at all. People move out, try something and want to be rid of it, or simply have the right to be forgotten. But other people live with what they added, and must not lose it.

## What we chose

- **Whoever has an account can delete it**, under Settings. A server administrator can delete anybody else's. Both have to enter their own password.
- **What belongs to the household stays**: the assets, locations and documents that somebody added, their name in the list of people and as an owner, and their name in the history. Without the names, the history would no longer say who moved the drill. An administrator can rename the person in the list.
- **What belongs to the account goes**: the email address, the password, sessions, [private assets](0013-private-items-guests-and-views.md) with their files and history, and views that nobody else could use. Views for the whole household stay, and belong to an administrator from then on.
- **A household where nobody else is goes along**, because nobody could ever open it again. The dialog names each of them. The names go back to the server with the password, so if one more would go in the meantime, nothing is deleted.
- **Nobody can leave others stranded.** The only administrator of a household with other members has to choose another one first, and so does the only administrator of the server.
- **A household can be deleted by the last person in it.** With others there, they have to be removed first, so nobody loses their things in one click of somebody else.
- **Server administrators decide who can create a household**: only they, as before, or everybody with an account. It is a switch under Server → Households and not an environment variable, because it can change at any time and nothing has to restart.

## What follows

- There is no trash for accounts and households. The way back is a backup, and until old backups are gone, they still hold everything that was deleted.
- Files leave the disk with the next nightly clean-up.
- If the only administrator of a household is no longer there, a server administrator can make a password reset link for that account, sign in with it, and choose somebody else.
