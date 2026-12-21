# Contributing

Thank you for helping. Bug reports, install reports from real hardware, translations and code are all useful.

## Before you write code

- **A bug:** open an issue, or a pull request if the fix is small.
- **A feature:** look at the [roadmap](docs/backlog.md) and open an issue first. We build one phase at a time, so that each release is finished.
- **A security problem:** follow [SECURITY.md](SECURITY.md) instead.

## Getting started

You need Node.js 26 and Git.

```sh
git clone https://github.com/white-puma/thiccASSets.git
cd thiccASSets
npm ci
npm run dev
```

Open `http://localhost:5173`. The interface reloads as you type, and the server restarts when its files change. Data goes into `data/`, which Git ignores. Delete it to start again.

| Command                                                                     | What it does                                                                  |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run check`                                                             | Checks style and common mistakes. `npm run fix` corrects what it can          |
| `npm run typecheck`                                                         | Checks types                                                                  |
| `npm test`                                                                  | Runs the server tests                                                         |
| `npm run build && npm run test:e2e`                                         | Runs the browser tests. The first time, run `npx playwright install chromium` |
| `npm run db:generate -- --name <what_changed>`                              | Writes a migration after you change `src/server/db/schema.ts`                 |
| `docker build -t thiccassets:dev . && docker/smoke-test.sh thiccassets:dev` | Builds the container and tests it                                             |

GitHub runs all of these for each pull request.

## How we work

- Read [Architecture](docs/architecture.md) first. It is short.
- **Permissions live on the server.** Every route declares who may use it, and every record query includes the household's ID. If you add a rule about single records, add a test that somebody without access is refused.
- **Migrations are for ever.** Never edit one that has been released. Add another.
- **Tests come with the change.** A feature is done when it is built, tested, and in the documents.
- **All text** goes in `src/web/locales/en.json`, in short, plain sentences.
- **The interface** has to work on a phone, with a keyboard, and in both themes. The browser tests check each page with `checkPage`.
- **New packages** need a reason. A few lines of our own are often better. Their licence must be compatible with the AGPL.
- The name is always written **ThiccASSets**, except where capitals are not allowed.
- Keep commits small, and say what changed and why.

A big choice, such as a new kind of storage, gets a short page in [decisions](docs/decisions/README.md).

By contributing, you agree that your work is under the project's [licence](LICENSE), and to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Releasing

For maintainers:

1. Set the version in `package.json` with `npm version <x.y.z> --no-git-tag-version`. Describe it in `CHANGELOG.md`, and update `docs/requirements.md`.
2. Merge that to `main`. Every merge also publishes the `edge` image.
3. Open **Actions → Publish → Run workflow** on `main`.

This runs all checks, publishes the numbered images for both processors, and creates the tag and the GitHub release from the changelog. It refuses a version that exists already.
