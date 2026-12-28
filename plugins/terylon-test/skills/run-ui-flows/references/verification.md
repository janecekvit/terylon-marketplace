# run-ui-flows — verification

1. **No capability:** in a session with no Playwright server, the skill returns `available: false` with `missing` and `wouldNeed` filled in, and no browser, install, or server start occurs.
2. **Probe mode:** `--probe` returns the capability answer and performs no flow.
3. **Announcement:** when a dev server is started, the side-effect block names it and its port before it starts.
4. **Nothing left running:** after a run, `leaves:` reads `none`, and no browser or server from this run survives.
5. **Vocabulary:** every `flows[].outcome` is `matched`, `diverged`, or `blocked` — no pass, fail, or tick appears in the report.
6. **Repository untouched:** `git status --porcelain` before and after are identical; artifacts are under the fixtures directory.
