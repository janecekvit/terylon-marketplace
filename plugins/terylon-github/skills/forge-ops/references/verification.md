# forge-ops — verification

1. `gh auth status` succeeds before any write is attempted.
2. `fetch-pr-metadata` on a real pull request returns `state`, `isDraft` and `author.login`, and the values drive the eligibility decision in the caller rather than here.
3. `post-pr-thread` with a path and a line creates an **inline** review comment on the right side; the same call without them creates a PR-wide comment.
4. `reply-to-thread` attaches to the existing thread rather than starting a second one.
5. `update-pr-description` replaces only the caller's marked region; content outside it survives.
6. `create-work-item` produces an issue whose body carries the acceptance-criteria section as a markdown task list. The recipes as written are exercised against a stand-in `gh` by `node --test tests/forge-port/forge-port.test.js` in the marketplace repository, and were confirmed live on 2026-10-05 against the marketplace's own GitHub repository: the story's criteria landed as an interactive task list under `## Acceptance criteria`.
7. `link-work-item-parent` establishes the sub-issue relation, and it is verified by reading the parent back rather than from the create response.
8. `attach-work-item-file` writes one comment opened by the file's marker, and a second run replaces it rather than adding another — exercised against the stand-in `gh` by the same test file.
9. `build-pr-diff` produces the same output as the Azure DevOps body for the same branch — it is git, and nothing about it is forge-specific.
