---
name: finish-branch
description: Use when a feature branch's work is complete and the tests are green, and the branch has to be integrated — pushed for a pull request, merged locally into a base that is neither protected nor the default branch, or left alone. Verifies the suite, detects whether the work sits in a worktree, presents the integration choice, and cleans up only what this marketplace created.
allowed-tools: Bash(git *) Read Grep Glob AskUserQuestion
---

# finish-branch

Verify green, detect the environment, present the choice, execute it, clean up. Pure git — no forge, no MCP server. The transport that opens a pull request on a specific forge is somebody else's job; this skill gets the branch to the point where opening one is possible and hands over.

## Step 1 — verify the suite on the tree you are about to integrate

Run the project's full test suite. If it fails, report the failures and **stop**. There is no menu after a red suite.

> "Tests passed earlier this session" does not substitute. A green run only proves the tree it ran on, and that is not this one.

## Step 2 — detect the environment

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
WORKTREE_PATH=$(git rev-parse --show-toplevel)
```

Capture `WORKTREE_PATH` **now**, while still inside the workspace — step 5 changes directory before cleanup needs the value.

| State | Menu | Cleanup |
|---|---|---|
| `GIT_DIR == GIT_COMMON` — an ordinary checkout | the options of step 4 | nothing to clean up |
| `GIT_DIR != GIT_COMMON`, named branch | the options of step 4 | by provenance, see step 5 |
| `GIT_DIR != GIT_COMMON`, detached HEAD | no local merge | externally managed — leave it alone |

## Step 3 — establish the base branch

The base is whatever this work forked from — named in the plan, in the branch's upstream, or in the conversation. **If it is not already known, ask.** Merging into the wrong base is expensive to undo, and "it is obviously the default branch" is how that happens.

**Then decide whether it takes a local merge.** A protected or default branch is reached through a pull request only:

| `<base>` is | Local merge |
|---|---|
| the default branch — `git symbolic-ref --short refs/remotes/origin/HEAD`, without `origin/` | not offered |
| `main` or `master`, or a branch the repository's `CLAUDE.md` or rules call protected | not offered |
| a branch you cannot place, because `origin/HEAD` is unset and no rule names it | not offered |
| any other branch, such as the feature branch this one was cut from | offered |

## Step 4 — present the choice, exactly as written

```
Implementation complete. What would you like to do?

1. Push and open a pull request
2. Keep the branch as-is
```

Where step 3 offers the local merge, and never on a detached HEAD, add:

```
3. Merge back to <base> locally
```

**The integration decision belongs to the user.** Present the menu and wait; do not read intent from how finished the work looks. **Discarding is not on the menu** — it happens only when the user asks for it in so many words, and then only after they type `discard` against an explicit list of what will be destroyed.

## Step 5 — execute

### Merge locally

Only for a base step 3 offers it for.

```bash
MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
cd "$MAIN_ROOT"
git checkout <base>
git pull
git merge <feature-branch>
```

Re-run the suite **on the merged result**. If it fails: stop, leave branch and worktree in place, investigate. Nothing has been pushed, so it is recoverable. A failure here is never "probably flaky".

Green, and only then: clean up the worktree (below), then `git branch -d <feature-branch>`.

### Push for a pull request

```bash
git push -u origin <feature-branch>
# from a detached HEAD:
# git push origin HEAD:refs/heads/<new-branch>
```

**Keep the worktree** — review feedback gets fixed in it, and the branch has not landed yet. Opening the pull request itself belongs to the forge transport, not here.

A rejected push means the remote moved. Investigate. Never force-push without the user asking for it explicitly.

### Keep as-is

Report the branch name and the worktree path. Nothing else happens.

### Worktree cleanup

Runs after a local merge and for a confirmed discard, never after a push or for a branch kept as-is. Run it from the main repo root, using the values captured in step 2.

| `WORKTREE_PATH` | Do |
|---|---|
| `GIT_DIR == GIT_COMMON` | nothing — ordinary checkout |
| under `.claude/worktrees/`, `.worktrees/` or `worktrees/` | `git worktree remove "$WORKTREE_PATH"` then `git worktree prune` |
| anywhere else | leave it — the host environment owns it |

`create-workspace` puts Terylon worktrees under `.claude/worktrees/`, which is why that path is ours to remove and no other is.

## The git rules still hold

Every commit, push, merge, rebase and branch deletion in this skill needs **explicit user consent at the moment it happens**. Choosing an option from the menu is consent for that option, not for the next one. The default branch and a protected one are never merged into or pushed to directly.
