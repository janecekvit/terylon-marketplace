# create-feature — verification

In Claude Code from the repo root:

1. Run `/create-feature` (or ask "draft a feature spec") in a session — confirm the skill loads and reads the standard at `references/feature-standard.md` before drafting.
2. Pass a sample brief (e.g. "draft a feature: SIEM log forwarding for enterprise customers, depends on the platform team") and confirm the draft uses the Section 2 template verbatim (all seven fields, UX included), runs the Section 3 DoR check, and writes `[needs input]` for fields the brief didn't cover (not invented content).
3. Given an existing Feature id or URL on either forge, the review mode must call the `fetch-work-item` operation before commenting on the title or fields, and must report on the UX field's three edge states.
4. Footer identity — a pushed Feature's footer reads `create-feature@<terylon-product version>`, resolved from this plugin's own `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`.
5. **Markdown rendering** — open a Feature this skill wrote: headings, tables and code spans render natively, and any `- [ ]` line is an interactive checkbox rather than a dead bullet. Equivalently, re-fetch it and confirm the `description` key comes back as the markdown that was sent.
6. **Conversion of an inherited HTML Feature** — run the update mode against a Feature whose description is HTML, on Azure DevOps where a field can be. Expect the body to render as Markdown afterwards.
7. **Every section of the standard survives the forge** — push a Feature on each forge and re-fetch it: all seven fields of Section 2 are present in the `description`, in the standard's order, and nothing of the specification was moved into a field or section of the forge's own choosing.
8. **The board** — a pushed Feature has one attached, six sections in order; `board.html` draws offline in light and dark.
