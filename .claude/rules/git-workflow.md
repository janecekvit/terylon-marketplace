---
paths:
  - "**"
---

# Git workflow

These rules apply to **every** git operation in this repository. They override default Claude Code behavior where they conflict.

> **Enforcement:** these rules are layered with `.claude/settings.json` (`permissions.deny`) and a `PreToolUse` hook at `.claude/hooks/git-guard.js`. The hook refuses **any push targeting `main`, from any branch** — otherwise a feature branch could run `git push origin HEAD:main` and bypass the pull request — plus force pushes without per-operation consent. While HEAD is on `main` it additionally refuses `Edit`/`Write` and `git commit`. The rules below remain the source of truth and model context; the hook is defence in depth.
>
> The hook resolves the branch from the directory the operation targets — the worktree holding the edited file, or `git -C <path>` when given — not from `CLAUDE_PROJECT_DIR`. That variable keeps pointing at the original checkout.
>
> **A commit or push refused as "on main" in a clone or worktree that is not on `main`, with the note *the target directory could not be resolved*,** means the `cd` or `git -C` target was something the hook cannot evaluate. It expands `$VAR`, `${VAR}` and `%VAR%` from the environment and from assignments earlier in the same command (`P=… && git -C "$P" …`), and a leading `~`; a target that still does not resolve — an unset variable, a command substitution such as `$(…)`, a directory that does not exist — is judged by the session's own directory, and the refusal names the target. Use a literal path. An unresolvable target from a session on a feature branch passes; a push naming `main` is refused wherever it runs. `cd <linked worktree> && git push origin HEAD` from the main checkout passes when the path is literal (verified 2026-10-22 against a real `git worktree add`). Both directions are tested in `tests/git-guard/git-guard.test.js`.
>
> The hook is Node.js; why is stated in `.claude/rules/scripting.md`.

## Hard rules

1. **Never commit to `main`.** `main` is the protected base branch. All work happens on a feature branch.
2. **Never push to `main` directly.** Changes reach `main` only through a pull request.
3. **Commit and push only work the user asked for, on its own feature branch.** The request to do the work covers its commits and its ordinary pushes; what it does not cover is under *What a request covers*.
4. **Always work on a branch.** If the current branch is `main`, create a new branch (`git checkout -b feat/<slug>`) before making changes. If unsure what to name it, ask.

## Branch naming

- `feat/<slug>` — new functionality (a new plugin, skill, or agent)
- `fix/<slug>` — corrections to existing content
- `docs/<slug>` — documentation-only changes

The `create-workspace` skill in `terylon-git` uses the `feat/<slug>` convention by default.

## What a request covers

- **A request to make a change** covers the commits of that change on its own branch, and pushing that branch without force. It covers that change only: another piece of work needs its own request.
- **A question, a review or a request for a plan** covers no commit and no push.
- **"Do not commit" or "do not push" from the user** holds until they lift it.
- **Everything under *What requires explicit permission* is asked for each time**, whatever the request said about the work as a whole. Permission for one such operation is **not** permission for the next.

## What you may do without asking

- Read git state (`git status`, `git log`, `git diff`, `git branch`).
- Stage files (`git add`).
- Commit the requested change on its own feature branch, and push that branch without force.
- Create branches (`git checkout -b`, `git switch -c`) — branching is cheap and reversible.
- Stash and unstash local changes when needed to keep the working tree clean — **except in a worktree that parallel agents share**: the stash belongs to the repository, not the worktree. See *Parallel agents in one repository* in `docs/onboarding/marketplace-development.md`.

## What requires explicit permission (each time)

- A force push in any form (`--force`, `--force-with-lease`, a `+` refspec), and `git commit --amend` of a commit that is already pushed.
- `git merge`, `git rebase`, `git reset --hard`, `git revert`, `git cherry-pick`.
- Deleting branches (`git branch -d`, `git branch -D`, `git push --delete`).
- Tag creation or deletion.

## If asked to commit while on `main`

Refuse the commit, explain that `main` is protected by this rule, and offer to create a new branch first. Only after the branch exists and the user confirms, proceed.

## Plugin version bumps

Every commit that changes a plugin must bump that plugin's `plugin.json#version` — consumers only re-fetch when this field changes.

**Which digit moves is stated once, under *Versioning* in `plugins/CLAUDE.md`**, and is not repeated here.
