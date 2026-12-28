# create-workspace — verification

- **Normal checkout create:** in a normal checkout, the skill creates `.claude/worktrees/<slug>` on branch
  `feat/<slug>` from the detected base; `git worktree list` shows the new worktree.
- **Already-isolated detection:** run from inside an existing linked worktree → the skill detects
  isolation (Step 0) and stops without creating a nested worktree.
- **Ignore safety:** in a repo where `.claude/worktrees/` is not yet ignored, the skill adds it to
  `.gitignore` and surfaces the change for commit (does not commit silently). Verify the check
  itself with `git check-ignore -q .claude/worktrees/` in a repo that *does* ignore it — it must exit 0.
  Without the trailing slash it exits 1 even when the entry is present, which is the failure this
  check is written to avoid.
- **Flags honored:** `--branch`, `--from`, `--into` are respected; without `--setup`, no dependency
  install runs.
- **No external writes:** the skill performs only local git operations; nothing is posted to ADO or
  any other service.
