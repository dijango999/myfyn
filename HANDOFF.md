# Handoff notes (for continuing in Claude Code)

Repo: https://github.com/dijango999/myfyn (branch main, live at https://dijango999.github.io/myfyn/). Plain HTML/JS PWA, no build step.

Done: phases 1-7 (v0.5.0). Phase 5 = `js/connect.js` + `js/ics.js`; phase 7 = `js/family.js` (owner), `js/companion.js` (family member's phone), `js/famitem.js` (shared format). Phase 6 = `tests/perf.py`, `tests/recovery.py`, `READINESS.md`.

Pending (owner actions, see READINESS.md "Before calling it done"):
1. Re-enable master password/PIN (Security > Quick open) — flagged by Security & cost check.
2. My Gold side of the Zakat link: apply `integrations/my-gold-zakat-summary.patch` (+ `.test.py`) to github.com/dijango999/my-gold.
3. Try Gmail, My Gold, family companion and calendar export once against real accounts (all tested only against fakes).

Tests: see README "Running the tests" (340 checks, all passing on macOS Chrome, 2026-12-04).
Bump the version string in sw.js, index.html and js/config.js together; add new modules to the SHELL list in sw.js.
