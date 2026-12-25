# Install and settings

## Install

You need Git, [Rust](https://rustup.rs) 1.88 or later, and a model to read your notes (see below). CI builds and tests on Linux and macOS.

```sh
git clone https://github.com/jonathan-is-working/second-brain.git
cd second-brain
cargo install --path . --locked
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

Type, dictate or paste a note: there is no syntax and there are no forms. Every task and memory points back to the line it came from.

## Try a fictional week

Run this from the repository. The script **deletes and rebuilds** the folder you give it.

```sh
scripts/demo.sh /tmp/sb-demo
SB_HOME=/tmp/sb-demo sb ingest
SB_HOME=/tmp/sb-demo sb web
```

Add `SB_DEMO_PROVIDER=none` before `scripts/demo.sh` to stay offline; the notes then wait for a model.

## Settings

Settings live in `~/second-brain/config.toml`, every key optional: your areas of interest, the model provider, and your own item types (books, recipes, clients), see [examples/types.toml](../examples/types.toml).

## Model providers

Set `kind` under `[provider]` in `config.toml`: `claude` (default, Claude CLI), `codex` (Codex CLI), `anthropic-api` (needs `ANTHROPIC_API_KEY`) or `none`. The CLIs use your existing login. Costs and limits are in [Model providers](ARCHITECTURE.md#model-providers).
