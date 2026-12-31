# pick-next-task — verification

1. In a clone with open pull requests of yours, run `/pick-next-task`. Expect: three sections, one offer, and the last line saying nothing has been changed. Compare each pull request's state with its page on the forge.
2. In a clone where only a bot asked for your review, expect the bot's pull requests on one line and, with nothing else open, row 7's offer.
3. Push to one of your pull requests and run it at once. Expect `conflicts unknown` or `checks pending`, never `ready to merge`.
4. Sign out of the forge and run it. Expect a stop naming the sign-in, never three empty lists.
5. In a session without `terylon-dev`, with an assigned item and nothing else, expect the act in plain words and no mention of `develop`.
6. After every run: no new comment, vote, branch or file.
