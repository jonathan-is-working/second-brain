# Changelog

All notable changes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/) (0.x: breaking changes can happen in
minor versions).

## [Unreleased]

### Added

- `sb web`: a local web UI (today, journal editor with save & analyze, tasks,
  knowledge tree, interactive graph, activity, history, Ctrl-K search and ask).
- `sb-core` library crate: the engine without UI or integrations, with a
  runnable example and `Provider::custom` to plug any model.
- `[taxonomy]` configuration: your own example domains, a description of the
  writer and extra extraction rules.
- `scripts/demo.sh` and a neutral example week of journals.
- Three-way Git synchronization for Markdown journals, with merge review.
- Authenticated Android API for journal analysis, graph, activity, tasks,
  agenda, knowledge, and history. Analysis jobs survive service restarts.
- Optional daemon mode that defers model calls while keeping journal sync and
  deterministic extraction active.

### Changed

- The repository is a Cargo workspace (`crates/sb-core` + the `sb` app).
- Extraction prompt examples are neutral instead of student and security themed.
- Text written to Google follows the content language; API messages are English.
- Dashboard task rows align details on the right and end long titles with "…".
- The agenda includes events added to the Second Brain calendar in Google.

## [0.1.0] - 2026-11-09

First public version.

### Added

- Markdown journal ingestion: change detection per block, deterministic syntax
  (checkboxes, dates, estimates, priorities, `+project`), one batched model call
  for the rest, validated JSON, provenance for every item.
- Memory: profile, episodic, knowledge, decisions and ideas, hierarchical themes,
  reflection pass (`sb connect`), `sb unlink`, `sb reprocess`, audit log and undo.
- Tasks and planning: priority score, deterministic scheduler, incremental
  replanning, daily briefing, alerts.
- Google Calendar (dedicated calendar, opt-in access to your own calendars) and
  two-way Google Tasks sync; `sb event` from plain text.
- Daily, weekly and monthly syntheses; offline HTML knowledge graph.
- `sb dash`: terminal dashboard (board, activity, themes, commands, graph),
  English/French, 9 themes shared with nvim.
- Optional nvim plugin (`contrib/nvim`).
- Providers: Claude CLI, Codex CLI, Anthropic API, none.

[Unreleased]: https://github.com/jonathan-is-working/second-brain/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/jonathan-is-working/second-brain/releases/tag/v0.1.0
