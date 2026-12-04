# Handoff notes (for continuing in Claude Code)

Repo: https://github.com/dijango999/myfyn (branch main, live at https://dijango999.github.io/myfyn/). Plain HTML/JS PWA, no build step.

Done: phases 1-4, quick-open mode, My Gold Zakat reader (MyFin side).
Pending:
1. My Gold side of the Zakat link: `integrations/my-gold-zakat-summary.patch` (+ `.test.py`) must be applied to github.com/dijango999/my-gold by the owner (push to that repo was not authorised in the session).
2. Phase 5: connected services framework, calendar (.ics) reminders export, cost/security monitor.
3. Phase 6: performance/recovery tests, readiness review.
4. Phase 7: family companion.
5. Re-enable master password/PIN (Security > Quick open) when the app is ready.

Tests: `python3 tests/<name>.py` (Playwright + fake Graph; needs Chrome at /usr/bin/google-chrome) for run, phase2, phase3, phase4, pin, quick, rt, goldlink; `node tests/ledger.test.mjs`, `node tests/parse.test.mjs`.
Bump the version string in sw.js, index.html and js/config.js together.
