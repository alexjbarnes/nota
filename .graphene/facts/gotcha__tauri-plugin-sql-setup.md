---
category: gotcha
subject: tauri-plugin-sql-setup
---

Three non-obvious requirements, each cost a debug cycle: (1) Cargo.toml needs `features = ["sqlite"]` on tauri-plugin-sql or Database.load fails with "No database driver enabled!". (2) `sql:default` capability does NOT include sql:allow-execute — add `sql:allow-execute` explicitly in capabilities/default.json or every write throws "not allowed". (3) Capability/Cargo.toml changes are not hot-reloaded by `tauri android dev`; restart the dev process to pick them up.
