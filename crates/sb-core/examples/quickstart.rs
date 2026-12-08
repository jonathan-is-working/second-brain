//! Build your own app on sb-core: create a brain, write a journal, ingest it, read back
//! tasks, memory and the graph. Runs offline with a custom "model" function.
//!
//!     cargo run -p sb-core --example quickstart
use anyhow::Result;
use sb_core::{Brain, config::Config, graph, inference::Provider, ingest, retrieval, tasks};

fn main() -> Result<()> {
    let home = std::env::temp_dir().join("sb-core-quickstart");
    let _ = std::fs::remove_dir_all(&home);
    Brain::init(&home)?;

    // Any function can play the model. Here it extracts nothing, so only the explicit
    // syntax (checkboxes, TIL:, Idea:, [[links]]) is used. Plug a real model the same way.
    let model = Provider::custom(|_req| Ok(r#"{"items":[]}"#.to_string()));
    let brain = Brain::open_with(&home, Config::default(), model, chrono::Utc::now())?;

    let today = brain.today();
    std::fs::write(
        brain.vault().join(format!("journal/{today}.md")),
        "# Today\n\n- [ ] Call the plumber tomorrow ~15m !! +Home\n\nTIL: [[SQLite]] FTS5 ranks results with BM25.\n\nIdea: a weekly review template.\n",
    )?;

    let report = ingest::ingest_all(&brain)?;
    println!("ingested {} file(s), {} model call(s)", report.files_changed, report.llm_calls);

    for t in tasks::ranked(&brain)? {
        println!("task  p{} {} (due {:?}, project {:?})", t.priority, t.title, t.due, t.project);
    }
    for hit in retrieval::search(&brain, "sqlite", 5, None)? {
        println!("found {}: {}", hit.title, hit.snippet);
    }
    let g = graph::build(&brain)?;
    println!("graph: {} nodes, {} edges", g.nodes.len(), g.edges.len());
    Ok(())
}
