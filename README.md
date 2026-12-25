<div align="center">

# 🧠 Second Brain

**Write your day in plain words. Get tasks, a searchable memory and a planned week.**

[![CI](https://github.com/jonathan-is-working/second-brain/actions/workflows/ci.yml/badge.svg)](https://github.com/jonathan-is-working/second-brain/actions/workflows/ci.yml)
[![Rust 1.88+](https://img.shields.io/badge/Rust-1.88%2B-b7410e)](#quick-start)
[![License: MIT or Apache-2.0](https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-blue)](#license)

You keep a simple journal on your computer, and an AI you choose organizes the rest.
In your browser or your terminal.

![A journal note in plain words, then the four dated tasks that Second Brain found in it](docs/demo.gif)

</div>

## Features

- **Just write your day** - "send the report by Monday, it's urgent" becomes a dated, prioritised task.
- **Ask your past self** - answers point to the note they came from, and the day you wrote it.
- **Get a week that fits** - work sessions land around your calendar, before each deadline.
- **Keep what is yours** - your journal stays in plain files that the AI never edits.

## Quick Start

You need Git, [Rust](https://rustup.rs) 1.88+ and a logged-in Claude CLI (or [another provider](docs/install.md#model-providers)). It reads your new notes to organize them, so they are sent to that provider. Works on Linux and macOS.

```sh
git clone https://github.com/jonathan-is-working/second-brain.git
cd second-brain
cargo install --path . --locked
sb init                   # creates ~/second-brain
$EDITOR "$(sb journal)"   # write your day
sb ingest                 # turn it into tasks and notes
sb web                    # open it in your browser
```

Want to look around first? [Try a fictional week](docs/install.md#try-a-fictional-week).

[Commands](docs/commands.md) | [Settings](docs/install.md) | [Phone sync](docs/SYNC.md) | [All guides](docs/README.md)

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.
