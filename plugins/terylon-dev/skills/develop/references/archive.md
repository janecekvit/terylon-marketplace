# develop — the documents go to an archive

A run's documents live in the gitignored `docs/terylon/` and are lost with the worktree. An archive server keeps them under `project / task / kind`, every version, for whoever later asks what was wanted, decided or checked. This step runs on the main thread, once per work item.

## Is there an archive

An archive is **one MCP server that has the tools `put`, `list` and `get`, and whose `put` takes `project`, `task`, `kind` and `content`**. Go by that shape and not by the server's name, which depends on how the person installed it. Where the session lists tools by name only, load the definitions of the three before you decide.

| The session has | Do |
|---|---|
| no such server | nothing; the final report says `archive: none` |
| one | store there |
| several | the one the skill `archive:task-documents` names; without that skill store nothing and name them in the report |

**Load `archive:task-documents` by name when the session has it.** It owns how a place is named, what never goes in and how versions work, and it wins over this file. Without it, three things are enough:

- `project` is the last part of the `origin` address, lowercased, without `.git`;
- `task` is the work item's kind and number with the slug, `issue-14-<slug>`, or the slug alone when there is no work item;
- `list` the project first, and use the task's name as it stands there when it already has one.

## What goes in

The files are in the item's worktree, or in the checkout the run began in.

| From the run | Kind | Because |
|---|---|---|
| `intake/<slug>-seed.md` | `specification` | what was asked for and the criteria it was accepted by |
| `specs/<slug>-design.md`, then the brainstorm its seed-spec names under `brainstormed:` | `design` | the shape chosen; the brainstorm holds the alternatives and why not. Whichever exists, in one document |
| `plans/<slug>.md` | `plan` | the steps, and which task covers which criterion |
| `ledgers/<slug>-review-<N>.yaml` with the ledger's rulings | `review` | what the reviews found and what became of it |
| the facts of the last test run | `verification` | what is proved, and on which commit |

| Stays out | Because |
|---|---|
| `specs/<slug>-grounding.md` | the code as one commit had it; it is stale once the branch lands |
| `ledgers/<slug>-ledger.md`, the worklogs and task reports | the loop's own state; the rulings worth keeping are in the review |
| `monitoring/` | what the run cost, not what the task was |

A route that wrote no design or plan stores none: **no document is written for the archive**, except these two, which only bring together what the run already recorded.

- **The review**: for each round the commit it saw, then every finding with its severity, its place and what became of it: fixed, ruled out and why, or left open. Where neither the ledger nor a later round says, write `not recorded`.
- **The verification**, about twenty lines: the command that ran, the commit, its result, and what was not tested, such as what is `Left open:` or a criterion no task covers. When the run recorded no test run, there is none to store.

## Store

1. **When.** After Gate 3 has left the branch or the pull request; under `--no-finish`, after `BUILD_COMPLETE`; in both cases before the token report, which then counts this step too. A local merge ends with `finish-branch` removing the worktree: store after the merged suite is green and before that removal.
2. **Check every text before its `put`** for a key, a token, a password, a connection string, and a private address: an internal host or URL, an IP address, an e-mail. Replace each with what it was, `<database password>`. When you cannot tell whether something is one, leave the whole document out and name it in the report.
3. **`put` each document as the file has it**, to its own kind. A plan above about 40,000 characters goes in without the code blocks, which the branch's commits hold, and says so at its top: you write out every character of a `put`.
4. **Report** one line per stored place, `archive: <project>/<task>/<kind>, version <N>`, and one for each document left out, with the reason.

| It goes wrong | Do |
|---|---|
| the server does not answer, or the call is not permitted | stop the step, one line in the report, no second attempt. The run is as complete as it was |
| the server refuses one document | name it with the reason, go on with the next |

## Who stores, and when nobody does

**There is no question.** The person connected this server themselves for exactly these documents, nothing already stored is overwritten, and the report names every place. Claude Code's own permission for the tool still holds: `develop` lists no archive in its `allowed-tools`, because a rule there has to name one server exactly.

| Run | Stores |
|---|---|
| `--auto`, `--here`, `--no-finish` | as any other |
| `--dry-run` | nothing: it ends before anything is built |
| `BLOCKED`, or a build the user discards | nothing |
| several work items | each under its own task, when its own build is complete |
| resumed, or built again after feedback | to the same places, which makes a new version; an unchanged text makes none |
