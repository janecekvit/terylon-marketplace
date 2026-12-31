// develop stores a finished task's documents in an archive server it was never told the name of. What keeps that
// true is held here: no server named, no dependency declared, and the limits in the skill's own body, where a run
// that never opens the reference still reads them.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fileSystem = require("node:fs");
const path = require("node:path");

const PLUGIN_ROOT = path.join(__dirname, "..", "..", "plugins", "terylon-dev");
const DEVELOP = path.join(PLUGIN_ROOT, "skills", "develop");

// The kinds an archive server takes.
const KINDS = Object.freeze(["specification", "design", "plan", "review", "verification"]);

// The callable name of an MCP server's put, list or get, whatever the server is called.
const NAMED_ARCHIVE_TOOL = /mcp__[\w-]+__(?:put|list|get)\b|mcp__\w*archive\w*/i;

function read(...segments)
{
    return fileSystem.readFileSync(path.join(...segments), "utf8").replace(/\r\n/g, "\n");
}

function markdownFilesOf(directory)
{
    return fileSystem.readdirSync(directory, { recursive: true })
        .filter((name) => name.endsWith(".md"))
        .map((name) => path.join(directory, name));
}

test("no text of the plugin names an archive's server, and the pattern would catch one", () =>
{
    assert.match("allowed-tools: mcp__plugin_archive_archive__put", NAMED_ARCHIVE_TOOL);
    assert.match("call mcp__papers__put", NAMED_ARCHIVE_TOOL);
    assert.match("mcp__archive__*", NAMED_ARCHIVE_TOOL);

    const naming = markdownFilesOf(PLUGIN_ROOT).filter((file) => NAMED_ARCHIVE_TOOL.test(read(file)));

    assert.deepEqual(naming, []);
});

test("the plugin depends on its three siblings alone", () =>
{
    const manifest = JSON.parse(read(PLUGIN_ROOT, ".claude-plugin", "plugin.json"));

    assert.deepEqual(manifest.dependencies, ["terylon-git", "terylon-forge", "terylon-core"]);
});

test("develop's own body says what an archive is, what never goes in, and that a failure ends nothing", () =>
{
    const section = read(DEVELOP, "SKILL.md").split("#### Store the documents\n")[1].split("\n#### ")[0];

    assert.match(section, /`put`, `list` and `get`, whose `put` takes `project`, `task`, `kind` and `content`/);
    assert.match(section, /Never store a secret, a token or a private address/);
    assert.match(section, /before anything removes the worktree/);
    assert.match(section, /never the run/);
    assert.match(section, /references\/archive\.md/);
});

test("the reference maps the run's files to every kind the archive takes, and to no other", () =>
{
    const table = read(DEVELOP, "references", "archive.md").split("| From the run | Kind | Because |\n")[1].split("\n\n")[0];
    const kinds = table.split("\n").slice(1).map((row) => row.split(" | ")[1].replace(/`/g, ""));

    assert.deepEqual([...kinds].sort(), [...KINDS].sort());
});
