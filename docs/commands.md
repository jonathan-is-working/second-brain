# Commands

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

`sb help` lists everything else (calendar, sync, synth, items, doctor).

`sb forget` erases data for good when given `--yes`. Run it without first to see what would go.
