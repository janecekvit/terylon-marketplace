# run-build-and-tests — verification

1. **Declared script wins:** in a repo whose `CLAUDE.md` names a test command and whose `package.json` also declares one, the report's `detected.source` reads `CLAUDE.md` and the command is that one.
2. **No stack:** in a repo with no marker file and no `CLAUDE.md` command, `buildCommand` and `testCommand` both read `none found`, no command is invoked, and nothing is guessed.
3. **Build failure stops the sequence:** after a build entry whose `exitCode` is nonzero, `runs[]` carries no entry for the test command — that absence, next to the build entry's own nonzero `exitCode`, is what distinguishes "tests never ran" from "tests ran and failed".
4. **Case names:** after a suite run, `cases.names` is non-empty and its length is consistent with `cases.total`.
5. **Repository untouched:** `git status --porcelain` before and after are identical, and `repoUnchanged` reads `true`.
6. **Announcement:** the side-effect block appears before the first command, and again in the return with what actually happened.
7. **No verdict:** the report contains no tick, no "verified", and no statement about whether a claim holds.
