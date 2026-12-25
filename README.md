<div align="center">

# 🧠 Second Brain

**Write your day in plain words. Get tasks, a searchable memory and a planned week.**

[![CI](https://github.com/jonathan-is-working/second-brain/actions/workflows/ci.yml/badge.svg)](https://github.com/jonathan-is-working/second-brain/actions/workflows/ci.yml)
[![Rust 1.88+](https://img.shields.io/badge/Rust-1.88%2B-b7410e)](#install)
[![License: MIT or Apache-2.0](https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-blue)](#license)

`sb` is a local-first second brain: you keep a Markdown journal, and it builds tasks, notes, a knowledge graph and a calendar from it.
It runs in your browser or your terminal, on Markdown files and one SQLite database that you own.

![The Today view of the web interface: late deadlines, to-dos, a month calendar and the day's schedule](docs/web-today.png)

</div>

## Features

- **Just write your day.** Type, dictate or paste a note, with no syntax or forms. "Send the report by Monday, it's urgent" becomes a dated, prioritised task.
- **Ask your own past.** `sb ask` answers from your notes and cites the dated source. `sb search` looks through memories, notes, tasks and journals without any model.
- **Find your week already planned.** `sb plan --apply` places work sessions around your calendar, with Google Calendar as an option.
- **Keep your journal yours.** The model never edits it, and every task and memory points back to the line it came from. Use the Claude CLI, the Codex CLI, the Anthropic API or no model.

## Install

You need Git, [Rust](https://rustup.rs) 1.88 or later, and one of the Claude CLI, the Codex CLI or an Anthropic API key to have your notes read. CI builds and tests on Linux and macOS.

```sh
git clone https://github.com/jonathan-is-working/second-brain.git
cd second-brain
cargo install --path . --locked
```

This installs `sb`. Check it:

```sh
sb --version
```

`cargo uninstall second-brain` removes the program. Your notes stay in `~/second-brain`.

## Your first day

```sh
sb init                  # creates ~/second-brain (or $SB_HOME)
$EDITOR "$(sb journal)"  # write today
sb ingest                # or keep `sb daemon` running
sb web                   # browser UI (`sb dash` for the terminal)
```

To try a fictional week first, run this from the repository. The script deletes and rebuilds the folder you give it.

```sh
scripts/demo.sh /tmp/sb-demo
SB_HOME=/tmp/sb-demo sb ingest
SB_HOME=/tmp/sb-demo sb web
```

Add `SB_DEMO_PROVIDER=none` before `scripts/demo.sh` to stay offline; the notes then wait for a model.

Settings live in `~/second-brain/config.toml`, every key optional: your areas of interest, the model provider, and your own item types (books, recipes, clients), see [examples/types.toml](examples/types.toml).

## Commands

| Command | Description |
| :--- | :--- |
| `sb web` | Browser UI: today, calendar, journal, tasks, knowledge, graph, collections |
| `sb dash` | Keyboard-driven terminal dashboard, with 9 themes shared with Neovim |
| `sb journal` | Print the path of today's note, creating it if needed |
| `sb ingest` | Read changed notes now (one model call per changed note) |
| `sb search <words>` | Full-text search over memories, notes, tasks and journals, no model |
| `sb ask "<question>"` | Answer from your notes, citing dated sources |
| `sb tasks` / `sb today` | Tasks by priority, today's agenda |
| `sb plan --apply` | Schedule work sessions for the coming days (without `--apply`, a dry run) |
| `sb memory --correct <id> "<text>"` | Correct a memory; the old version stays in its history |
| `sb forget --text "<words>"` | Show what would be erased; add `--yes` to erase a passage and everything derived from it, then check the bytes on disk |
| `sb export` / `sb import <file>` | Portable JSON Lines; import rebuilds memory with no model call |
| `sb undo <id>` | Undo an action from the activity log (`sb log`) |

`sb help` lists everything else (calendar, sync, synth, items, doctor). For editors, there is a [Neovim plugin](contrib/nvim/README.md), or open `~/second-brain/vault` in Obsidian.

## More of the interface

| | |
| :---: | :---: |
| ![Command menu opened over the Today view](docs/web-command-menu.png)<br>`Ctrl K` command menu | ![Tasks as a board with Maybe, To do and Done columns](docs/web-board.png)<br>Tasks as a board |
| ![Week view of the calendar with events and deadlines](docs/web-calendar.png)<br>Calendar | ![Knowledge graph linking areas and items](docs/web-graph.png)<br>Knowledge graph |
| ![Knowledge tree grouped by theme](docs/web-knowledge.png)<br>Knowledge tree | ![Collections view listing books](docs/web-collections.png)<br>Collections |
| ![Terminal dashboard with journal, schedule, tasks and calendar](docs/tui-dashboard.png)<br>Terminal dashboard | ![Themes tab of the terminal dashboard](docs/tui-themes.png)<br>Themes in the terminal |

## Build on it

[`crates/sb-memory`](crates/sb-memory/README.md) is the memory engine alone: Markdown notes in, dated and sourced evidence out, with history, corrections, verifiable erasure and a portable export. Bring any model, or none.

```rust
let mem = sb_memory::Memory::open(home, Some(Box::new(my_extractor)))?;
mem.ingest()?;
let ctx = mem.context("Where do I live?")?;   // give ctx.text to your model
```

Run `cargo run -p sb-memory --example minimal`. It is measured on LongMemEval and LoCoMo in [bench/README.md](bench/README.md); [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how it works.

## Privacy and guides

There is no hosted account, analytics or telemetry. New journal text you write is sent to the model provider you configure, or to none with `kind = "none"`. Details are in [PRIVACY.md](PRIVACY.md).

Guides: [Google Calendar](docs/GOOGLE_CALENDAR.md), [sync with a phone](docs/SYNC.md), [home server](docs/SERVER.md), [security](SECURITY.md) and [changelog](CHANGELOG.md).

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local checks and guidelines.

## License

[MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.
