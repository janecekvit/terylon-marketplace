# How a change reaches a consumer repository

An edit to a skill in this repository does nothing for anyone until seven things have happened. One of them is a single digit in a JSON file, and it is the one that gets forgotten — **a push to `main` without a version bump ships nothing.** This article follows the whole path so that "I changed it and the product repository still sees the old one" has an answer that is not guesswork.

## The path

```
  YOU, on github.com/janecekvit/terylon-marketplace and in a clone of it
  ┌──────────────────────────────────────────────────────────────────────┐
  │ 1  an issue states the need ──▶ a feature branch for it              │
  │        │                     git-guard.js refuses Edit/Write on main │
  │        │                                                             │
  │ 2  edit the skill / agent / manifest                                 │
  │        │                                                             │
  │ 3  BUMP plugins/<slug>/.claude-plugin/plugin.json#version            │
  │        │                     which digit: plugins/CLAUDE.md          │
  │        │                                                             │
  │ 4  commit and push the branch  (covered by the request for the work) │
  │        │                                                             │
  │ 5  pull request "Closes #N" ──▶ CI green ──▶ squash-merged to main   │
  │        │   by the maintainer; git-guard.js refuses any push to main  │
  └────────┼─────────────────────────────────────────────────────────────┘
           ▼
  THE MARKETPLACE  —  main on GitHub, the ref the consumer tracks
           │
           │  6  the consumer's Claude Code refreshes the marketplace
           │     autoUpdate: true  ──▶  in the background
           │     autoUpdate absent  ──▶  only on /plugin marketplace update
           ▼
  THE CONSUMER REPOSITORY
           │  7  enabledPlugins names the plugin; the new version is fetched
           ▼
     ~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/…
           │
           ▼
     the skill the session loads

  ── the one that is skipped ──▶  step 3 omitted: steps 4-7 all succeed,
                                  and the consumer receives nothing at all
```

## Each hop, and what enforces it

| # | Hop | Enforced by | Fails how |
|---|---|---|---|
| 1 | Work starts from an issue, on a feature branch | the issue form and `CONTRIBUTING.md`; `.claude/hooks/git-guard.js` refuses `Edit` / `Write` and `git commit` while HEAD is on `main` | the branch rule loudly, at the tool call |
| 3 | The version is bumped | **nothing** — it is a convention with no guard | **silently** |
| 4 | Only requested work is committed, on its own branch | `git-workflow.md`; the hook refuses a commit on `main` | loudly on `main`, silently elsewhere |
| 5 | `main` is reached only through a pull request, squash-merged by the maintainer once CI is green | the hook refuses **any** push targeting `main`, from any branch — including `git push origin HEAD:main`; GitHub's ruleset refuses a force push to `main` and requires a linear history; the repository allows squash merges only | loudly |
| 6 | The consumer refreshes | `autoUpdate: true` in their `extraKnownMarketplaces` entry | silently, if the background fetch cannot reach GitHub |
| 7 | The plugin is enabled | `enabledPlugins` in the consumer's `.claude/settings.json` | loudly — the skill is simply absent |

Hops 3 and 6 fail silently, and they are the ones the runbook exists for.

## How a change reaches `main`

**One remote, one history.** The repository lives on GitHub alone, as `origin` in every clone: the issue, the branch, the pull request and the merge all happen there, and what is merged is what consumers install. Nothing is pushed anywhere by hand.

```
  issue #N ──▶ feat/<slug> ──▶ pull request "Closes #N" ──▶ CI: unit suites + install stage
                                                                │ green
                                                                ▼
                                       the maintainer squash-merges ──▶ main ──▶ issue #N closes
```

| Step | Who | What |
|---|---|---|
| the need | anyone | an issue from the *Change* form: the need, the plugins it touches, acceptance criteria as a checklist |
| the work | the contributor | a `feat/`, `fix/` or `docs/` branch, one pull request per issue, its description saying `Closes #N`; evidence for each criterion as a comment on the issue |
| the check | GitHub Actions | `.github/workflows/ci.yml` on the pull request — the unit suites and the free install stage |
| the merge | the maintainer | squash, once CI is green; the branch is deleted on merge |
| a release | the maintainer | `git tag -a vX.Y.Z` on `main` and `git push origin vX.Y.Z`; the Release workflow builds, attests, signs and publishes it — [`runbooks/releasing.md`](../runbooks/releasing.md) |

**An agent never merges and never pushes `main`.** `.claude/hooks/git-guard.js` refuses any push that targets `main`, on purpose: the rule it backs is that `main` moves only through a reviewed pull request.

**A release tag is not what a consumer compares.** Each plugin carries its own version in `plugin.json`, and that field is the contract below; a tag marks a point in the history for readers. The major version of anything — a plugin or a release — is raised only by the maintainer.

**Until 2026-10-22 there were two remotes.** Review and merges happened in a private Azure DevOps repository and the operator pushed each merged `main` to GitHub by hand, a hop that failed silently. That repository is frozen and will be archived; the history was rewritten when it moved, and the hop no longer exists.

**Testing a branch before it merges points at the same repository** — see [`onboarding/marketplace-development.md`](../onboarding/marketplace-development.md).

## The version field is the whole contract

**A consumer re-fetches a plugin only when `plugin.json#version` changes.** There is no content hash, no timestamp comparison, no "the branch moved" signal. The field is the only thing being compared.

**Which digit moves does not affect this flow at all** — any change to the field triggers the fetch, and the digit is a convention for readers rather than an input to the mechanism. The rule deciding it is a table in `plugins/CLAUDE.md`.

**A change spanning several plugins bumps each of them.** The consumer fetches per plugin, so a bumped `terylon-forge` and an unbumped `terylon-ado` ships half the change — and the half that arrives is the one written against the half that did not.

## What the consumer configures

```json
{
  "extraKnownMarketplaces": {
    "terylon": {
      "source": { "source": "git", "url": "<this repository>", "ref": "main" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": {
    "terylon-ado@terylon": true,
    "terylon-dev@terylon": true
  }
}
```

| Key | Decides |
|---|---|
| `source.ref` | **which branch the consumer tracks.** `main` for everyone; a feature branch only in a gitignored `settings.local.json`, for testing the marketplace itself |
| `autoUpdate` | whether the refresh at step 6 happens in the background or only on `/plugin marketplace update`. It is a **sibling** of `source`, not a field inside it |
| `enabledPlugins` | which plugins are installed. Two keys: a role plugin and the adapter for wherever their repositories live |

`source.source` is `"git"`. `"git-subdir"` is a different schema, used in `marketplace.json#plugins[].source` to declare where each plugin lives inside this repository — the client rejects it here.

## Gotchas

**Dependencies are not inherited, they are declared.** A consumer enabling `terylon-dev` gets `terylon-git`, `terylon-forge` and `terylon-core` automatically, because `terylon-dev` declares them. They get **no adapter**, because the port declares none on purpose — see [port-and-adapter-split](../architecture/port-and-adapter-split.md).

**The marketplace source and the consumer's own forge are independent.** Every consumer fetches the marketplace from the public GitHub repository, whichever forge its own repositories are on. An Azure DevOps-hosted product repository still installs from GitHub, and still authenticates to its own forge through the `ado` server.

**Background updates need no credential.** The marketplace is public, so an unattended fetch authenticates as nobody. What can still stop it quietly is the network — a proxy, an offline machine — and then the consumer stays on the version they had, which looks exactly like a forgotten bump. See [`runbooks/consumer-did-not-get-the-update.md`](../runbooks/consumer-did-not-get-the-update.md) for telling the causes apart.

**The cache is keyed by version.** Installed plugins land under `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`, so an old and a new version coexist on disk. Reading a skill from a cache directory and being surprised it is out of date usually means reading the wrong version's copy — check the directory name.

## Where it lives

| File | Role |
|---|---|
| `.claude-plugin/marketplace.json` | the marketplace manifest — `plugins[]` with `name`, `source` (repo-root relative), `description`, `category` |
| `plugins/<slug>/.claude-plugin/plugin.json` | `version` — the **only** field a consumer compares; also `dependencies` |
| `.claude/hooks/git-guard.js` | refuses `Edit` / `Write` / `git commit` on `main`, and any push targeting `main` from any branch |
| `.claude/rules/git-workflow.md` | the branch, consent and bump rules the hook backs up |
| `plugins/CLAUDE.md` | *Versioning* — the branch-scoped digit table in full |
| `README.md` | the consumer-facing `settings.json` snippet, and *Where it is developed* — the issue to release flow for a public reader |
| `CONTRIBUTING.md` | the contribution flow: an issue first, the branch names, one pull request per issue, the squash merge, the version rules |
| `.github/ISSUE_TEMPLATE/change.yml`, `.github/PULL_REQUEST_TEMPLATE.md` | the shape of an issue and of a pull request |
| `.github/workflows/ci.yml` | the check a pull request must pass before the merge |
| `docs/onboarding/consumer-setup.md` | what a consuming repository configures, end to end |
| `docs/onboarding/marketplace-development.md` | pointing a local checkout at a feature branch to test before merging |
