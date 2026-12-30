"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fileSystem = require("fs");
const path = require("path");
const operatingSystem = require("os");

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
        measurer.parseArguments(["--project", "p", "--session", "s", "--out", "o", "--dir", "d", "--top", "3"]),
        { directory: "d", project: "p", session: "s", outputPath: "o", topRuns: 3 });

    // A flag given as the last token must resolve to null, not undefined (the crash guard).
    assert.deepStrictEqual(
        measurer.parseArguments(["--project"]),
        { directory: null, project: null, session: null, outputPath: null, topRuns: 10 });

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

test("readAgentMeta returns both the type and the model, and survives a missing file", () =>
{
    const root = fileSystem.mkdtempSync(path.join(operatingSystem.tmpdir(), "token-spend-"));
    const metaPath = path.join(root, "agent-x.meta.json");

    fileSystem.writeFileSync(metaPath, JSON.stringify({ agentType: "developer", model: "claude-sonnet-4-5" }), "utf8");

    assert.deepStrictEqual(measurer.readAgentMeta(metaPath), { type: "developer", model: "claude-sonnet-4-5" });
    assert.deepStrictEqual(measurer.readAgentMeta(path.join(root, "absent.meta.json")), { type: "unknown", model: null });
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
