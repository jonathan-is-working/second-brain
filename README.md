<div align="center">

# 🧠 Second Brain

**An open-source, local-first second brain engine.**
Write plain Markdown. Get typed memory, tasks, a knowledge graph, a planned week and periodic syntheses.
Use it from the browser, the terminal or your editor, or build your own app on the engine.

[![CI](https://img.shields.io/github/actions/workflow/status/jonathan-is-working/second-brain/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/jonathan-is-working/second-brain/actions/workflows/ci.yml)
[![Rust](https://img.shields.io/badge/Rust-1.88%2B-dea584?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![License](https://img.shields.io/badge/License-MIT%20%2F%20Apache--2.0-blue?style=for-the-badge)](#-license)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=for-the-badge)](CONTRIBUTING.md)

<p align="center">
  <a href="#-preview">Preview</a> •
  <a href="#-how-it-works">How it works</a> •
  <a href="#-quick-start">Quick start</a> •
  <a href="#-make-it-yours">Make it yours</a> •
  <a href="#-build-on-it">Build on it</a> •
  <a href="#-documentation">Docs</a>
</p>

</div>

---

## 🖼️ Preview

<div align="center">

**Web UI** (`sb web`)

![Web UI: today](docs/web-today.png)

<table>
<tr>
<td><img src="docs/web-graph.png" alt="Knowledge graph"></td>
<td><img src="docs/web-knowledge.png" alt="Knowledge tree and notes"></td>
</tr>
<tr>
<td align="center"><sub>Interactive knowledge graph</sub></td>
<td align="center"><sub>Grand themes › themes › notes, with wiki links</sub></td>
</tr>
</table>

**Terminal dashboard** (`sb dash`)

![Terminal dashboard](docs/tui-dashboard.png)

<details>
<summary>More screenshots</summary>

![Journal editor](docs/web-journal.png)
![Themes in the terminal](docs/tui-themes.png)

</details>

<sub>All screenshots come from the example vault: <code>scripts/demo.sh</code> rebuilds it on your machine.</sub>

</div>

---

## 💡 Why

Most "second brain" tools either make you file everything by hand, or send your whole life to a chatbot on every keystroke. This one sits in between:

- **You only write.** A daily Markdown journal, in any editor. No forms, no folders to choose.
- **Deterministic first.** Checkboxes, dates, estimates, priorities, `+projects`, `[[links]]`, `TIL:` / `Idea:` / `Decision:` are parsed by Rust, without any model call.
- **One model call per changed note**, for everything else. Unchanged notes cost nothing; output is validated JSON, never free-form actions. About 1.5k tokens for a typical day.
- **Local-first and plain text.** One SQLite file plus a vault of Markdown notes you can open in Obsidian. The original journal is never modified.
- **Explainable and reversible.** Every item keeps its source (`journal/2026-12-03.md:10`), every change is logged and can be undone.
- **Bring your own model.** Claude CLI, Codex CLI, the Anthropic API, any function you plug in, or no model at all.

---

## ⚙️ How it works

```mermaid
flowchart LR
    J["journal/*.md"] --> H{"changed block?"}
    H -- no --> S["skip (0 tokens)"]
    H -- yes --> D["Rust parser<br/>checkboxes, dates, +project,<br/>[[links]], TIL:, Idea:"]
    D --> L["1 batched model call<br/>per changed note"]
    L --> V["validate JSON<br/>dedupe, supersede,<br/>match existing tasks"]
    D --> V
    V --> DB[("SQLite<br/>typed memory")]
    DB --> N["Markdown notes<br/>(Obsidian-ready)"]
    DB --> G["knowledge graph<br/>grand theme › theme › item"]
    DB --> P["deterministic planner<br/>+ briefing & alerts"]
    DB --> Y["daily / weekly / monthly<br/>syntheses"]
```

1. **Change detection.** Files are hashed, then split into blocks; only new or edited blocks move on.
2. **Explicit syntax** is extracted by Rust. A block that is only syntax never reaches the model.
3. **Extraction.** The rest of the note goes to the model in one call, together with a compact map of what the brain already knows, so it can reuse names and link new items to old ones. It returns typed items: task, deadline, knowledge, idea, resource, decision, event, profile, goal, project, link.
4. **Validation.** Rust checks names, dates and ranges, removes duplicates, updates existing tasks instead of creating new ones, and applies everything in one transaction.
5. **Organisation.** Knowledge is placed in a small, stable tree (*grand theme › theme › item*). A reflection pass (`sb connect`) adds missing connections across the whole graph.
6. **Planning.** A pure Rust scheduler places work sessions in your free time, by deadline and priority, and replans incrementally.

Details, guarantees and measured token costs: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 🚀 Quick start

```sh
git clone https://github.com/jonathan-is-working/second-brain && cd second-brain
cargo install --path . --locked      # installs `sb`

sb init                              # creates ~/second-brain (or $SB_HOME)
$EDITOR "$(sb journal)"              # write today's journal
sb ingest                            # or keep `sb daemon` running
sb web                               # open the web UI
sb dash                              # or the terminal dashboard
```

Try it on the example vault first (a week of a fictional person's journal, re-dated to end today):

```sh
scripts/demo.sh /tmp/sb-demo
SB_HOME=/tmp/sb-demo sb ingest && SB_HOME=/tmp/sb-demo sb web
# No model available? SB_DEMO_PROVIDER=none scripts/demo.sh /tmp/sb-demo
```

> **Model:** by default `sb` uses your logged-in `claude` CLI. Set `provider.kind` in `config.toml` to `codex`, `anthropic-api` (with `ANTHROPIC_API_KEY`) or `none`. With `none`, everything deterministic still works.

### Writing the journal

Write freely. This syntax is understood **without any model call**:

| You write | Result |
| :-- | :-- |
| `- [ ] Write report by Friday ~2h !! +Work` | task due Friday, 2h, priority 2, project *Work* |
| `- [x] Write report` | marked done |
| `Decision: …` · `Idea: …` · `TIL: …` | decision · idea · knowledge |
| `[[Name]]` | link to a concept, person or project |
| `tomorrow`, `next Thursday`, `in 3 days`, `2026-11-20` | resolved dates |

Full cheatsheet (French): [docs/CHEATSHEET.md](docs/CHEATSHEET.md).

---

## 🖥️ Interfaces

| | |
| :-- | :-- |
| **Web** | `sb web`: today, journal editor with *save & analyze*, tasks, knowledge tree, graph, activity, history, `Ctrl K` search and ask. Local only, fresh token per run, light and dark, English and French. |
| **Terminal** | `sb dash`: keyboard-driven dashboard (past · today · upcoming), activity heatmap, themes tree, braille graph, 9 themes. |
| **Editor** | [nvim plugin](contrib/nvim/README.md) (dashboard in a float, live theme), or open `~/second-brain/vault` in Obsidian. |
| **CLI** | every operation as a command: `sb help`. |
| **HTTP API** | `sb serve`: authenticated job API used by the mobile app ([docs/SYNC.md](docs/SYNC.md)). |

<details>
<summary><b>All commands</b></summary>

| Command | Description |
| :-- | :-- |
| `sb web` · `sb dash` | Web UI · terminal dashboard |
| `sb ingest` | Process changed journals |
| `sb tasks` · `sb task add "…"` | List / manage tasks |
| `sb today` · `sb plan --apply` | Agenda · schedule work sessions |
| `sb search` · `sb ask` | Full-text search · questions about your notes |
| `sb synth` · `sb connect` | Syntheses · link related ideas |
| `sb graph` | Standalone HTML knowledge graph |
| `sb undo` · `sb log` | Undo any change · activity log |
| `sb daemon` | Watch, sync and plan in the background |
| `sb calendar auth` · `sb calendar sync` | Optional Google Calendar & Tasks |
| `sb sync init <url>` · `sb sync` | Optional journal sync through git |
| `sb serve` | Authenticated API for remote clients |

AI commands only run when you ask, within a daily budget.
</details>

---

## 🎛️ Make it yours

Everything lives in `~/second-brain/config.toml`; every key is optional. The parts that shape *how your brain thinks*:

```toml
language = "en"            # language of generated names, summaries, syntheses
default_project = "inbox"  # tasks written without +project

[taxonomy]
# Example domains the model reuses when organising knowledge: describe your world.
areas  = ["Work", "Learning", "Health", "Finance", "Family"]
themes = ["Client projects", "Spanish", "Running", "Budgeting"]
about  = "Freelance designer with two kids, learning Spanish."
rules  = ["Recipes are resources, not knowledge."]

[provider]
kind = "claude"            # claude | codex | anthropic-api | none
model = "haiku"

[budget]
max_calls_per_day = 40

[schedule]
work_hours = ["mon-fri 09:00-12:30", "mon-fri 14:00-18:00"]
protected  = ["sun 00:00-24:00"]
```

Optional integrations stay off until you set them up: Google Calendar & Tasks ([guide](docs/GOOGLE_CALENDAR.md)) and git journal sync for a phone ([guide](docs/SYNC.md)).

---

## 🧱 Build on it

The repository is a Cargo workspace:

```
crates/sb-core   the engine: parsing, typed memory, providers, ingestion, graph,
                 planner, retrieval, syntheses. No UI, no third-party service.
src/             `sb`, one application built on it: CLI, terminal dashboard,
                 web UI + HTTP API, Google and git integrations.
web/             the browser UI (plain HTML/CSS/JS, compiled into `sb`)
```

Use `sb-core` to build your own interface, bot or integration:

```rust
use sb_core::{Brain, config::Config, inference::Provider, ingest, retrieval, tasks};

Brain::init(home)?;
// Any function can be the model: a local LLM, another vendor, a rules engine.
let model = Provider::custom(|req| my_llm(&req.system, &req.prompt));
let brain = Brain::open_with(home, Config::default(), model, chrono::Utc::now())?;

ingest::ingest_all(&brain)?;                       // journal/*.md -> typed memory
for t in tasks::ranked(&brain)? { println!("{}", t.title); }
let hits = retrieval::search(&brain, "sqlite", 5, None)?;
```

Runnable version: `cargo run -p sb-core --example quickstart`.
Ideas for what to build next are in the [roadmap](#-roadmap).

---

## 🗺️ Roadmap

- Declarative item types (a schema file instead of a fixed set), so a brain can track recipes, clients or books natively.
- More providers out of the box (OpenAI-compatible and local models) behind the same `Provider` interface.
- Publish `sb-core` on crates.io and document its API.
- Embeddings as an optional retrieval layer next to FTS5.
- Packaged binaries and a launchd example for macOS.

Contributions and ideas are welcome: open an issue to discuss.

---

## 📚 Documentation

| | |
| :-- | :-- |
| [Architecture & internals](docs/ARCHITECTURE.md) | memory model, guarantees, scheduler, providers, token costs, limitations |
| [Cheatsheet (FR)](docs/CHEATSHEET.md) | journal syntax, commands, dashboard keys |
| [Google Calendar & Tasks](docs/GOOGLE_CALENDAR.md) | optional, one-time OAuth setup |
| [Journal sync & phone](docs/SYNC.md) | optional git sync and the authenticated API |
| [Security](SECURITY.md) · [Privacy](PRIVACY.md) | what is stored where, what reaches the model |
| [Changelog](CHANGELOG.md) | release notes |

---

## 🤝 Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Before a PR:

```sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

---

## 📜 License

Dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.

<div align="center">
  <sub>Built with Rust, SQLite and ratatui. If it helps you think, consider starring the repository.</sub>
</div>
