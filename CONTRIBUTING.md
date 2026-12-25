# Contributing

Thanks for your interest! Issues and pull requests are welcome.

## Before opening a pull request

```sh
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

CI runs the same checks on Linux and macOS, plus a build with the minimum
supported Rust version (see `rust-version` in `Cargo.toml`).

## Where things go

- `crates/sb-core`: the engine. It must stay free of UI code and third-party
  services (no Google, no HTTP server, no terminal UI), so anyone can build on it.
- `crates/sb-memory`: the public memory API on top of `sb-core`. It must build
  without a network stack (`cargo tree -p sb-memory` has no reqwest, ratatui or
  tiny_http; CI checks it).
- `crates/sb-bench`: offline retrieval and answer benchmarks. Downloaded
  datasets stay out of git (LoCoMo is CC BY-NC).
- `src/`: the `sb` application (CLI, dashboard, HTTP API, integrations).
- `web/`: the browser UI. Plain HTML, CSS and JavaScript, no dependency and no
  build step; everything rendered goes through `esc()` or `md()`. Shared code is
  in `web/js/core.js`; a new view is one `web/js/<view>.js` (+ optional CSS), a
  sidebar link in `index.html` and an entry in `ASSETS` in `src/server.rs`.

## Guidelines

- **No network and no paid inference in tests.** Use the mock provider and the
  fake calendar backend (see `tests/pipeline.rs`).
- **Notes have no syntax.** Understanding text is the model's job; Rust splits,
  validates, plans, searches and undoes. The model returns JSON that Rust
  validates; it never gets tools.
- **Never call the model on its own** from the dashboard or the nvim plugin: AI
  commands run only when the user starts them.
- **Never write the user's journals.** Generated notes only change inside their
  `sb:begin` / `sb:end` blocks.
- Interface text goes through `tr("français", "English")` in the dashboard and
  `STRINGS` in `web/js/core.js` so both languages stay complete.
- Keep defaults neutral: prompts and examples must not assume one person's
  domains. Personal taxonomies belong in `[taxonomy]` in `config.toml`.
- Keep the docs in sync: the command table in `docs/commands.md` and `CHANGELOG.md`
  (under *Unreleased*).

## Reporting bugs

Please include `sb --version`, your OS and terminal, the command you ran, and the
output of `sb doctor`. Do not paste private journal content or tokens. Security
issues: see [SECURITY.md](SECURITY.md).

By contributing, you agree that your contributions are licensed under the
project's terms (MIT OR Apache-2.0).
