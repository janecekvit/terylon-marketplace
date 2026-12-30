"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fileSystem = require("fs");
const path = require("path");
const operatingSystem = require("os");
const childProcess = require("child_process");

const measurer = require("./measure-token-spend.js");
const oet = require("../../../shared/oet.js");

function writeJsonLines(filePath, records)
{
    const content = records.map((record) => JSON.stringify(record)).join("\n") + "\n";
    fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
    fileSystem.writeFileSync(filePath, content, "utf8");
}

function usage(output, cacheRead, cacheWrite)
{
    return { output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheWrite };
}

function buildFixture()
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-"));
    const sessionId = "sess";

    // Main thread: two assistant records that count, and one NON-assistant record that carries a
    // usage block. The type filter must exclude it; if the filter were removed its 999s would leak
    // into the totals, so the fixed assertions below only hold while the guard is in place.
    writeJsonLines(path.join(root, sessionId + ".jsonl"),
    [
        { type: "assistant", message: { usage: usage(100, 1000, 10) } },
        { type: "user", message: { usage: usage(999, 999, 999) } },
        { type: "assistant", message: { usage: usage(50, 500, 5) } },
    ]);

    const subagentsDirectory = path.join(root, sessionId, "subagents");

    // Two Explore subagents (accumulation + count), one larger developer (must sort first), and one
    // with no meta file (falls back to "unknown").
    writeJsonLines(path.join(subagentsDirectory, "agent-a.jsonl"), [{ type: "assistant", message: { usage: usage(200, 2000, 20) } }]);
    fileSystem.writeFileSync(path.join(subagentsDirectory, "agent-a.meta.json"), JSON.stringify({ agentType: "Explore" }), "utf8");

    writeJsonLines(path.join(subagentsDirectory, "agent-b.jsonl"), [{ type: "assistant", message: { usage: usage(20, 200, 2) } }]);
    fileSystem.writeFileSync(path.join(subagentsDirectory, "agent-b.meta.json"), JSON.stringify({ agentType: "Explore" }), "utf8");

    writeJsonLines(path.join(subagentsDirectory, "agent-c.jsonl"), [{ type: "assistant", message: { usage: usage(300, 3000, 30) } }]);
    fileSystem.writeFileSync(path.join(subagentsDirectory, "agent-c.meta.json"), JSON.stringify({ agentType: "developer" }), "utf8");

    // agent-d: transcript but no meta.json.
    writeJsonLines(path.join(subagentsDirectory, "agent-d.jsonl"), [{ type: "assistant", message: { usage: usage(5, 50, 1) } }]);

    return { root, sessionId };
}

test("main thread sums only assistant records, even when a non-assistant record carries usage", () =>
{
    const fixture = buildFixture();
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);

    assert.strictEqual(measurement.main.output, 150);
    assert.strictEqual(measurement.main.cacheRead, 1500);
    assert.strictEqual(measurement.main.cacheWrite, 15);
    assert.strictEqual(measurement.main.assistantRecords, 2);
});

test("subagents are totalled, typed from meta, and aggregated by type", () =>
{
    const fixture = buildFixture();
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);

    assert.strictEqual(measurement.subagents.length, 4);

    // byType sorts by output descending: developer (300) > Explore (220) > unknown (5).
    assert.deepStrictEqual(measurement.byType.map((row) => row.type), ["developer", "Explore", "unknown"]);

    const explore = measurement.byType.find((row) => row.type === "Explore");
    assert.strictEqual(explore.count, 2);
    assert.strictEqual(explore.output, 220);

    const unknown = measurement.byType.find((row) => row.type === "unknown");
    assert.strictEqual(unknown.count, 1);
    assert.strictEqual(unknown.output, 5);
});

test("grand total is the main thread plus every subagent", () =>
{
    const fixture = buildFixture();
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);

    assert.strictEqual(measurement.totals.output, 675);
    assert.strictEqual(measurement.totals.cacheRead, 6750);
    assert.strictEqual(measurement.totals.cacheWrite, 68);
});

test("a truncated final line is skipped, not fatal", () =>
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-"));
    fileSystem.writeFileSync(
        path.join(root, "s.jsonl"),
        "{\"type\":\"assistant\",\"message\":{\"usage\":{\"output_tokens\":7}}}\n{truncated",
        "utf8");

    const measurement = measurer.measureSession(root, "s");
    assert.strictEqual(measurement.main.output, 7);
});

test("the report names the tiers, the agent types, and the subagent-tier subtraction", () =>
{
    const fixture = buildFixture();
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);
    const report = measurer.formatReport(measurement, fixture.sessionId);

    assert.match(report, /main thread \| 150 \|/);
    // subagent tier is total (675) minus main (150) = 525; pins the subtraction, not just a total.
    assert.match(report, /4 subagents \| 525 \|/);
    assert.match(report, /\*\*total\*\* \| 675 \|/);
    assert.match(report, /`developer`/);
    assert.match(report, /`Explore`/);
});

test("parseArguments pairs flags and nulls a trailing flag with no value", () =>
{
    assert.deepStrictEqual(
        measurer.parseArguments(["--project", "p", "--session", "s", "--out", "o", "--dir", "d", "--top", "3", "--tree"]),
        { directory: "d", project: "p", session: "s", outputPath: "o", topRuns: 3, tree: true });

    // A flag given as the last token must resolve to null, not undefined (the crash guard).
    assert.deepStrictEqual(
        measurer.parseArguments(["--project"]),
        { directory: null, project: null, session: null, outputPath: null, topRuns: 10, tree: false });

    // A non-numeric --top must fall back to the default rather than producing NaN slices.
    assert.strictEqual(measurer.parseArguments(["--top", "nonsense"]).topRuns, 10);
});

test("resolveSession honours an explicit session and otherwise picks the newest by mtime", () =>
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-"));
    writeJsonLines(path.join(root, "older.jsonl"), [{ type: "assistant", message: { usage: usage(1, 1, 1) } }]);
    writeJsonLines(path.join(root, "newer.jsonl"), [{ type: "assistant", message: { usage: usage(1, 1, 1) } }]);

    // Force a deterministic mtime ordering rather than relying on write timing.
    fileSystem.utimesSync(path.join(root, "older.jsonl"), 1000000, 1000000);
    fileSystem.utimesSync(path.join(root, "newer.jsonl"), 2000000, 2000000);

    assert.deepStrictEqual(
        measurer.resolveSession({ directory: root, project: null, session: null, outputPath: null }),
        { directory: root, session: "newer" });

    assert.deepStrictEqual(
        measurer.resolveSession({ directory: root, project: null, session: "older", outputPath: null }),
        { directory: root, session: "older" });
});

test("OET weights each bucket and scales by the agent's model", () =>
{
    const weights = oet.loadWeights();
    const usage = { output: 100, cacheWrite: 40, cacheRead: 1000 };

    // 100 output + 0.25 x 40 cache-write + 0.01 x 1000 cache-read = 100 + 10 + 10 = 120.
    assert.strictEqual(oet.outputEquivalentTokens(usage, "claude-opus-5-6", weights), 120);

    // The same weights at half the output rate.
    assert.strictEqual(oet.outputEquivalentTokens(usage, "claude-sonnet-5-6", weights), 60);

    // A cache read weighs differently per model: 2 x (100 + 10 + 0.005 x 1000).
    assert.strictEqual(oet.outputEquivalentTokens(usage, "claude-fable-5-2", weights), 230);

    // An older version of the same family has a row of its own: 1.25 x (0.02 x 1000).
    assert.strictEqual(oet.outputEquivalentTokens({ output: 0, cacheWrite: 0, cacheRead: 1000 }, "claude-opus-5", weights), 25);
});

test("an unknown or missing model falls back to the default row, never to NaN or zero", () =>
{
    for (const weights of [oet.loadWeights(), oet.FALLBACK_WEIGHTS])
    {
        for (const model of [null, undefined, "", "some-future-model", 42])
        {
            const value = oet.outputEquivalentTokens({ output: 100, cacheWrite: 0, cacheRead: 0 }, model, weights);

            assert.ok(Number.isFinite(value), "OET must stay finite for model " + String(model));
            assert.strictEqual(value, 100);
        }
    }
});

test("a one-hour cache write weighs 0.40 of the output rate, a five-minute one 0.25", () =>
{
    const weights = oet.loadWeights();

    assert.strictEqual(oet.outputEquivalentTokens({ output: 0, cacheWrite: 1000, cacheRead: 0 }, "claude-opus-5-6", weights), 250);
    assert.strictEqual(oet.outputEquivalentTokens({ output: 0, cacheWrite: 1000, cacheWriteHour: 1000, cacheRead: 0 }, "claude-opus-5-6", weights), 400);
    assert.strictEqual(oet.outputEquivalentTokens({ output: 0, cacheWrite: 1000, cacheWriteHour: 200, cacheRead: 0 }, "claude-opus-5-6", weights), 280);
});

test("the model is the one that answered, and a word that names none is passed over", () =>
{
    assert.strictEqual(oet.modelOf("claude-opus-5-5", "inherit"), "claude-opus-5-5");
    assert.strictEqual(oet.modelOf("claude-opus-5-6", "opus"), "claude-opus-5-6");
    assert.strictEqual(oet.modelOf("<synthetic>", "sonnet"), "sonnet");
    assert.strictEqual(oet.modelOf(null, "haiku"), "haiku");
    assert.strictEqual(oet.modelOf(null, "inherit"), "inherit");
    assert.strictEqual(oet.modelOf(null, null), null);
});

test("an identifier takes its version's row, else its family's", () =>
{
    const weights = oet.loadWeights();
    const expected =
    {
        "claude-opus-5-6[1m]": "opus-5-6",
        "claude-opus-5[1m]": "opus-5",
        "claude-opus-5-20260101": "opus-5",
        "claude-opus-4-20250514": "opus-4",
        "claude-haiku-4-5-20251001": "haiku-4-5",
        "opus": "opus",
        "claude-opus-4-99": "opus",
        "claude-sonnet-9": "sonnet",
    };

    for (const [identifier, row] of Object.entries(expected))
    {
        assert.strictEqual(oet.modelWeights(identifier, weights), weights.model[row], identifier);
    }
});

test("the shipped table is complete: every row has both weights, every family has one, and the source is named", () =>
{
    const weights = oet.loadWeights();

    assert.match(weights.readOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(weights.source, /^https:\/\/platform\.claude\.com\//);
    assert.deepStrictEqual(oet.FALLBACK_WEIGHTS.bucket, weights.bucket);
    assert.deepStrictEqual(oet.FALLBACK_WEIGHTS.model.default, weights.model.default);

    for (const [key, row] of Object.entries(weights.model))
    {
        assert.ok(row.factor > 0 && row.cacheRead > 0, key);
        assert.ok(key === "default" || weights.model[key.split("-")[0]] !== undefined, key + " has a family row");
    }
});

test("an unreadable weights file degrades to the documented defaults, not to zero weights", () =>
{
    const loaded = oet.loadWeights(path.join(operatingSystem.tmpdir(), "no-such-weights-file.json"));

    assert.strictEqual(loaded.bucket.cacheWrite, 0.25);
    assert.strictEqual(loaded.readOn, "unknown");
});

test("the shipped weights file parses and carries the read date the report prints", () =>
{
    const shipped = oet.loadWeights();

    assert.strictEqual(typeof shipped.readOn, "string");
    assert.notStrictEqual(shipped.readOn, "unknown");
    assert.strictEqual(shipped.bucket.output, 1.0);
});

test("top runs are ordered by OET, not by output", () =>
{
    // A chatty cheap run against a quiet expensive one: output ranks them one way, OET the other.
    const chatty = { identifier: "agent-chatty", type: "x", usage: { output: 300, cacheRead: 0, cacheWrite: 0 }, oet: 300 };
    const cacheHeavy = { identifier: "agent-cache", type: "y", usage: { output: 50, cacheRead: 0, cacheWrite: 4000 }, oet: 1050 };

    const ordered = measurer.topRunsByOet([chatty, cacheHeavy], 10);

    assert.deepStrictEqual(ordered.map((row) => row.identifier), ["agent-cache", "agent-chatty"]);

    // The limit truncates, and a limit of zero yields no table rather than a crash.
    assert.strictEqual(measurer.topRunsByOet([chatty, cacheHeavy], 1).length, 1);
    assert.strictEqual(measurer.topRunsByOet([chatty, cacheHeavy], 0).length, 0);
});

test("the raw sums are unchanged by the OET addition", () =>
{
    const fixture = buildFixture();
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);

    // Identical to the pre-OET assertions: adding a derived column must not disturb the facts.
    assert.strictEqual(measurement.totals.output, 675);
    assert.strictEqual(measurement.totals.cacheRead, 6750);
    assert.strictEqual(measurement.totals.cacheWrite, 68);
    assert.ok(measurement.totals.oet > measurement.totals.output);
});

test("the report carries the OET column, the weights date, and the costliest-runs table", () =>
{
    const fixture = buildFixture();
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);
    const report = measurer.formatReport(measurement, fixture.sessionId);

    assert.match(report, /\| OET \|/);
    assert.match(report, /Weights read on `\d{4}-\d{2}-\d{2}`/);
    assert.match(report, /## Costliest individual runs/);
    assert.match(report, /`agent-c`/);
});

test("without --tree the whole report is exactly this text", () =>
{
    // Weights of the test's own, so neither a new price nor a new read date changes the text.
    const weights =
    {
        readOn: "2030-01-01",
        bucket: { output: 1, cacheWrite: 0.2, cacheWriteHour: 0.4 },
        model: { default: { factor: 1, cacheRead: 0.01 } },
    };
    const fixture = buildFixture();
    const withHourWrite = (usageBlock, hourWrite) => ({ ...usageBlock, cache_creation: { ephemeral_1h_input_tokens: hourWrite } });

    // The sums of buildFixture, with part of the cache write living one hour and a model for agent-c alone.
    writeJsonLines(path.join(fixture.root, "sess.jsonl"),
    [
        { type: "assistant", message: { usage: withHourWrite(usage(100, 1000, 10), 10) } },
        { type: "assistant", message: { usage: usage(50, 500, 5) } },
    ]);
    writeJsonLines(path.join(fixture.root, "sess", "subagents", "agent-c.jsonl"),
        [{ type: "assistant", message: { model: "claude-opus-5-6", usage: withHourWrite(usage(300, 3000, 30), 20) } }]);

    const measurement = measurer.measureSession(fixture.root, fixture.sessionId, { weights });

    assert.strictEqual(measurer.formatReport(measurement, fixture.sessionId),
        [
            "# Token spend — session sess",
            "",
            "Measured from transcripts (`type == \"assistant\"`), not from notification figures.",
            "",
            "**OET** — output-equivalent tokens — is the derived quantity proportional to cost;",
            "the three raw sums beside it are the measured facts. Weights read on `2030-01-01`.",
            "",
            "| Tier | output | cache-read | cache-write | OET |",
            "|---|---:|---:|---:|---:|",
            "| main thread | 150 | 1,500 | 15 | 170 |",
            "| 4 subagents | 525 | 5,250 | 53 | 592 |",
            "| **total** | 675 | 6,750 | 68 | 762 |",
            "",
            "Of the cache-write total, 30 live one hour, at a higher rate; 10 of those are the main thread's.",
            "",
            "## By agent type",
            "",
            "| Type | n | output | cache-read | cache-write | OET |",
            "|---|---:|---:|---:|---:|---:|",
            "| `developer` | 1 | 300 | 3,000 | 30 | 340 |",
            "| `Explore` | 2 | 220 | 2,200 | 22 | 246 |",
            "| `unknown` | 1 | 5 | 50 | 1 | 6 |",
            "",
            "## Costliest individual runs",
            "",
            "| Agent | Type | model | output | cache-read | cache-write | OET |",
            "|---|---|---|---:|---:|---:|---:|",
            "| `agent-c` | `developer` | claude-opus-5-6 | 300 | 3,000 | 30 | 340 |",
            "| `agent-a` | `Explore` | unknown | 200 | 2,000 | 20 | 224 |",
            "| `agent-b` | `Explore` | unknown | 20 | 200 | 2 | 22 |",
            "| `agent-d` | `unknown` | unknown | 5 | 50 | 1 | 6 |",
            "",
        ].join("\n"));
});

test("readAgentMeta returns what the metadata says, and survives a missing file", () =>
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-"));
    const metaPath = path.join(root, "agent-x.meta.json");

    fileSystem.writeFileSync(metaPath, JSON.stringify(
        { agentType: "developer", model: "claude-sonnet-4-5", description: "Task 1", parentAgentId: "b", spawnDepth: 2 }), "utf8");

    assert.deepStrictEqual(measurer.readAgentMeta(metaPath),
        { type: "developer", model: "claude-sonnet-4-5", description: "Task 1", parentAgentId: "b", spawnDepth: 2 });
    assert.deepStrictEqual(measurer.readAgentMeta(path.join(root, "absent.meta.json")),
        { type: "unknown", model: null, description: "", parentAgentId: null, spawnDepth: null });
});

test("a response split across content blocks is counted once in the session report", () =>
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-split-"));
    const sessionId = "sess";

    writeJsonLines(path.join(root, sessionId + ".jsonl"), [{ type: "assistant", message: { id: "msg_m", usage: usage(1, 10, 1) } }]);

    const subagentsDirectory = path.join(root, sessionId, "subagents");

    // One API response, three records — each repeating the same usage block.
    writeJsonLines(path.join(subagentsDirectory, "agent-a.jsonl"),
    [
        { type: "assistant", message: { id: "msg_a", model: "claude-opus-5", usage: usage(2, 500, 40) } },
        { type: "assistant", message: { id: "msg_a", model: "claude-opus-5", usage: usage(2, 500, 40) } },
        { type: "assistant", message: { id: "msg_a", model: "claude-opus-5", usage: usage(97, 500, 40) } },
    ]);

    fileSystem.writeFileSync(path.join(subagentsDirectory, "agent-a.meta.json"),
        JSON.stringify({ agentType: "Explore", model: "claude-opus-5" }), "utf8");

    const measurement = measurer.measureSession(root, sessionId);
    const explore = measurement.subagents.find((entry) => entry.type === "Explore");

    assert.strictEqual(explore.usage.output, 97);
    assert.strictEqual(explore.usage.cacheRead, 500);
    assert.strictEqual(explore.usage.cacheWrite, 40);
});

test("the main thread is deduplicated too, and assistantRecords still counts raw records", () =>
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-main-"));
    const sessionId = "sess";

    writeJsonLines(path.join(root, sessionId + ".jsonl"),
    [
        { type: "assistant", message: { id: "msg_a", usage: usage(4, 100, 10) } },
        { type: "assistant", message: { id: "msg_a", usage: usage(60, 100, 10) } },
    ]);

    fileSystem.mkdirSync(path.join(root, sessionId, "subagents"), { recursive: true });

    const measurement = measurer.measureSession(root, sessionId);

    assert.strictEqual(measurement.main.output, 60);
    assert.strictEqual(measurement.main.cacheRead, 100);
    assert.strictEqual(measurement.main.assistantRecords, 2);
});

function writeAgent(fixture, name, start, output, metadata, answeringModel = "claude-opus-5-6")
{
    const subagentsDirectory = path.join(fixture.root, fixture.sessionId, "subagents");

    writeJsonLines(path.join(subagentsDirectory, "agent-" + name + ".jsonl"),
        [{ type: "assistant", timestamp: start, message: { model: answeringModel, usage: usage(output, 0, 0) } }]);

    if (metadata !== null)
    {
        const content = typeof metadata === "string" ? metadata : JSON.stringify(metadata);
        fileSystem.writeFileSync(path.join(subagentsDirectory, "agent-" + name + ".meta.json"), content, "utf8");
    }
}

function buildTreeFixture(mainModel = "claude-opus-5-6")
{
    const fixture = { root: fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-tree-")), sessionId: "sess" };

    writeJsonLines(path.join(fixture.root, "sess.jsonl"),
        [{ type: "assistant", message: { model: mainModel, usage: usage(1000, 0, 0) } }]);

    return fixture;
}

function treeOf(fixture)
{
    const measurement = measurer.measureSession(fixture.root, fixture.sessionId);
    const report = measurer.formatReport(measurement, fixture.sessionId, { tree: true });

    return { measurement, report, lines: report.split("```")[1].trim().split("\n") };
}

test("--tree nests every agent under its parent, siblings in start order, with own and branch OET", () =>
{
    const fixture = buildTreeFixture();

    // Names sort against the start order, so a tree in file order fails.
    writeAgent(fixture, "a", "2030-01-01T00:00:09.000Z", 5, { agentType: "tester", description: "Check", spawnDepth: 1 });
    writeAgent(fixture, "z", "2030-01-01T00:00:01.000Z", 300, { agentType: "leader", description: "Build", spawnDepth: 1 });
    writeAgent(fixture, "b", "2030-01-01T00:00:05.000Z", 20, { agentType: "Explore", description: "Second", parentAgentId: "z", spawnDepth: 2 });
    writeAgent(fixture, "y", "2030-01-01T00:00:02.000Z", 40, { agentType: "developer", description: "First\n one", parentAgentId: "z", spawnDepth: 2 });
    writeAgent(fixture, "c", "2030-01-01T00:00:03.000Z", 7, { agentType: "Explore", description: "Deep", parentAgentId: "y", spawnDepth: 3 });

    assert.deepStrictEqual(treeOf(fixture).lines,
    [
        "main thread · claude-opus-5-6 · OET 1,000 · branch 1,372",
        "├── leader — Build · claude-opus-5-6 · OET 300 · branch 367",
        "│   ├── developer — First one · claude-opus-5-6 · OET 40 · branch 47",
        "│   │   └── Explore — Deep · claude-opus-5-6 · OET 7 · branch 7",
        "│   └── Explore — Second · claude-opus-5-6 · OET 20 · branch 20",
        "└── tester — Check · claude-opus-5-6 · OET 5 · branch 5",
    ]);
});

test("--tree shows an agent of unknown parent under the main thread, marked, with its own branch", () =>
{
    const fixture = buildTreeFixture();

    writeAgent(fixture, "missing", "2030-01-01T00:00:01.000Z", 1, null);
    writeAgent(fixture, "damaged", "2030-01-01T00:00:02.000Z", 2, "{\"agentType\":");
    writeAgent(fixture, "null", "2030-01-01T00:00:03.000Z", 4, "null");
    writeAgent(fixture, "wrongtypes", "2030-01-01T00:00:04.000Z", 8, { agentType: "x", description: 7, parentAgentId: 7, spawnDepth: "1" });
    writeAgent(fixture, "orphan", "2030-01-01T00:00:05.000Z", 16, { agentType: "x", description: "Orphan", parentAgentId: "gone", spawnDepth: 2 });
    writeAgent(fixture, "child", "2030-01-01T00:00:06.000Z", 32, { agentType: "x", description: "Child", parentAgentId: "orphan", spawnDepth: 3 });
    writeAgent(fixture, "deep", "2030-01-01T00:00:07.000Z", 64, { agentType: "x", description: "Deep", spawnDepth: 2 });

    assert.deepStrictEqual(treeOf(fixture).lines,
    [
        "main thread · claude-opus-5-6 · OET 1,000 · branch 1,127",
        "├── unknown — no description · claude-opus-5-6 · OET 1 · branch 1 · [parent unknown]",
        "├── unknown — no description · claude-opus-5-6 · OET 2 · branch 2 · [parent unknown]",
        "├── unknown — no description · claude-opus-5-6 · OET 4 · branch 4 · [parent unknown]",
        "├── x — no description · claude-opus-5-6 · OET 8 · branch 8 · [parent unknown]",
        "├── x — Orphan · claude-opus-5-6 · OET 16 · branch 48 · [parent unknown]",
        "│   └── x — Child · claude-opus-5-6 · OET 32 · branch 32",
        "└── x — Deep · claude-opus-5-6 · OET 64 · branch 64 · [parent unknown]",
    ]);
});

test("--tree loses no agent to metadata that makes agents each other's ancestors", () =>
{
    const fixture = buildTreeFixture();

    writeAgent(fixture, "self", "2030-01-01T00:00:01.000Z", 1, { agentType: "self", description: "d", parentAgentId: "self", spawnDepth: 2 });
    writeAgent(fixture, "one", "2030-01-01T00:00:02.000Z", 2, { agentType: "one", description: "d", parentAgentId: "two", spawnDepth: 2 });
    writeAgent(fixture, "two", "2030-01-01T00:00:03.000Z", 4, { agentType: "two", description: "d", parentAgentId: "one", spawnDepth: 2 });
    writeAgent(fixture, "below", "2030-01-01T00:00:04.000Z", 8, { agentType: "below", description: "d", parentAgentId: "one", spawnDepth: 3 });

    assert.deepStrictEqual(treeOf(fixture).lines,
    [
        "main thread · claude-opus-5-6 · OET 1,000 · branch 1,015",
        "├── self — d · claude-opus-5-6 · OET 1 · branch 1 · [parent unknown]",
        "├── one — d · claude-opus-5-6 · OET 2 · branch 10 · [parent unknown]",
        "│   └── below — d · claude-opus-5-6 · OET 8 · branch 8",
        "└── two — d · claude-opus-5-6 · OET 4 · branch 4 · [parent unknown]",
    ]);
});

test("--tree nests an agent whose id is the word null like any other", () =>
{
    const fixture = buildTreeFixture();

    writeAgent(fixture, "top", "2030-01-01T00:00:01.000Z", 1, { agentType: "top", description: "d", spawnDepth: 1 });
    writeAgent(fixture, "null", "2030-01-01T00:00:02.000Z", 2, { agentType: "middle", description: "d", parentAgentId: "top", spawnDepth: 2 });
    writeAgent(fixture, "child", "2030-01-01T00:00:03.000Z", 4, { agentType: "child", description: "d", parentAgentId: "null", spawnDepth: 3 });

    assert.deepStrictEqual(treeOf(fixture).lines,
    [
        "main thread · claude-opus-5-6 · OET 1,000 · branch 1,007",
        "└── top — d · claude-opus-5-6 · OET 1 · branch 7",
        "    └── middle — d · claude-opus-5-6 · OET 2 · branch 6",
        "        └── child — d · claude-opus-5-6 · OET 4 · branch 4",
    ]);
});

test("--tree prints no control character from a description", () =>
{
    const fixture = buildTreeFixture();
    const description = "Red\u001b[31m alert\u0007 and\u009b2J clear";

    writeAgent(fixture, "a", "2030-01-01T00:00:01.000Z", 1, { agentType: "x", description, spawnDepth: 1 });

    const agentLine = treeOf(fixture).lines[1];

    assert.doesNotMatch(agentLine, /\p{Cc}/u);
    assert.strictEqual(agentLine, "└── x — Red [31m alert and 2J clear · claude-opus-5-6 · OET 1 · branch 1");
});

test("--tree prints no text-direction character from a description", () =>
{
    const fixture = buildTreeFixture();

    writeAgent(fixture, "a", "2030-01-01T00:00:01.000Z", 1, { agentType: "x", description: "before\u202Eafter\u2066 end", spawnDepth: 1 });

    assert.strictEqual(treeOf(fixture).lines[1], "└── x — before after end · claude-opus-5-6 · OET 1 · branch 1");
});

test("--tree keeps every node on one line without control characters, whatever the type and the models hold", () =>
{
    const fixture = buildTreeFixture("claude-opus-5-6\u001b[1m\nmain");
    const metadata = { agentType: "x\u001b[31m\ntype", description: "d", spawnDepth: 1 };

    writeAgent(fixture, "a", "2030-01-01T00:00:01.000Z", 1, metadata, "claude-opus-5-6\u001b[2J\nagent");
    writeAgent(fixture, "b", "2030-01-01T00:00:02.000Z", 2, { agentType: "y", description: " \u0007\n", spawnDepth: 1 });

    const { lines } = treeOf(fixture);

    assert.doesNotMatch(lines.join(""), /\p{Cc}/u);
    assert.deepStrictEqual(lines,
    [
        "main thread · claude-opus-5-6 [1m main · OET 1,000 · branch 1,003",
        "├── x [31m type — d · claude-opus-5-6 [2J agent · OET 1 · branch 1",
        "└── y — no description · claude-opus-5-6 · OET 2 · branch 2",
    ]);
});

test("--tree names the model that answered, not the main thread's or the requested one", () =>
{
    const fixture = buildTreeFixture();
    const metadata = { agentType: "x", description: "d", model: "claude-haiku-4-5", spawnDepth: 1 };

    writeAgent(fixture, "a", "2030-01-01T00:00:01.000Z", 100, metadata, "claude-sonnet-5-6");

    assert.strictEqual(treeOf(fixture).lines[1], "└── x — d · claude-sonnet-5-6 · OET 50 · branch 50");
});

test("--tree puts an agent without a start last, and settles equal starts by identifier", () =>
{
    const fixture = buildTreeFixture();
    const metadata = (agentType) => ({ agentType, description: "d", spawnDepth: 1 });

    writeAgent(fixture, "a", undefined, 1, metadata("no-start"));
    writeAgent(fixture, "b", "not a time", 1, metadata("bad-start"));
    writeAgent(fixture, "d", "2030-01-01T00:00:01.000Z", 1, metadata("tie-second"));
    writeAgent(fixture, "c", "2030-01-01T00:00:01.000Z", 1, metadata("tie-first"));

    assert.deepStrictEqual(treeOf(fixture).lines.slice(1).map((line) => line.split(" ")[1]),
        ["tie-first", "tie-second", "no-start", "bad-start"]);
});

test("the main thread's OET and its branches add up to the total of the first table", () =>
{
    const { measurement } = treeOf(buildFixture());
    const tree = measurer.buildDispatchTree(measurement);
    const branches = tree.children.reduce((sum, child) => sum + child.branchOet, 0);

    assert.strictEqual(measurement.mainOet + branches, measurement.totals.oet);
    assert.strictEqual(tree.branchOet, measurement.totals.oet);
});

test("--tree only appends to the report, and a session without subagents still draws its main thread", () =>
{
    const fixture = buildFixture();
    const { measurement, report } = treeOf(fixture);
    const plainReport = measurer.formatReport(measurement, fixture.sessionId);

    assert.ok(!plainReport.includes("Dispatch tree"));
    assert.ok(report.startsWith(plainReport));
    assert.match(report, /^main thread · unknown · OET /m);
    assert.match(report, /── developer — no description · unknown · OET /);

    assert.deepStrictEqual(treeOf(buildTreeFixture()).lines, ["main thread · claude-opus-5-6 · OET 1,000 · branch 1,000"]);
});

test("the command line draws the tree with --tree and not without it", () =>
{
    const fixture = buildFixture();
    const scriptPath = path.join(__dirname, "measure-token-spend.js");
    const run = (...flags) => childProcess.execFileSync(process.execPath,
        [scriptPath, "--dir", fixture.root, "--session", fixture.sessionId, ...flags], { encoding: "utf8" });

    assert.ok(!run().includes("## Dispatch tree"));
    assert.match(run("--tree"), /## Dispatch tree/);
});
