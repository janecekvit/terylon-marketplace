# address-pr-comments — verification

1. `/address-pr-comments <my-PR-url> --dry-run` on a PR with at least one
   `` ```suggestion `` block reviewer thread. Expect: chat summary with that thread under
   "Mechanical". No edits.
2. Re-run without `--dry-run`. Expect: same summary, prompt for confirmation, then `Edit`
   applies the suggestion. `git diff` shows exactly the suggested change.
3. (Optional) Approve thread reply step. Expect: reviewer thread now has a child comment
   from Claude saying "Addressed in local working tree".
