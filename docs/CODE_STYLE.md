# Code style and quality

Dropy source should be readable inside the files, not just organized into directories.

## Automatic checks

- **Prettier** formats TypeScript, TSX, CSS, HTML, JSON, YAML and Markdown. Use two spaces,
  single quotes in JavaScript and a preferred line width of 100 characters. Long strings and
  URLs may exceed that width rather than being rewritten.
- **ESLint** checks JavaScript and TypeScript, including React Hook dependencies, unused code
  and explicit `any`. Control-flow statements must use braces, even for an early return.
- **EditorConfig** keeps editor indentation, line endings and final newlines consistent.
- **rustfmt** formats Rust with four-space indentation. **Clippy** checks Rust code when the
  native build prerequisites are installed.

```sh
npm run format
npm run lint:fix
npm run format
npm run check
```

`lint:fix` applies safe automatic fixes; it does not replace reviewing the changes. Run
`format` after it because adding braces can change line wrapping. `check` runs format
validation, lint, type checking and unit/integration tests without rewriting files.
Run the end-to-end transfer suite separately with `npm run test:e2e`.

With Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) installed:

```sh
npm run format:rust
npm run format:rust:check
npm run lint:rust
```

CI checks Prettier and ESLint before building and testing the web code. A separate job checks
Rust formatting. The standalone Rust coordinator has its own tests and Clippy gate without
WebView prerequisites; use `npm run test:native` and `npm run lint:native`. CI also runs the
browser transfer suite against that Rust service and checks the Linux Tauri host. A host
compilation check is not a distributable package. None of these native commands are part of the
JavaScript-only `check` command.

## Writing readable code

- Use one statement per line. Expand functions, interfaces and JSX instead of compressing
  whole functions or components into a single line.
- Use descriptive names and blank lines between distinct steps. Prefer early returns and
  straightforward branches to deeply nested conditions.
- Keep UI, discovery, pairing, transport and file storage responsibilities separate. Share
  behavior across platforms through clear adapters, not duplicated implementations.
- Add types at module boundaries. Narrow unknown input instead of using `any` or unchecked
  casts to silence errors.
- Handle errors deliberately. Document intentional best-effort cleanup or recovery rather
  than silently swallowing unexpected failures.
- Comment on the reason for a decision, security boundary or platform limitation. Do not
  narrate obvious syntax.
- Add abstractions or dependencies only when they solve an actual need.
- Keep formatting-only changes separate from changes to behavior whenever possible, and
  preserve other contributors' work.

Do not disable lint rules project-wide to make a check pass. Any necessary local exception
must be narrow and explain why it is safe. Passing a formatter is not proof of good design;
tests and code review still matter.
