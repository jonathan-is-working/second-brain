//! `sb`: the reference application built on [`sb_core`].
//!
//! The engine (journal parsing, typed memory, knowledge graph, planner, syntheses,
//! model providers) lives in the `sb-core` crate and is re-exported here so both
//! crates read as one. This crate adds the interfaces and the optional integrations:
//! the terminal dashboard, the HTTP API and local web UI, Google Calendar & Tasks and
//! git journal sync.

pub use sb_core::{
    Brain, actions, brain, briefing, config, connect, consolidate, dates, db, graph, inference, ingest, journal,
    memory, notes, planner, retrieval, synth, synth_page, tasks, ui, util,
};

pub mod api_reads;
pub(crate) mod api_workspace;
pub mod calendar;
pub mod daemon;
pub mod dash;
pub mod gcal_admin;
pub mod gtasks;
pub mod server;
pub mod sync;
pub mod theme;
