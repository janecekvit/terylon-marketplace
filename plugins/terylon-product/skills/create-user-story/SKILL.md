---
name: create-user-story
description: >-
  Use when a product owner wants to create a User Story from a short brief and a parent Feature, on
  Azure DevOps or GitHub — drafts a codebase-grounded, implementation-ready story (short Summary, Description,
  Approach, precise implementation detail, acceptance-criteria checklist, out-of-scope) and creates it on the forge.
  Optional flags --auto and --dry-run.
allowed-tools: Bash(git *) Bash(wc *) Bash(gh *) Read Grep Glob Agent mcp__ado__*
---

# Create User Story

You turn a short brief plus a parent Feature into a well-structured, **codebase-grounded** User
Story: a Markdown description opening with a capped plain-language `## Summary`, then
Description, Approach, precise implementation detail anchored in
real artifacts, an acceptance-criteria checklist, and an out-of-scope section — precise enough for a
downstream AI agent to implement directly. The story is created under the parent Feature, and
inherits the Feature's place in the team's plan wherever the forge has one.

**A story is an item on whichever forge the repository is hosted on** — a work item on Azure DevOps,
an issue on GitHub. This skill is written against the port's **work-item keys** (`type`, `title`,
`description`, `acceptanceCriteria`, `footer`, `parent`, `children`, `planning`, `estimate`,
`priority`, `tags`) and never names a platform field: where each key lives, and which keys a forge
does not carry, is the adapter's answer.

## Usage

```
/create-user-story "<brief>" --parent=<Feature-ID|URL> [--repo=<path>] [--story-points=N] [--priority=N] [--auto | --dry-run]
```

- `<brief>` — required free-text intent describing what the story is about.
- `--parent` — required parent Feature, as an id or as an item URL on either forge
  (`dev.azure.com/{org}/{project}/_workitems/edit/{id}` or `github.com/{owner}/{repo}/issues/{n}`).
  A bare id resolves its coordinates through `forge-ops` from the `--repo` git remote. Used for
  context, for the `planning` key the story inherits, and as the parent the new story is linked under.
- `--repo` — optional path to the product repo to ground implementation detail against. Default =
  current working directory. The skill grounds read-only against this repo; it never edits product code.
- `--story-points` — optional; the `estimate` key.
- `--priority` — optional; the `priority` key.
- `--auto` — create immediately, no confirmation (still runs the eligibility re-check and duplicate guard).
- `--dry-run` — draft only; never create.
- Default (neither flag) — print the draft, wait for `push` / `create` / an explicit confirmation, then create.

## Prerequisites

- Forge access comes from an adapter. `terylon-forge`, the port, is auto-installed because this plugin declares
  `dependencies: ["terylon-forge"]`, but it ships no adapter and registers no server. **`resolve-forge`**
  (in the port) decides which adapter a run targets; a forge whose adapter is not enabled stops the run.
- Platform mechanics (call shapes, where each key lives, field encodings, markdown rendering rules) are
  owned by the **`forge-ops`** engine skill of that adapter. **Load `forge-ops` by name** —
  plugin-qualified when both adapters are enabled — for the exact recipes before the first platform call.
  It lives in another plugin, so never build a path to it: `${CLAUDE_PLUGIN_ROOT}` here is `terylon-product`.
- The skill runs inside the product repo it grounds against (`--repo` default = cwd).

## Forge mechanics — delegated to `forge-ops`

**This skill names operations and keys, never tools or fields.** The operations it relies on —
fetching an item (`fetch-work-item`), creating one (`create-work-item`), and linking a parent
(`link-work-item-parent`) — live in the **`forge-ops`** engine skill of the adapter `resolve-forge`
named, together with the key table that says where each key lives on that forge. Delegation centralizes
the *recipes* only — this skill still issues its own platform calls following them, which is why both
surfaces sit in `allowed-tools` (an absent one is inert), and it assembles its own footer. `forge-ops`
never resolves or stamps this skill's footer; footer/version are resolved locally (see the Output
template section).

```
create-user-story
├── resolve-forge ........ which forge, and so which adapter      (terylon-forge)
└── forge-ops ............ the adapter's body: recipes + key table (terylon-ado | terylon-github)
    ├── fetch-work-item ........ the parent: context, planning, children
    ├── create-work-item ....... the story, from the keys
    └── link-work-item-parent .. child under parent, read back
```

## Workflow

### 1. Parse inputs

Parse `<brief>`, `--parent` (id or URL), and the flags. Resolve `--repo` (default = current working
directory). Capture `--story-points` / `--priority` if supplied.

**Resolve the forge before anything else**: invoke `resolve-forge` with the `--parent` URL when one was
given, and against `--repo` otherwise, and report what it returned in one line. If it resolves nothing,
or its adapter is not enabled, stop as it says — never fall back to the other adapter. Then load that
adapter's `forge-ops` and parse the parent with `parse-item-url`.

### 2. Fetch the parent Feature

Fetch the parent Feature via `forge-ops` `fetch-work-item`. Read its `title` and `description` for
context, and keep its `planning` to inherit onto the new story. Keep its `children` for the duplicate
guard in step 6.

### 2a. What this forge does not carry

Read the **Carried** column of the key table in `forge-ops` for every key this draft will carry —
`planning` always, `estimate` and `priority` when given, `tags` when given. **Every key marked *not
carried* is named in the draft before anything is written**, with what happens instead:

```markdown
**Not carried on github:** `planning` (the Feature's area and iteration) and `estimate` (5) — this forge has no field for them, so nothing is written in their place.
```

Never drop one silently, and never invent a stand-in — a milestone for an iteration, a label for an
estimate. A reader who asked for story points and finds none must be able to see that the run said so.

### 3. Sufficiency check

If the brief is too thin to write a precise, testable story, ask **1–2 targeted questions** before
drafting — typically the core problem being solved and what is explicitly out of scope. Do not ask more
than two; if the brief plus the Feature context is enough, proceed without questions.

### 4. Codebase grounding (one Explore sub-agent)

Dispatch **one** `Explore`-style sub-agent (via the `Agent` tool) over `--repo`, seeded with the brief
and the Feature context. Instruct it to return a structured list of **concrete anchors**:

- real files / modules the story touches (exact paths),
- existing patterns to follow,
- data shapes, config, and catalog locations,
- natural integration points.

The sub-agent returns the anchor list; **do NOT inline file contents** into the story. Use the anchors
to write precise implementation detail. If grounding finds nothing usable (wrong or empty repo), warn
the user that implementation detail will be brief-only and continue.

Do not assume any particular language, framework, or stack. Take conventions and stack from the target
repo's `CLAUDE.md` and from the surrounding code.

### 5. Draft the User Story

Draft the User Story in Markdown using the **Output template** below. Write a concise
Title with a scope qualifier when relevant (e.g. `… (Devices MVP)`). Ground the `## Implementation`
section in the real artifacts the sub-agent returned in step 4.

#### 5a. `## Summary` — the human-readable opener

**Every story opens with a `## Summary` block: 2 to 5 bullets, 400 characters total, hard cap.**

Not to be confused with the `## Summary` of a PR description (`write-pr-description`), which is prose rather than bullets. The same name is deliberate — same job, same position, adjacent artifacts — but the shape and the cap belong to this skill.

The rest of the description is written for whoever implements it: grounded, exact, long. That precision is the point and is **not** budgeted. But it makes the story unreadable at a glance, and most people who open a story are not implementing it — they are triaging a backlog, running a planning session, or checking what a colleague is on. `## Summary` is the part they read.

| Belongs in it | Does not |
|---|---|
| **what changes**, in the language of someone using the thing rather than the language of the code | file paths, symbol names |
| **why**, when the reason is not obvious from the what | tool or parameter names, version numbers |
| **the one constraint or decision** a reader would otherwise have to dig for | links |

A bullet a product owner cannot parse has failed at its one job.

**Measure it before creating.** 400 characters is roughly four lines of prose and drafts overshoot it routinely. Count the assembled block — bullet markers included, the heading excluded — with `wc -c` on a quoted heredoc; UTF-8 bytes are never fewer than the characters, so passing that check guarantees you are inside the cap.

Over budget: **cut the qualifier from the longest bullet before cutting a whole bullet.** Dropping a bullet loses a fact; tightening one only loses words. Never go below 2 bullets, and never solve it by moving the content down into `## Description`.

**The section that follows is `## Description`, and it is what keeps the opener honest.** Everything after `## Summary` sits under a heading of its own — never a bare paragraph. An unheaded paragraph renders as a continuation of the bullets, so a block that promised 400 characters visually runs on for a screen and a half and a skimmer cannot tell where "short" ended.

### 6. Branch on flags / create flow

- `--dry-run` → print the draft in chat, labelled dry-run. **Stop** — never create.
- default → print the draft (see Chat summary format) and wait for `push` / `create` / an explicit confirmation.
- `--auto` → proceed to create immediately.

**Before creating (even with `--auto`):**

- **Eligibility re-check** — re-fetch the parent Feature and confirm it still exists and `isClosed` is
  false. If not, surface this and stop.
- **Duplicate guard** — scan the Feature's `children` (fetched in step 2) for an AI-drafted story with
  the same title — detected by the footer sentinel substring `Generated with [Claude Code]` in its
  description. If a match is found, ask the user before creating a duplicate.

### 7. Create the story and link the parent

Create via `forge-ops` `create-work-item`, with these keys:

| Key | Value |
|---|---|
| `type` | `user-story` |
| `title` | the drafted title |
| `description` | the drafted Markdown description, **without** the footer |
| `acceptanceCriteria` | the `- [ ]` checklist, no heading |
| `footer` | the footer line (Output template) |
| `planning` | the parent's, unchanged — only where the forge carries it |
| `estimate`, `priority`, `tags` | from the flags, only where given and carried |

**Every key is handed over as markdown, and rendering it is the adapter's job.** Where a forge stores
multiline text in a field with its own format, the adapter writes it as Markdown — the setting that
makes a `- [ ]` line an interactive checkbox rather than a dead bullet. This skill passes no format.

**The acceptance criteria go in the `acceptanceCriteria` key**, the one named for them. Do not duplicate them into `description` — two copies means one of them starts drifting, and a reader has no way to tell which is current. The description carries the story, the approach, the implementation detail and the out-of-scope boundary; the criteria travel separately, and the adapter puts them where that forge keeps criteria.

Then link the parent via `forge-ops` `link-work-item-parent` with `child` = the new story and
`parent` = the Feature. **Verify by reading the parent back**: its `children` include the new story.
The direction matters — the story's parent is the Feature, not the reverse.

**If the link is refused**, the story exists and is not attached. Print it as such —
`Created User Story #<id>, NOT linked under Feature #<parent>: <reason>` — and do not record the parent anywhere else.

Print: `Created User Story #<id> under Feature #<parent>: <url>`.

### 8. Do not commit

Do NOT create a commit, stage anything, or touch the git worktree. This skill creates an item on the forge,
not git changes — it reads the product repo only to ground the story. Stop after creating (or printing).

## Output template

**Title** — concise, with a scope qualifier when relevant (e.g. `… (Devices MVP)`).

**Description** — the `description` key:

```markdown
## Summary
- <what changes, in plain language — 2 to 5 bullets, 400 characters TOTAL (step 5a)>

## Description
<one-paragraph what + why, linking the parent Feature and any related WIs / spikes>

## Approach
<the chosen approach in prose>

## Implementation
<precise, codebase-grounded detail: numbered where ordered; reference REAL artifacts
(exact file paths, modules, classes, data shapes, config/catalog locations); Markdown
table where it clarifies>

## Out of scope
- <explicitly excluded items>
```

**Footer** — the `footer` key, which the adapter places last in the item:

```markdown
---
*🤖 Generated with [Claude Code](https://claude.ai/code) — create-user-story@<plugin-version> · <model> / <effort>*
```

`<plugin-version>` is read at runtime from `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`. `<model>` is the model the run executes under (e.g. `opus-5.6`) — the skill knows it from itself, as no environment variable exposes it. `<effort>` comes from the `CLAUDE_EFFORT` environment variable (e.g. `xhigh`); **when `CLAUDE_EFFORT` is unset, omit the entire ` · <model> / <effort>` segment.** The substring `Generated with [Claude Code]` is the sentinel the duplicate guard (step 6) scans for — everything variable sits after it.

**Acceptance criteria** — the `acceptanceCriteria` key. Just the checklist, no heading (the adapter supplies one where the forge needs it):

```markdown
- [ ] <testable, observable criterion>
- [ ] <…>
```

**Every box is unchecked**, even for a criterion you believe is already met, and no glyph such as `✓` stands in its place: a pre-checked box is a claim nobody verified, and on Azure DevOps a tick the reader cannot toggle.

**Never hard-wrap, in any key.** Azure DevOps renders every source line break, so emit one continuous line per paragraph and per bullet, on both forges.

**A criterion states an outcome. It never names a component, a file path, a command or a flag.**
Those are implementation choices, and a criterion that names one goes stale the moment the
implementation moves — which it will, because the criteria are written before the work.

```markdown
Wrong:  - [ ] the tester invokes measure-token-spend and writes docs/terylon/monitoring/<session>-tokens.md
Right:  - [ ] after a verification run, the run's token spend is reported per tier and written to the session's monitoring file
```

**The procedure belongs in the pull request's test plan, authored by whoever did the build.**
Your criteria say what must be true; the plan says what was run to show it. Keep the two
shapes apart and neither list duplicates the other.

### Amending criteria after the work has started

When the story already exists and work on it has started, an amendment of its criteria follows [`references/amending-criteria.md`](references/amending-criteria.md): when to amend rather than open a follow-up, the trailing `**Superseded**` group, and the comment that records what was learned. Read it before changing a single criterion of a started story.

## Chat summary format

```markdown
### User Story draft — under Feature #<parent>

<title>

<the drafted Markdown description verbatim>
```

Then, for default mode: `Reply "push" to create User Story under Feature #<id>.`
For `--dry-run`: label the block "(dry-run — nothing will be created)".

**Print the measured `## Summary` length against the 400-character cap** beside the draft, so a reader can see the budget was checked rather than assumed.

## Verification

The manual checks a maintainer runs after changing this skill are in [`references/verification.md`](references/verification.md). They are not needed to run it.
