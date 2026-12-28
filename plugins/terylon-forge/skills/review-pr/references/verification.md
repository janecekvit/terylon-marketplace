# review-pr — verification

> The `<PR-URL>` / `<id>` below are **placeholders** — substitute any open PR in a repo you have cloned locally. This is an illustrative example, not a fixed test target.

1. `/review-pr <PR-URL> --dry-run` from a local clone of the PR's repo. Expect: a chat summary of findings, each with its severity and confidence, low ones included, the refuted ones named with their reason, no agent dispatched, and **no** comments posted to the PR (its thread count is unchanged).
2. Re-run without `--dry-run`. Expect: the same summary, a confirmation prompt, then on `push` a `post-pr-thread` call carrying a `` ```suggestion `` block for a line-scoped finding.
3. Confirm with the `list-threads` operation for `<id>`: the new thread comes back anchored to the file and span you intended.
