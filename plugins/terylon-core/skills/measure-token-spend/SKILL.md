---
name: measure-token-spend
description: >-
  Use when you want to know what a Claude Code run cost in tokens — per tier (main thread vs
  subagents), per agent type and, with --tree, per dispatch — measured from the session's own
  transcripts, not from the harness's notification figures. Runs after a pipeline build, or to compare a change's cost
  against a baseline. Reads local files only; no network.
allowed-tools: Bash(node *) Read Glob
---

# measure-token-spend

Sums a Claude Code session's token usage from the per-agent transcripts the harness writes, and reports it **per tier and per agent type**. It ships a dependency-free Node script that reads the transcripts **off-context** and prints only the totals — so measuring a run does not itself cost the context it is measuring.

This skill is the single source of the measurement method. It exists to be run at the end of a pipeline build (the `develop` skill invokes it at Gate 3) and standalone in any repository.

## Run it

```bash
node "${CLAUDE_SKILL_DIR}/scripts/measure-token-spend.js" [--project <slug>] [--session <id>] [--dir <path>] [--out <file>] [--top <n>] [--tree]
```

| Flag | Meaning | Default |
|---|---|---|
| `--project <slug>` | project folder under `~/.claude/projects/` | auto-detect |
| `--session <id>` | session id (the transcript basename) | newest in the project |
| `--dir <path>` | explicit project directory (overrides `--project`) | — |
| `--out <file>` | also write the report to this path | stdout only |
| `--top <n>` | how many individual agent runs the costliest-runs table lists | `10` |
| `--tree` | also draw who dispatched whom, with the OET of every branch | off |

With no arguments it measures the **newest session across every project** — which, run at the end of a session, is the one that just finished. The script prints a markdown report; `--out` additionally writes it to a file.

## One API response is counted once

A transcript writes a single API response as **several `assistant` records** — one per content block (`thinking`, `text`, `tool_use`) — and **every one of them repeats that response's complete `usage`**. Summing records therefore counts one response two or three times.

This reader groups records by `message.id` and counts each group once: `cache_read_input_tokens` and `cache_creation_input_tokens` are identical across a group so one is taken, and `output_tokens` grows across the group so the maximum is.

The grouping lives in `shared/transcript.js`, shared with the `SubagentStop` hook so the two cannot answer it differently.

## OET — the derived quantity, beside the raw ones

The three buckets do not cost the same, and the largest by volume is not the largest by cost. **Output-equivalent tokens** weight them into one number proportional to spend:

```
OET = modelFactor x (output + 0.25 x five-minute cacheWrite + 0.40 x one-hour cacheWrite + cacheReadWeight x cacheRead)
```

The weights live in `shared/weights.json` at the plugin root, as **ratios between published rates** rather than as prices — ratios move far more slowly than the numbers behind them. `modelFactor` and `cacheReadWeight` are looked up by the model that answered, as the agent's transcript names it, because a cache read is not the same share of the output rate on every model. A version the table does not name takes its family's row, and a model of no known family counts as the unit, Opus. A record without the split of its cache write counts as five-minute. The table names its source and what it cannot tell: a long Haiku prompt is counted below its price.

**OET never replaces the raw sums.** They are the measured facts; OET is a model that may turn out badly weighted, and a report that dropped them could not be re-derived under different weights. Every report prints the date the ratios were read, so a stale table is visible.

## Three tables, and what each answers

| Table | Answers |
|---|---|
| by tier | how much of the run was the main thread and how much was fanned out |
| by agent type | which kind of agent the run spent itself on |
| costliest individual runs | whether a type's total is many even runs or one runaway — the per-type table cannot tell them apart |

## `--tree` — which dispatch made the run expensive

The tables cannot say who dispatched whom. `--tree` appends a drawing that does, and changes nothing above it:

```
main thread · claude-opus-5-6 · OET 1,000 · branch 1,372
├── leader — Build · claude-opus-5-6 · OET 300 · branch 367
│   ├── developer — Task 1 · claude-opus-5-6 · OET 40 · branch 47
│   │   └── Explore — Map the module · claude-opus-5-6 · OET 7 · branch 7
│   └── Explore — Find the tests · claude-opus-5-6 · OET 20 · branch 20
└── tester — Check · claude-opus-5-6 · OET 5 · branch 5 · [parent unknown]
```

- **A line** is the agent's type, its description, the model that answered, its own OET and the OET of its **branch**: itself and everything dispatched below it. The main thread's branch is the total of the first table.
- **Siblings stand in the order they were started**, by the first time in each transcript. An agent without one comes last.
- **`[parent unknown]`** marks an agent whose `.meta.json` is missing, damaged, names no parent the session has, or makes the agent its own ancestor. It stands under the main thread so that its spend still counts; the main thread did not necessarily dispatch it.

## Continuous collection, without being invoked

The plugin also registers a **`SubagentStop` hook** (`hooks/record-agent-spend.js`) that appends one event per completed subagent to `docs/terylon/monitoring/<session>-spend.jsonl`. It reads only the bytes new since the last event and fails open.

This skill and that hook answer different questions: the hook records **as the run happens**, so a run that ends badly is still measured; this skill produces the **whole-session report** at the end. They share `shared/oet.js`, so the weighting cannot drift between them.

## What it measures, and why not the notification figure

Two different quantities both get called "tokens", and they must **never appear in one table**:

| Source | What it is | Use it for |
|---|---|---|
| Per-agent transcript `message.usage` | the tokens the model actually billed | **this — the measurement** |
| `<task-notification>` `subagent_tokens` | a harness composite nobody has defined | orientation only, never a total |

`subagent_tokens` is **not** an output count, it cannot be reconciled with the transcripts, and it **omits the main thread entirely**. An optimisation aimed at the notification numbers is aimed at a quantity nobody has defined.

## Where the transcripts live

```text
~/.claude/projects/<project-slug>/<session-id>.jsonl        the main thread
~/.claude/projects/<project-slug>/<session-id>/subagents/
    agent-<id>.jsonl        one transcript per subagent
    agent-<id>.meta.json    agentType, description, parentAgentId, spawnDepth, model
```

The `.meta.json` beside each transcript names the agent's **type**, its **parent**, and its **spawn depth** — enough to total by tier (`developer`, `Explore`, the review lenses) and to see the fan-out shape.

## What it sums

The three fields of `message.usage`, over records where **`type == "assistant"`**:

```text
output_tokens
cache_read_input_tokens
cache_creation_input_tokens
```

In the main JSONL every record is `isSidechain: false`, so subagents never double-count against it. The script totals the main thread and the `subagents/` transcripts **separately**, then adds — the main thread is a tier of its own, not part of the subagent total.

## Caveats that bound the method

- **Cache-read dominates by volume** — by roughly two orders of magnitude against output — but is priced far below it. That gap is exactly what OET exists to express; the raw token counts are **not** cost, and OET is proportional to it rather than equal to it. There are no currency figures here, by design: absolute prices go stale in a way ratios do not.
- **An agent that died mid-response** may have a truncated transcript; the script skips the unparseable line, so its total is a floor, not the exact figure.
- **Re-running over the same session reproduces the totals.** If it does not, the filter (`type == "assistant"`) or the field list is wrong, not the transcripts.

## Verification

The manual checks a maintainer runs after changing this skill are in [`references/verification.md`](references/verification.md). They are not needed to run it.
