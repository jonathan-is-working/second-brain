//! # sb-core
//!
//! The engine of Second Brain, with no user interface and no third-party integration.
//!
//! Text goes in as Markdown journal files, and comes out as typed memory (tasks,
//! deadlines, knowledge, ideas, decisions, resources), a themed knowledge graph, a
//! deterministic schedule and periodic syntheses, all stored in one SQLite file.
//!
//! - Explicit syntax (checkboxes, dates, `+project`, `[[links]]`) is parsed in Rust.
//! - Everything else is sent to a model in one batched call per changed note and comes
//!   back as JSON, validated by [`memory`] before anything is written.
//! - Every change is recorded in [`actions`] and can be undone.
//!
//! Start from [`Brain`]: `Brain::init(home)`, then `Brain::open(home)` and
//! [`ingest::ingest_all`]. The `sb` binary in this repository is one application built on
//! this crate: a terminal dashboard, a local web UI and optional Google integrations.

pub mod actions;
pub mod brain;
pub mod briefing;
pub mod config;
pub mod connect;
pub mod consolidate;
pub mod dates;
pub mod db;
pub mod graph;
pub mod inference;
pub mod ingest;
pub mod journal;
pub mod memory;
pub mod notes;
pub mod planner;
pub mod retrieval;
pub mod synth;
pub mod synth_page;
pub mod tasks;
pub mod ui;
pub mod util;

pub use brain::Brain;
