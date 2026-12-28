# update-work-item-checklist — verification

1. **Read:** given a work item id, the acceptance criteria come back with their encoding reported. No write tool is called and nothing is dispatched; this skill has no `Agent` and must not acquire one.
2. **Read, no criteria:** a work item with no criteria reports nothing to read, and invents none.
3. **HTML field:** an HTML criteria field is reported as such, nothing is ticked, and the field is not auto-converted.
4. **`--dry-run`:** the annotated field and the comment are printed, nothing is written, no `update-work-item` or `item-comment-post` write is made.
5. **Write order:** the comment appears **first**, then the field is annotated; the author's headings and wording survive verbatim, only checkbox states change.
6. **Ticking discipline:** every `- [X]` corresponds to an item the result marks executed and passed, with a `covering` bearing on it.
7. **A tick with nothing behind it** is downgraded to `- [ ]`, kept in place, and named in the comment — never removed silently.
8. **Angle-bracket guard:** given an item containing a literal `<…>`, the field is left untouched and the comment says so; a field of `&lt;…&gt;`-escaped items writes normally.
9. **Reconciliation:** with one item added, one edited and one ticked by the author during the wait, the added item survives unticked, the edited one returns to `- [ ]`, a browser tick is superseded only where the result has evidence, and all three are named in the comment.
10. **Idempotence:** a second run over an unchanged branch updates the prior sentinel comment rather than posting another, and produces the same field.
11. **Nothing else is written:** no PR, no commit, no tracked-file change in the repository.
