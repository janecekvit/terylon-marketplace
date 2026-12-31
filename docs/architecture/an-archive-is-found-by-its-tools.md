# ADR — an archive is found by its tools, never declared or named

**Status:** accepted
**Date:** 2026-12-31
**Decided in:** issue 105

`develop` stores a finished task's documents in an archive server when the session has one. It recognises the server by the tools it offers. No plugin here declares the archive, ships its address or names its server, and without one a run is what it always was.

## Context

A run leaves its seed-spec, design, plan and reviews in the gitignored `docs/terylon/`, and they go with the worktree. An archive server keeps such documents under `project / task / kind`. It belongs to whoever runs it, and its own plugin comes from another marketplace:

```
terylon-dev ──▶ develop, after Gate 3
                  │
                  ├─ which server?    one with put(project, task, kind, content), list, get
                  │                   mcp__<whatever it was installed as>__put
                  │
                  ├─ which rules?     the skill archive:task-documents, loaded by name when it is there
                  │                   ANOTHER marketplace's plugin: optional, never declared
                  │
                  └─ may it write?    the person's own permission for that tool
                                      develop's allowed-tools names no archive
```

Two constraints shaped it. A server's name in Claude Code depends on the installation: a plugin's server is `mcp__plugin_<plugin>_<server>__*`, the same one added by hand is `mcp__<name>__*`. And an allow rule, in `allowed-tools` as in the settings, takes no wildcard in the server's name ([Claude Code's documentation](https://code.claude.com/docs/en/permissions), read 2026-12-31), so a skill cannot pre-approve a server it cannot name.

## The alternatives

| Option | What it would have meant | Why it lost |
|---|---|---|
| Recognise the server by its three tools and the parameters of `put` | nothing to configure; a renamed server still works | **chosen** |
| Name one server in the prose and in `allowed-tools` | no permission question, for one installation | silently nothing for everybody who installed it under another name |
| Declare the archive's plugin as a dependency | its skill and server always there | installs a server most consumers do not have, from a marketplace this one would then depend on |
| Copy the naming and secrecy rules into `develop` | no foreign skill to load | two owners of one rule; the copy goes stale when the server's changes |
| Ask before storing, or add a flag | consent like a push | the person connected the server for these documents, and it overwrites nothing. A question in every run is one people stop reading |

## Decision

**`develop` stores without a question, only into a server the session already has, and names every place in its report.** How a place is named, what never goes in and how versions work is the skill `archive:task-documents`; `develop` carries only what it needs when that skill is not there. An archive that is missing costs a word, one that fails costs a line.

## Consequences

| Consequence | Kind |
|---|---|
| A consumer without an archive installs, configures and sees nothing new but `archive: none` | good |
| The archive's rules change in one place, the archive's own | good |
| The permission is the person's: Claude Code asks at the first `put` unless a rule of theirs, or the `allowed-tools` of the archive's own skill, allows it; a headless run without either stores nothing and says so (measured 2026-12-31 on 2.1.358, one headless run each: denied without a rule, stored with the grant in the archive's skill) | cost |
| The model writes out every stored document as a tool argument, so a long plan costs its length in output tokens | cost |
| **Do not add a server's name to `develop`'s `allowed-tools`, and do not add the archive's plugin to `dependencies`.** Either one ties this plugin to one installation | **constraint** |
| **`archive:task-documents` is the one skill loaded from another marketplace, and it stays optional.** The step has to work without it | **constraint** |

## Where it lives

| File | Role |
|---|---|
| `plugins/terylon-dev/skills/develop/SKILL.md` | `develop` — *Store the documents*: when, the shape that is an archive, and what never goes in |
| `plugins/terylon-dev/skills/develop/references/archive.md` | the step — which file goes to which kind, what stays out, what a failure costs |
| `plugins/terylon-dev/skills/develop/references/hosted-run.md` | `--no-finish` — the step without Gate 3 |
| `tests/terylon-dev-host/terylon-dev-archive.test.js` | the constraints above, held as tests |
| `tests/e2e/lib/archive.js` | `archiveStage` — the step driven by a model against `tests/e2e/stubs/mcp-http-stub.js` |
| `plugins/CLAUDE.md` | the load table — the row for `archive:task-documents` |
