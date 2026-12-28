---
name: update-pr-checklist
description: >-
  Use when a pull request's test plan needs reading, or its results writing back — "read this PR's
  test plan", "tick off what was actually verified", "publish the verification". Reads the items out
  and writes results in: which were checked, which were not, and why. Does no checking of its own;
  the caller supplies the outcome.
allowed-tools: Read Grep Glob Write Bash(gh *) Bash(node *) mcp__ado__*
---

# update-pr-checklist

Reads a pull request's test plan off the forge and writes results back into it.

**It checks nothing itself.** A caller that has done the checking hands over the outcome, and this skill puts it where the reader will see it. That separation is the point: a skill that both ran the check and wrote the tick would be marking its own homework.

## Usage

```
/terylon-forge:update-pr-checklist <PR-URL> [--results=<path>] [--dry-run | --auto]
```

- `<PR-URL>` — either forge's PR URL — `dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}` or `github.com/{owner}/{repo}/pull/{n}`.
- No `--results` — read the test plan and return the items with where they sit. Writes nothing.
- `--results=<path>` — a file holding the outcome per item; write it back.
- `--dry-run` — print what would be written; write nothing.
- `--auto` — write without pausing. It skips the *pause*, not the rules: the eligibility re-check, the reconciliation and the tick conditions all still run, and a judgment the skill cannot make on its own still stops and asks. A downgrade — an item losing a tick it did not earn — is such a judgment, because it reverses somebody's stated position.

Reading and writing are separate invocations because whatever happens between them can take a long time, and the description must be re-read before the write rather than assumed from the first call.

## What the caller hands over

Per item: what was **checked**, what came of it, and what that leaves unproven. `verify-test-plan` in `terylon-test` produces exactly this shape — `executed`, `staticOnly`, `notVerifiableHere`, `untestableAsWritten` — and the tester is the usual caller, but any caller with an outcome per item may use this.

**The classification is not yours to revisit**; the caller decided it. One check is yours, because you are the last thing before the write: an item may be ticked only when the outcome says it was executed, that it passed, and names something that bears on that item. A result asking for a tick without all three is a caller bug — refuse the tick, say why, and write the rest.

## Prerequisites

- **An adapter enabled** — `terylon-ado` or `terylon-github`. The port registers no server of its own: the adapter supplies `forge-ops`, and on Azure DevOps its `connect` skill registers the `ado` MCP server. `resolve-forge` decides which one a run targets, and a missing adapter stops the run rather than being worked around.
- Call shapes come from the **`forge-ops`** engine skill of whichever adapter `resolve-forge` names — **load it by name** before the first platform call.

## Shape of a run

```
read
├── 1  fetch the PR .............. parse URL, resolve repo id, get PR
└── 2  locate the test plan ...... sentinel region, or a hand-written section

   … the caller checks the items …

write
├── 4  compare .................. which ticks are earned, which are not
├── 5  re-fetch + reconcile ..... eligibility re-check; the description may have moved
└── 6  write ................... the thread first, then the rewritten plan
```

Step 3 is the caller's: this skill has **no `Agent` tool** and dispatches nothing. The checking happens in the caller's context, under whatever discipline the caller carries — none of which would hold here.

**Acceptance criteria on a work item are handled by the sibling skill `update-work-item-checklist`, not here.** They are the same kind of list with the same problem, but they live on a different object in a different field — so they get their own transport rather than blurring this one into a thing that half-handles both.

## Workflow

### 1-2. Fetch the PR, and find the plan

Parse the URL, resolve the repository identity, fetch the PR (operations in `forge-ops`). Stop with a message if `eligibility-check` reports `isOpen` false; a draft is fine.

The test plan usually sits inside the region `write-pr-description` owns, bounded by `<!-- write-pr-description:start -->` and the footer. Where it sits decides what you may rewrite:

| What you find | What you may rewrite |
|---|---|
| Sentinel present, `## Test plan` inside it | that region only; everything before the sentinel and after the footer stays verbatim |
| **No sentinel, but a hand-written `## Test plan`** | **that section only.** Do not add a sentinel and do not reformat anything around it — somebody wrote this by hand and owns the rest of the field |
| Sentinel present, `## Test plan` outside it | as above: the section, not the region |
| No `## Test plan` anywhere | nothing. Say there is nothing to read and stop |

A hand-written plan is the main case, not the awkward one: it is precisely the list somebody wrote and nobody exercised. Refusing to touch it would refuse the reason this exists; rewriting the whole field to "adopt" it would take ownership of prose you did not write. Rewrite the section, leave the rest.

**Never invent a plan.** No `## Test plan` means nothing to read. Proposing items belongs to whoever owns the plan.

### 3. The checking happens elsewhere

Reading returns here: give the caller the items and where they sit, and stop.

The caller comes back with an outcome per item, and the write picks up at step 4. Between the two the description may have changed, which is why step 5 re-reads rather than trusting what step 1 saw.

### 4. Compare against what the plan already claims

Every difference between the current ticks and the outcome the caller supplied is worth reporting:

| Current | Verified | What it means |
|---|---|---|
| `- [ ]` | executed, passed, `covering` bears on the item | earned — tick it |
| `- [ ]` | executed, passed, `covering` bears on **nothing relevant** | leave it. The run proves the suite passed, not the claim |
| `- [ ]` | static / not verifiable | leave it, and say which |
| `- [ ]` | **untestable as written** | leave it, and carry the engine's proposed rewrite into the thread |
| `- [X]` | executed, passed, `covering` bears on the item | confirmed |
| `- [X]` | executed, passed, `covering` bears on **nothing relevant** | not confirmed — the run proves the suite passed, not the claim. Downgrade and say so |
| **`- [X]`** | **not executed** | **a tick with nothing behind it** |
| `- [X]` | executed, **failed** | the claim is false — a finding, not a formatting issue |

The last two rows are the reason this skill exists.

**Match a tick case-insensitively.** `- [x]` and `- [X]` are the same state to every renderer, and a human ticking a box in the browser produces whichever the editor felt like. Reading only one spelling turns somebody's tick into an untouched item and the reconciliation reports a change that never happened. Match both; emit `- [X]`.

`untestableAsWritten` is the engine's fourth outcome and it has no group of its own, because it is not a verification state — it is a defect in the plan. The item stays where it is, unticked, and the thread carries the rewrite. Proposing it in the description would edit somebody's plan on their behalf.

**Never silently remove a tick.** Somebody put it there, and quietly reversing it hides both the original mistake and yours if you are wrong. Move the item into the right group, keep it visible, and state in the evidence thread what was and was not behind the original tick.

### 5. Re-fetch, then reconcile

**Fetch the PR again immediately before the write** — the whole object, not only the description. In default mode the wait for `push` is unbounded, and `update-pr-description` replaces the whole field with no revision history to recover from.

**Re-run the eligibility check on what comes back**, as `forge-ops` prescribes and `review-pr` does at its own step 6. A PR that was completed or abandoned during the wait must not be written to; a verification thread arriving after a merge is noise on something nobody will read again. Fetching the description alone answers what the plan says and not whether writing to it is still allowed.

Fetching is half the job. **Reconcile the fresh description against the one you verified against**, item by item:

| Changed during the wait | What to do |
|---|---|
| An item you verified was **ticked by the author** | your result governs — it was executed or it was not. Keep your state and say in the thread that the author's tick was superseded and on what evidence |
| An item you verified was **edited** | it is no longer the claim you checked. Return it to `- [ ]`, keep the author's wording, and list it in the thread as unverified-because-changed |
| An item was **added** | you never saw it. Carry it through unticked and name it in the thread as not covered by this run |
| An item was **removed** | it is gone. Do not resurrect it; note it in the thread |
| Anything outside `## Test plan` | untouched, always |

An addition dropped on the floor is the failure mode that matters here: the author would see a plan that verified cleanly with their new item missing from it.

### 6. Write

Rewrite **only the scope step 2 selected** — the shared sentinel region, or the hand-written section alone — as three labelled groups, preserving everything outside that scope verbatim. Where step 2 chose a section, no sentinel is added:

```markdown
## Test plan

**Verified by execution** - <N> cases against <fixture>, evidence in the thread below.

- [X] <item> (<cases>)

**Verified statically only** - the instruction exists and nothing contradicts it. That is not the same as the model following it, so these stay unticked.

- [ ] <item>

**Not verifiable here** - <the capability that is missing>

- [ ] <item> - <what a run that could check it looks like>
```

The group headings carry what a checkbox cannot. Do not try to encode three states in two.

**Use the engine's names for the classes.** *Not verifiable here* is the engine's, and it means any absent capability — another project root, a credential, browser automation that is not installed. Naming one cause in the heading would tell the reader the others belong elsewhere.

### Order of writes

**Post the thread first, then write the description.** The plan says "evidence in the thread below"; writing that sentence before the thread exists leaves a dangling reference for as long as the two calls are apart, and if the thread call fails the description is left pointing at nothing.

The thread has no length limit, which is why the detail belongs there and not in the plan.

### Running it twice

**The write must be idempotent.** A second run over an unchanged branch produces the same description, not the same description with the annotations appended again. Rewrite the whole scope from the current result rather than editing the previous rendering, and post one thread reply per run — a run that found nothing new says so briefly rather than repeating the last one's evidence.

### The description cap

The rewritten description must fit the forge's description limit, which `forge-ops` declares. **Before the write, read [`references/description-cap.md`](references/description-cap.md)** for how the cap is measured and what is shortened, in which order, when the rewritten plan would exceed it.

### Why this skill may write `- [X]` when a generator may not

`forge-ops` states the house rule: checklists use `- [ ]` only, never `- [x]`. It exists because a box checked on the author's say-so is a claim nobody verified, and on at least one forge a static tick the reader cannot untick.

**This skill and `update-work-item-checklist` hold the one carve-out, and only while they earn it:**

| Condition | Why it is the condition |
|---|---|
| The item was **executed**, not read about | the rule forbids asserting verification, not recording it |
| The run's `outcome` is **`passed`** | an executed-and-failed item is a finding, not a tick |
| The `covering` **bears on that item** | a green run that never touched the behaviour satisfies "it ran" and proves nothing. This is the one that gets skipped |
| The evidence is **posted in the thread** | a tick the reader cannot check is the thing the rule guards against |
| Anything not executed stays `- [ ]` | the carve-out covers what ran, never what merely seemed fine |

Fail any one of these and the exemption does not apply — write `- [ ]`.

The rule still binds every skill that **generates** a plan, including `write-pr-description`, because generating is not executing however sure the author feels. And it binds this skill too for every item outside the `executed` group.

Post **one thread**, before the description write, carrying: the fixture, per-item case counts, the near-miss cases proving legitimate work still passes, every rewrite the engine proposed for an untestable item, everything the reconciliation turned up, and an explicit paragraph on any tick that was moved. A tick whose evidence is not shown is unfalsifiable, and this skill exists to stop unfalsifiable ticks.

End the thread with the footer, exactly as `forge-ops` requires of every posted comment:

```
---
*🤖 Generated with [Claude Code](https://claude.ai/code) — update-pr-checklist@<plugin-version> · <model> / <effort>*
```

`<plugin-version>` comes from **this** plugin's own `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`. The version-less substring `Generated with [Claude Code]` is also the prior-run sentinel: **scan existing threads for it before posting**, and when one is found, reply in that thread rather than opening another. Without it every run leaves a new thread and the PR fills with the same conversation.

### 7. Do not commit

This skill reads the repository to verify it and writes only to the PR. No commit, no staging, no branch change.

## Verification

The manual checks a maintainer runs after changing this skill are in [`references/verification.md`](references/verification.md). They are not needed to run it.
