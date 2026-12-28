# resolve-forge — verification

1. In an Azure DevOps checkout with `TERYLON_FORGE` unset, the skill returns `ado` and names the remote as the source.
2. In a GitHub checkout with `TERYLON_FORGE` unset, it returns `github`.
3. With `TERYLON_FORGE=github` in an Azure DevOps checkout, it returns `github` — the variable outranks the remote.
4. Given a `github.com` pull request URL in an Azure DevOps checkout with `TERYLON_FORGE=ado`, it returns `github` — the URL outranks both.
5. With no remote and no variable, it stops and asks, naming all three sources it tried.
6. With the forge resolved but its adapter not installed, it stops, names the plugin to enable, and issues no platform call.
7. With `terylon-ado` enabled but the `ado` server unreachable, it stops, says the server is unreachable, and issues no platform call.
8. With both adapters enabled, the engine is addressed plugin-qualified.
