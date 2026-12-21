# 2. TypeScript on both sides, with no build step for the server

**Accepted**, 21 December 2026, for version 0.1.

## Why

Contributors should need one language and as few tools as possible.

## What we chose

Node.js 26 runs the server's TypeScript files as they are. React and Vite make the interface. Both sides share the request schemas in `src/shared`, so they cannot disagree.

## What follows

- What you read is what runs, and errors point at the real line.
- The server can use only TypeScript that Node can strip away: no enums, no parameter properties, and imports end in `.ts`. The type checker enforces this.
- Memory use is higher than the same thing in Go. The goal is to stay under 250 MB.
