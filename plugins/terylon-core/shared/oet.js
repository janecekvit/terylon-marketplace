#!/usr/bin/env node
"use strict";

// Output-equivalent tokens (OET) — one derived quantity proportional to what a run costs,
// so a spend decision is not taken on the smallest of the three buckets.
//
//     OET = modelFactor x (output + cacheWriteWeight x cacheWrite + cacheReadWeight x cacheRead)
//
// modelFactor and cacheReadWeight are the model's own; cacheWriteWeight is the same for every model.
// The weights live in weights.json beside this file, as ratios rather than prices. Both the
// measure-token-spend skill and the SubagentStop hook load them from here, so a single edit
// re-weights every consumer at once.

const fileSystem = require("fs");
const path = require("path");

const WEIGHTS_PATH = path.join(__dirname, "weights.json");

// Model identifiers arrive as full strings ("claude-opus-5-6[1m]", "claude-sonnet-4-5-20250929").
// The family and a version of one or two short numbers are what the table keys on; a date behind
// them is longer and never read as a version.
const MODEL_PATTERN = /(fable|mythos|opus|sonnet|haiku)((?:-\d{1,2}(?!\d)){0,2})/i;

// Used when weights.json is missing or unparseable: the shipped file's buckets and its default row, so
// a broken read degrades to the unit rather than to zero, which would report every run as free.
const FALLBACK_WEIGHTS =
{
    readOn: "unknown",
    bucket: { output: 1.0, cacheWrite: 0.25, cacheRead: 0.02 },
    model: { default: { factor: 1.0, cacheRead: 0.02 } },
};

function loadWeights(weightsPath)
{
    const resolvedPath = weightsPath || WEIGHTS_PATH;

    try
    {
        const parsed = JSON.parse(fileSystem.readFileSync(resolvedPath, "utf8"));

        if (!parsed || !parsed.bucket || !parsed.model)
        {
            return FALLBACK_WEIGHTS;
        }

        return parsed;
    }
    catch
    {
        // An unreadable weight table must not stop a measurement; the documented defaults apply
        // and the report says "unknown" where it would otherwise print the read date.
        return FALLBACK_WEIGHTS;
    }
}

// The row of the model table an identifier takes: its own version, else its family, else the default.
function modelWeights(modelIdentifier, weights)
{
    const table = (weights || FALLBACK_WEIGHTS).model;
    const fallback = table.default || FALLBACK_WEIGHTS.model.default;
    const matched = typeof modelIdentifier === "string" ? MODEL_PATTERN.exec(modelIdentifier) : null;

    if (matched === null)
    {
        return fallback;
    }

    const family = matched[1].toLowerCase();

    return table[family + matched[2]] || table[family] || fallback;
}

function outputEquivalentTokens(usage, modelIdentifier, weights)
{
    const resolved = weights || loadWeights();
    const bucket = resolved.bucket;
    const model = modelWeights(modelIdentifier, resolved);
    const cacheReadWeight = typeof model.cacheRead === "number" ? model.cacheRead : bucket.cacheRead;

    const weighted = (usage.output || 0) * bucket.output
        + (usage.cacheWrite || 0) * bucket.cacheWrite
        + (usage.cacheRead || 0) * cacheReadWeight;

    return Math.round(weighted * model.factor);
}

module.exports =
{
    WEIGHTS_PATH,
    FALLBACK_WEIGHTS,
    loadWeights,
    modelWeights,
    outputEquivalentTokens,
};
