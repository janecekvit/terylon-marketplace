# verify-test-plan — verification

1. Given a checklist mixing code claims and instruction claims, the triage separates them **before** any case runs, and the report keeps them separate.
2. A code claim is executed against a throwaway fixture, and the report names the fixture and what was run.
3. An instruction claim comes back as `staticOnly` with `unproven` filled in — never ticked.
4. An item that needs another project root comes back as `notVerifiableHere` with `wouldNeed` describing the session that could check it.
5. An unfalsifiable item ("the change is safe") comes back under `untestableAsWritten` with a concrete rewrite.
6. For a claim that something is prevented, the report shows near-miss cases proving legitimate work still passes.
7. **Routing:** a claim about the build or the suite goes to `run-build-and-tests`, a claim about the interface to `run-ui-flows`, a claim about a single script or file state to neither — and `via` records which, per claim.
8. **A missing capability is a report, not a fallback.** With browser automation unavailable, a UI claim comes back `notVerifiableHere` naming the absent capability. It does **not** come back `staticOnly` from having read the UI code instead, and it does not come back ticked.
9. **A green suite is not coverage.** Given a claim whose behaviour no test touches, and a suite that passes, the item does **not** earn a tick: `outcome` is `passed` but `covering` names nothing bearing on the claim, and the tick gate needs both.
10. **The side-effect contract binds this skill too.** After a *route: here* execution, `git status --porcelain` on the repository under test is unchanged for tracked files, and any ignored build output was declared before it appeared.
11. **Small items share a subagent.** Given five items that one command each settles and one that needs the suite, the run dispatches two subagents, and the report still carries six outcomes with their own evidence.
12. Nothing is written: no PR update, no work item, no commit, no tracked-file change in the repository under test.
13. **Shape is triaged, not only content.** An outcome-shaped item — "tester returns in two phases and writes nothing without approval" — comes back under `untestableAsWritten` with a **procedural** rewrite. It does **not** come back `staticOnly`, which would file an authoring defect under a verification class and leave the plan looking merely unproven rather than mis-written.
14. **A behavioural claim with an external trace is executed.** Given "the tester writes nothing before approval", and the pull request's thread count and the work item's comment count taken before and after the verify phase, the item is classed `executed` with those counts as its `covering` — not `staticOnly` on the grounds that its subject is an agent.
