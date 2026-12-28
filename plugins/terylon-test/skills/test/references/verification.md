# test — verification

1. **Discovery:** `/terylon-test:test` is in autocomplete; the `tester` agent is dispatchable.
2. **Frontmatter:** this skill has `AskUserQuestion` and `Agent`; it holds **no** `mcp__ado__*` and no `Edit`; no `permissionMode`, `hooks`, `mcpServers` or `disable-model-invocation`.
3. **Gate held:** on a PR without `--auto` the tester returns `AWAITING_WRITE_APPROVAL`, the proposed writes are shown, and nothing reaches the PR or work item until the user consents. `--dry-run` stops there.
4. **Two-phase dispatch:** the tester is dispatched to verify (no write), then re-dispatched to write — never one dispatch that both checks and writes.
5. **`--auto` keeps the split:** run a PR item with `--auto` and expect **two** tester dispatches, the first returning `CONTINUE <result-path> verify` and the second doing the write, with no question asked at either. One dispatch that both verified and wrote is the defect this checks for. The run's spend log carries a separate record per phase.
6. **Token spend:** after verification the run invokes `measure-token-spend` and writes `docs/terylon/monitoring/<session>-tokens.md` with per-tier and per-agent totals, surfacing the per-tier line; a fanned-out run attributes the tester subagents to the subagent tier.
7. **Fan-out** with two PRs: two result paths, both testers dispatched from one assistant message, each write-back gate hosted as it arrives, every question named by its PR. Eleven items are refused with a batching proposal; six draw a confirmation first.
8. **Checklist, no URL:** verified and returned, nothing written.
