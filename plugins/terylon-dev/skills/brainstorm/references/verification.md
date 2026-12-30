# brainstorm — verification

1. **Discovery:** `/terylon-dev:brainstorm` appears in autocomplete; the skill loads by name from `develop`.
2. **Grounding precedes questions:** the run states what it found in the repository before the first `AskUserQuestion`.
3. **Independent questions arrive together, a dependent one alone after the answer it needs**, each with a marked recommendation, and options with a stated cost.
4. **Decomposition:** a three-part idea yields one design document and three seed-specs under distinct slugs; a single-deliverable idea whose scope is a bulleted list yields **one**; `--no-decompose` yields one from either.
5. **Seed shape:** every seed-spec carries the `brainstormed:` marker, a title, a description, acceptance criteria written as outcomes, and links — the shape `develop`'s Gate 0 produces.
6. **No implementation prescribed:** neither the design document nor any seed-spec names a file path, a function, or a command.
7. **Decisions recorded:** the design document's decisions table has one row per fork taken in the dialogue, each with the rejected alternative and the reason.
8. **Hand-off is offered, not taken:** the run ends with an offer; no workspace, branch, or build is started.
9. **From `develop`:** an item triaged as vague enters this skill, and the resulting count is restated by `develop` before any workspace is created.
