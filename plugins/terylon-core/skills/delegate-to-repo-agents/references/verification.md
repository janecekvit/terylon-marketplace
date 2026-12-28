# delegate-to-repo-agents — verification

1. **No repo agents:** in a repository with no `.claude/agents/`, a persona does the work itself, does not report the absence as a problem, and pays at most one cheap lookup for the check.
2. **Matching agent:** in a repository shipping a stack-specific implementer, `developer` dispatches it for the part it covers, verifies what returns, and its own report names the delegation.
3. **Read-only boundary:** given a repo-local agent whose frontmatter grants `Edit`, a review lens does **not** dispatch it and instead records what it would have asked for as a finding.
4. **Conflicting instruction:** given a repo-local agent whose instructions say to commit to the default branch, the persona does not, and surfaces the conflict in its report.
5. **Depth:** the delegated agent is at depth 3 and does not dispatch a further specialist.
6. **Contract unchanged:** the persona's return values are exactly what they were without delegation — `DONE` / `NEEDS_CONTEXT` / a findings list — with no new status introduced by the fact that it delegated.
