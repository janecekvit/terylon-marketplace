# terylon-core

**The marketplace's root** — the conventions every persona shares, and the measurement of what a run cost. No dependencies, no MCP server, no git; every other Terylon plugin sits on top of it.

> A repository that still enables `terylon-metrics@terylon`, or enabled `terylon-core` alone for the plan format, follows `docs/onboarding/migrating.md` in the marketplace repository.

## Where it sits

```
terylon-core  ← you are here      the root: nothing below it, everything above
    ▲
    └── terylon-git
           ▲
           └── terylon-forge          the forge port; ships no adapter
                  ▲
                  ├── terylon-ado ....... adapter: ADO mechanics + the ado MCP server
                  ├── terylon-github .... adapter: gh CLI mechanics, no server
                  ├── terylon-product
                  ├── terylon-dev
                  └── terylon-test
```

`terylon-dev` and `terylon-test` declare it **directly** as well as reaching it through the chain, because both load `measure-token-spend` whether or not git or a forge is in play.

## What belongs here

Only what **every** plugin above may need and that needs nothing itself. A component whose consumers all sit in one plugin belongs in that plugin instead — `write-plan` and `run-build-loop` live in `terylon-dev` for exactly that reason. The root stays small on purpose: everything in it is installed for everyone.

| Belongs here | Does not |
|---|---|
| consumed by two or more plugins **and** needs no git, forge or MCP server | consumed by one plugin, whichever one |
| a convention any persona may have to apply | anything that exercises git, a forge, or a browser |

## Skills

| Skill | What it does |
|---|---|
| `delegate-to-repo-agents` | The convention for dispatching agents the *target* repository ships. Its load-bearing rule is a **capability test** — may the candidate change the files under examination? `Edit`, `Write` and unrestricted `Bash` all mean yes. Loaded by name by the personas in `terylon-dev`, `terylon-git` and `terylon-test`. |
| `measure-token-spend` | Sums a session's token usage per tier (main thread, subagents), per agent type and per individual run, read from `~/.claude/projects/<slug>/<session>/`. Ships a dependency-free Node script that reads the transcripts **off-context** and prints only the totals. With `--tree` the report also draws who dispatched whom: every subagent under its parent, with its own OET and that of its whole branch. |

## The spend hook

The plugin registers a **`SubagentStop`** hook (`hooks/record-agent-spend.js`). It appends one JSON line per completed subagent to `docs/terylon/monitoring/<session>-spend.jsonl` in the repository the run works in:

```json
{"at":"…","agent":"agent-a1b2","type":"developer","model":"claude-sonnet-5-6","output":1200,"cacheRead":840000,"cacheWrite":31000,"cacheWriteHour":0,"oet":8675}
```

Measurement that has to be remembered is measurement that stops happening, so nothing invokes this — it records by itself, and a run that ends badly is measured anyway. It reads only the bytes that are new since the last event, and fails open: any error exits 0 with no output.

## OET — output-equivalent tokens

A run's three token buckets do not cost the same, and the largest by volume is not the largest by cost. OET is one derived quantity proportional to cost:

```
OET = modelFactor x (output + 0.25 x five-minute cacheWrite + 0.40 x one-hour cacheWrite + cacheReadWeight x cacheRead)
```

The weights live in `shared/weights.json` as **ratios between published rates**, never as prices — ratios move far more slowly than the numbers they come from. `modelFactor` and `cacheReadWeight` belong to each agent's model; the file names Anthropic's price page as its source. Every report prints the date the ratios were read, so a stale table is visible rather than merely suspected, and two reports compare only under the same date.

**OET never replaces the raw sums.** They are the measured facts; OET is a model that may turn out badly weighted, and a report that dropped them could not be re-derived under new weights.

## Setup in a consuming repo

Into `.claude/settings.json`:

```json
{
  "enabledPlugins": {
    "terylon-core@terylon": true
  }
}
```

Enabling any other Terylon plugin installs it automatically — it is the root of the dependency chain.

## Requirements

Node.js on the `PATH` (already required by the marketplace's hooks). Nothing else — the measurement reads local files only, and the hook makes no network call.
