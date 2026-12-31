#!/usr/bin/env node
//
// mcp-http-stub — the end-to-end harness's stand-ins for the remote MCP servers the
// marketplace's plugins talk to, over Streamable HTTP on 127.0.0.1:
//
//   POST /ado/mcp?state=<file>&log=<file>   Microsoft's remote Azure DevOps server: the work-item
//                                           tools of its surface under the same names, a small item
//                                           store, and every tools/call appended to the log
//   POST /terylon/mcp                       Terylon's /mcp: it answers initialize and lists nothing
//   POST /archive/mcp?state=<file>&log=<file>[&mode=failing]
//                                           an archive server: put, list and get over
//                                           { documents: [{ project, task, kind, version, content }] };
//                                           failing, it connects and every call is an error
//
// It refuses a tools/call without `orgName`, as the remote server does: the server is addressed at
// its root, so a recipe that stops passing the organisation turns the harness red instead of reaching
// some default. It holds no credential and talks to nothing. Once listening it writes its port to the
// file named by its one argument, as git-http-server.js does.
//
// State: the `state` file, JSON { nextId, items: { "<id>": { fields, formats, parent, children } } }.
//
"use strict";

const fileSystem = require("fs");
const http = require("http");

// The fields every created item gets unless the create names them.
const DEFAULT_STATE = "New";

// A multiline field that may carry a per-field format.
const MULTILINE_FIELDS = ["System.Description", "Microsoft.VSTS.Common.AcceptanceCriteria", "Microsoft.VSTS.TCM.ReproSteps"];

// The request being answered: its organisation, and the scenario's state and log files.
let organisation = "";
let statePath = "";
let logPath = "";
let archiveFails = false;

function readState()
{
    return JSON.parse(fileSystem.readFileSync(statePath, "utf8"));
}

function writeState(state)
{
    fileSystem.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

function record(name, argumentsObject)
{
    if (logPath !== "")
    {
        fileSystem.appendFileSync(logPath, JSON.stringify({ tool: name, arguments: argumentsObject }) + "\n");
    }
}

function itemUrl(project, id)
{
    return `https://dev.azure.com/${organisation}/${project}/_workitems/edit/${id}`;
}

// The response shape of wit_work_item(action="get"): fields, multilineFieldsFormat, relations.
function present(state, id, withRelations)
{
    const item = state.items[String(id)];

    if (item === undefined)
    {
        return null;
    }

    const project = (item.fields["System.TeamProject"] || "Fixture");
    const result =
    {
        id: Number(id),
        rev: item.rev || 1,
        fields: { ...item.fields },
        multilineFieldsFormat: { ...item.formats },
        _links: { html: { href: itemUrl(project, id) } },
        url: itemUrl(project, id),
    };

    if (item.parent !== undefined && item.parent !== null)
    {
        result.fields["System.Parent"] = item.parent;
    }

    if (withRelations)
    {
        result.relations = [];

        if (item.parent !== undefined && item.parent !== null)
        {
            result.relations.push({ rel: "System.LinkTypes.Hierarchy-Reverse", url: `https://dev.azure.com/${organisation}/_apis/wit/workItems/${item.parent}`, attributes: { name: "Parent" } });
        }

        for (const child of item.children || [])
        {
            result.relations.push({ rel: "System.LinkTypes.Hierarchy-Forward", url: `https://dev.azure.com/${organisation}/_apis/wit/workItems/${child}`, attributes: { name: "Child" } });
        }

        for (const attachmentUrl of item.attachments || [])
        {
            const attachment = state.attachments[attachmentUrl];

            result.relations.push({ rel: "AttachedFile", url: attachmentUrl, attributes: { name: attachment.fileName, comment: attachment.comment } });
        }
    }

    return result;
}

function link(state, childId, parentId)
{
    const child = state.items[String(childId)];
    const parent = state.items[String(parentId)];

    if (child === undefined || parent === undefined)
    {
        throw new Error(`TF401232: Work item ${child === undefined ? childId : parentId} does not exist, or you do not have permissions to read it.`);
    }

    child.parent = Number(parentId);
    parent.children = parent.children || [];

    if (!parent.children.includes(Number(childId)))
    {
        parent.children.push(Number(childId));
    }
}

function create(state, workItemType, fields, project)
{
    const id = state.nextId++;
    const item = { fields: { "System.WorkItemType": workItemType, "System.State": DEFAULT_STATE, "System.TeamProject": project || "Fixture" }, formats: {}, children: [] };

    for (const field of fields || [])
    {
        item.fields[field.name] = field.value;

        if (MULTILINE_FIELDS.includes(field.name))
        {
            item.formats[field.name] = String(field.format || "html").toLowerCase();
        }
    }

    state.items[String(id)] = item;
    return id;
}

function applyPatch(state, id, operations)
{
    const item = state.items[String(id)];

    if (item === undefined)
    {
        throw new Error(`TF401232: Work item ${id} does not exist, or you do not have permissions to read it.`);
    }

    for (const operation of operations || [])
    {
        const fieldMatch = String(operation.path || "").match(/^\/fields\/(.+)$/);
        const formatMatch = String(operation.path || "").match(/^\/multilineFieldsFormat\/(.+)$/);

        if (fieldMatch !== null)
        {
            item.fields[fieldMatch[1]] = operation.value;

            if (operation.format !== undefined && MULTILINE_FIELDS.includes(fieldMatch[1]))
            {
                item.formats[fieldMatch[1]] = String(operation.format).toLowerCase();
            }
        }
        else if (formatMatch !== null)
        {
            item.formats[formatMatch[1]] = String(operation.value).toLowerCase();
        }
    }

    item.rev = (item.rev || 1) + 1;
}

// The typed parameters of the remote server's surface, as far as the marketplace's recipes use them. A model
// reads these schemas; untyped, it passes arrays as JSON strings, which the real server's validation
// would refuse. So they are typed, and a value of the wrong type is refused here the same way.
const FIELD = { type: "object", properties: { name: { type: "string" }, value: {}, format: { type: "string" } }, required: ["name", "value"] };
const PATCH = { type: "object", properties: { op: { type: "string" }, path: { type: "string" }, value: {}, id: { type: "number" }, format: { type: "string" } }, required: ["path"] };
const LINK = { type: "object", properties: { id: { type: "number" }, linkToId: { type: "number" }, type: { type: "string" }, comment: { type: "string" } }, required: ["id", "linkToId", "type"] };
const CHILD = { type: "object", properties: { title: { type: "string" }, description: { type: "string" }, format: { type: "string" }, areaPath: { type: "string" }, iterationPath: { type: "string" } }, required: ["title"] };

const PARAMETERS =
{
    wit_work_item: { orgName: { type: "string" }, id: { type: "number" }, ids: { type: "array", items: { type: "number" } }, workItemId: { type: "number" }, project: { type: "string" }, expand: { type: "string" }, fields: { type: "array", items: { type: "string" } }, top: { type: "number" }, skip: { type: "number" } },
    wit_work_item_write: { orgName: { type: "string" }, project: { type: "string" }, workItemType: { type: "string" }, fields: { type: "array", items: FIELD }, id: { type: "number" }, updates: { type: "array", items: PATCH }, batchUpdates: { type: "array", items: PATCH }, parentId: { type: "number" }, items: { type: "array", items: CHILD } },
    wit_work_item_link_write: { orgName: { type: "string" }, project: { type: "string" }, projectId: { type: "string" }, repositoryId: { type: "string" }, pullRequestId: { type: "number" }, workItemId: { type: "number" }, updates: { type: "array", items: LINK } },
    wit_work_item_comment_write: { orgName: { type: "string" }, project: { type: "string" }, workItemId: { type: "number" }, commentId: { type: "number" }, text: { type: "string" }, format: { type: "string" } },
    repo_repository: { orgName: { type: "string" }, project: { type: "string" }, repositoryNameOrId: { type: "string" } },
    wit_work_item_attachment_upload: { orgName: { type: "string" }, project: { type: "string" }, fileName: { type: "string" }, contentBase64: { type: "string" } },
    wit_work_item_attachment_link: { orgName: { type: "string" }, project: { type: "string" }, workItemId: { type: "number" }, attachmentUrl: { type: "string" }, comment: { type: "string" } },
};

// The attachment tools are the remote surface's two without an `action`: one parameter more and the real
// server refuses the call, so the stub does too.
const BASE64_PATTERN = /^[A-Za-z0-9+/\s]*={0,2}\s*$/;

// Refuses what typed validation refuses: an array passed as a string, a number passed as text.
// A numeric string is accepted for a number, as the real server's coercion does.
function validate(name, input)
{
    for (const [key, schema] of Object.entries(PARAMETERS[name] || {}))
    {
        const value = input[key];

        if (value === undefined)
        {
            continue;
        }

        if (schema.type === "array" && !Array.isArray(value))
        {
            return `MCP error -32602: Invalid arguments for tool ${name}: ${key}: Expected array, received ${typeof value}`;
        }

        if (schema.type === "number" && Number.isNaN(Number(value)))
        {
            return `MCP error -32602: Invalid arguments for tool ${name}: ${key}: Expected number, received ${typeof value}`;
        }
    }

    return null;
}

// Every tool takes an `action` and `orgName`; the per-action parameters follow the remote surface.
const TOOLS =
{
    wit_work_item:
    {
        description: "Read work items. Actions: get (id, expand?, fields?), get_batch (ids, fields), list_comments (workItemId).",
        actions: ["get", "get_batch", "list_comments", "list_revisions"],
        handle(state, input)
        {
            if (input.action === "get")
            {
                const item = present(state, input.id, true);

                if (item === null)
                {
                    throw new Error(`TF401232: Work item ${input.id} does not exist, or you do not have permissions to read it.`);
                }

                return item;
            }

            if (input.action === "get_batch")
            {
                const items = (input.ids || []).map((id) => present(state, id, false));

                return items.includes(null) ? null : items;
            }

            if (input.action === "list_comments")
            {
                return { totalCount: 0, comments: [] };
            }

            return { revisions: [] };
        },
    },
    wit_work_item_write:
    {
        description: "Write work items. Actions: create (workItemType, fields: [{name, value, format?}], project), update (id, updates: [{op, path, value}]), update_batch (batchUpdates: [{id, op, path, value, format?}]), add_child (parentId, workItemType, items: [{title, description, format, areaPath?, iterationPath?}]).",
        actions: ["create", "update", "update_batch", "add_child"],
        handle(state, input)
        {
            if (input.action === "create")
            {
                const id = create(state, input.workItemType, input.fields, input.project);

                return present(state, id, false);
            }

            if (input.action === "update")
            {
                applyPatch(state, input.id, input.updates);

                return present(state, input.id, false);
            }

            if (input.action === "update_batch")
            {
                for (const update of input.batchUpdates || [])
                {
                    applyPatch(state, update.id, [update]);
                }

                return { count: (input.batchUpdates || []).length };
            }

            const created = (input.items || []).map((child) =>
            {
                const fields =
                [
                    { name: "System.Title", value: child.title },
                    { name: "System.Description", value: child.description, format: child.format },
                ];

                if (child.areaPath !== undefined)
                {
                    fields.push({ name: "System.AreaPath", value: child.areaPath });
                }

                if (child.iterationPath !== undefined)
                {
                    fields.push({ name: "System.IterationPath", value: child.iterationPath });
                }

                const id = create(state, input.workItemType, fields, input.project);

                link(state, id, input.parentId);
                return present(state, id, false);
            });

            return created;
        },
    },
    wit_work_item_link_write:
    {
        description: "Link work items. Actions: link (updates: [{id, linkToId, type}]), unlink, link_to_pull_request, add_artifact_link.",
        actions: ["link", "unlink", "link_to_pull_request", "add_artifact_link"],
        handle(state, input)
        {
            if (input.action !== "link")
            {
                throw new Error(`the stub implements link only, not ${input.action}`);
            }

            for (const update of input.updates || [])
            {
                if (update.type !== "parent")
                {
                    throw new Error(`the stub links type "parent" only, not "${update.type}"`);
                }

                link(state, update.id, update.linkToId);
            }

            return (input.updates || []).map((update) => present(state, update.id, true));
        },
    },
    wit_work_item_comment_write:
    {
        description: "Write work-item comments. Actions: add (workItemId, text, format?), update (workItemId, commentId, text).",
        actions: ["add", "update"],
        handle(state, input)
        {
            return { id: 1, workItemId: input.workItemId, text: input.text };
        },
    },
    repo_repository:
    {
        description: "Read repositories. Actions: get (repositoryNameOrId, project), list (project).",
        actions: ["get", "list"],
        handle(state, input)
        {
            return { id: "00000000-0000-0000-0000-000000000001", name: input.repositoryNameOrId || "widgets", project: { name: input.project || "Fixture" } };
        },
    },
    wit_work_item_attachment_upload:
    {
        description: "Upload file content to the work item attachment store. This does not attach the file to a work item: pass the returned attachmentUrl to wit_work_item_attachment_link. Takes project, fileName (a name, not a path) and contentBase64 (standard Base64, no data URI prefix).",
        handle(state, input)
        {
            if (input.action !== undefined)
            {
                throw new Error("MCP error -32602: Invalid arguments for tool wit_work_item_attachment_upload: Unrecognized key: \"action\"");
            }

            if (typeof input.fileName !== "string" || /[\\/]/.test(input.fileName))
            {
                throw new Error("MCP error -32602: fileName must be a file name only, not a path");
            }

            if (typeof input.contentBase64 !== "string" || input.contentBase64.startsWith("data:") || !BASE64_PATTERN.test(input.contentBase64))
            {
                throw new Error("MCP error -32602: contentBase64 must be standard Base64, without a data URI prefix");
            }

            state.attachments = state.attachments || {};
            state.nextAttachment = (state.nextAttachment || 0) + 1;

            const attachmentId = `00000000-0000-0000-0000-${String(state.nextAttachment).padStart(12, "0")}`;
            const attachmentUrl = `https://dev.azure.com/${organisation}/_apis/wit/attachments/${attachmentId}?fileName=${encodeURIComponent(input.fileName)}`;

            state.attachments[attachmentUrl] = { fileName: input.fileName, content: Buffer.from(input.contentBase64, "base64").toString("utf8") };

            return { id: attachmentId, attachmentUrl };
        },
    },
    wit_work_item_attachment_link:
    {
        description: "Link an attachment uploaded by wit_work_item_attachment_upload to a work item, as an AttachedFile relation. Takes project, workItemId, attachmentUrl and an optional comment.",
        handle(state, input)
        {
            if (input.action !== undefined)
            {
                throw new Error("MCP error -32602: Invalid arguments for tool wit_work_item_attachment_link: Unrecognized key: \"action\"");
            }

            const item = state.items[String(input.workItemId)];
            const attachment = (state.attachments || {})[input.attachmentUrl];

            if (item === undefined)
            {
                throw new Error(`TF401232: Work item ${input.workItemId} does not exist, or you do not have permissions to read it.`);
            }

            if (attachment === undefined)
            {
                throw new Error("TF401019: the attachment URL names no uploaded attachment");
            }

            attachment.comment = input.comment;
            item.attachments = item.attachments || [];
            item.attachments.push(input.attachmentUrl);

            return { id: Number(input.workItemId), relations: [{ rel: "AttachedFile", url: input.attachmentUrl }] };
        },
    },
};

function listTools()
{
    return Object.entries(TOOLS).map(([name, tool]) => (
    {
        name,
        description: tool.description,
        inputSchema: tool.actions === undefined
            ? { type: "object", properties: { ...(PARAMETERS[name] || {}) }, additionalProperties: false }
            : {
                type: "object",
                properties: { action: { type: "string", enum: tool.actions }, ...(PARAMETERS[name] || {}) },
                required: ["action"],
                additionalProperties: true,
            },
    }));
}

function callTool(name, input)
{
    record(name, input);

    const tool = TOOLS[name];

    if (tool === undefined)
    {
        return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
    }

    if (typeof (input || {}).orgName !== "string" || input.orgName.trim() === "")
    {
        return { isError: true, content: [{ type: "text", text: "MCP error -32602: orgName is required: the server is addressed at its root, so every call names its organisation" }] };
    }

    organisation = input.orgName;

    const invalid = validate(name, input || {});

    if (invalid !== null)
    {
        return { isError: true, content: [{ type: "text", text: invalid }] };
    }

    const state = readState();

    try
    {
        const result = tool.handle(state, input || {});

        writeState(state);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
    catch (error)
    {
        return { isError: true, content: [{ type: "text", text: error.message }] };
    }
}

// One JSON-RPC message to the Azure DevOps stand-in, or null for a notification.
function answerAdo(message)
{
    if (message.id === undefined)
    {
        return null;
    }

    if (message.method === "initialize")
    {
        return { jsonrpc: "2.0", id: message.id, result: { protocolVersion: (message.params && message.params.protocolVersion) || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "Azure DevOps MCP Server (e2e stub)", version: "remote" } } };
    }

    if (message.method === "tools/list")
    {
        return { jsonrpc: "2.0", id: message.id, result: { tools: listTools() } };
    }

    if (message.method === "tools/call")
    {
        return { jsonrpc: "2.0", id: message.id, result: callTool(message.params.name, message.params.arguments) };
    }

    if (message.method === "ping")
    {
        return { jsonrpc: "2.0", id: message.id, result: {} };
    }

    return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } };
}

// Terylon's /mcp, as far as an install needs it: it connects, and offers nothing.
function answerTerylon(message)
{
    if (message.id === undefined)
    {
        return null;
    }

    if (message.method === "initialize")
    {
        return { jsonrpc: "2.0", id: message.id, result: { protocolVersion: (message.params && message.params.protocolVersion) || "2025-06-18", capabilities: { tools: {}, prompts: {} }, serverInfo: { name: "terylon (e2e stub)", version: "0" } } };
    }

    if (message.method === "tools/list")
    {
        return { jsonrpc: "2.0", id: message.id, result: { tools: [] } };
    }

    if (message.method === "prompts/list")
    {
        return { jsonrpc: "2.0", id: message.id, result: { prompts: [] } };
    }

    return { jsonrpc: "2.0", id: message.id, result: {} };
}

const DOCUMENT_KINDS = Object.freeze(["specification", "design", "plan", "verification", "review"]);
const PLACE = { project: { type: "string", description: "The project, usually the repository's slug (lowercase a-z, 0-9, '.', '_', '-')." }, task: { type: "string", description: "The task in the project, such as 'issue-14' (lowercase a-z, 0-9, '.', '_', '-')." } };
const KIND = { type: "string", description: `One of: ${DOCUMENT_KINDS.join(", ")}.` };
const PLACE_NAME = /^[a-z0-9_-](?:[a-z0-9._-]*[a-z0-9_-])?$/;

const ARCHIVE_TOOLS =
[
    {
        name: "put",
        description: "Stores a task's document, Markdown text, under project, task and kind. The same place again is a new version and every earlier one stays; a text the latest version has already stores nothing, and the answer says so.",
        inputSchema: { type: "object", properties: { ...PLACE, kind: KIND, content: { type: "string", description: "The whole document, in Markdown." } }, required: ["project", "task", "kind", "content"], additionalProperties: false },
    },
    {
        name: "list",
        description: "A project's documents, each with its latest version. Never their text: read that with 'get'.",
        inputSchema: { type: "object", properties: PLACE, required: ["project"], additionalProperties: false },
    },
    {
        name: "get",
        description: "The latest version of a document.",
        inputSchema: { type: "object", properties: { ...PLACE, kind: KIND }, required: ["project", "task", "kind"], additionalProperties: false },
    },
];

function latestDocument(state, place)
{
    return state.documents
        .filter((document) => document.project === place.project && document.task === place.task && document.kind === place.kind)
        .sort((left, right) => right.version - left.version)[0];
}

function callArchive(name, input)
{
    const state = readState();

    if (name === "list")
    {
        const inProject = state.documents.filter((document) => document.project === input.project && (input.task === undefined || document.task === input.task));

        return inProject.filter((document) => latestDocument(state, document) === document).map(({ content, ...place }) => ({ ...place, length: content.length }));
    }

    const latest = latestDocument(state, input);

    if (name === "get")
    {
        return latest || "There is no such document.";
    }

    if (!DOCUMENT_KINDS.includes(input.kind) || !PLACE_NAME.test(input.project) || !PLACE_NAME.test(input.task))
    {
        throw new Error(`The kinds are ${DOCUMENT_KINDS.join(", ")}; a name is made of a-z, 0-9, '.', '_' and '-', with no dot at either end.`);
    }

    if (latest !== undefined && latest.content === input.content)
    {
        return { stored: false, version: latest.version, message: "The latest version has this text already." };
    }

    const version = latest === undefined ? 1 : latest.version + 1;

    state.documents.push({ project: input.project, task: input.task, kind: input.kind, version, content: input.content });
    writeState(state);

    return { stored: true, version };
}

// One JSON-RPC message to the archive stand-in, or null for a notification.
function answerArchive(message)
{
    if (message.id === undefined)
    {
        return null;
    }

    if (message.method === "initialize")
    {
        return { jsonrpc: "2.0", id: message.id, result: { protocolVersion: (message.params && message.params.protocolVersion) || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "document store (e2e stub)", version: "0" } } };
    }

    if (message.method === "tools/list")
    {
        return { jsonrpc: "2.0", id: message.id, result: { tools: ARCHIVE_TOOLS } };
    }

    if (message.method !== "tools/call")
    {
        return { jsonrpc: "2.0", id: message.id, result: {} };
    }

    record(message.params.name, message.params.arguments);

    try
    {
        if (archiveFails)
        {
            throw new Error("The server did not answer: its database is not reachable.");
        }

        return { jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: JSON.stringify(callArchive(message.params.name, message.params.arguments || {}), null, 2) }] } };
    }
    catch (error)
    {
        return { jsonrpc: "2.0", id: message.id, result: { isError: true, content: [{ type: "text", text: error.message }] } };
    }
}

// Which stand-in answers which path.
const ANSWERS = Object.freeze({ "/ado/mcp": answerAdo, "/terylon/mcp": answerTerylon, "/archive/mcp": answerArchive });

const server = http.createServer((request, response) =>
{
    const address = new URL(request.url, "http://127.0.0.1");
    const answer = ANSWERS[address.pathname];

    if (answer === undefined)
    {
        response.writeHead(404).end();
        return;
    }

    if (request.method !== "POST")
    {
        response.writeHead(405, { Allow: "POST" }).end();
        return;
    }

    let body = "";

    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () =>
    {
        statePath = address.searchParams.get("state") || "";
        logPath = address.searchParams.get("log") || "";
        archiveFails = address.searchParams.get("mode") === "failing";

        let message;

        try
        {
            message = JSON.parse(body);
        }
        catch
        {
            response.writeHead(400).end();
            return;
        }

        const messages = Array.isArray(message) ? message : [message];
        const answers = messages.map(answer).filter((reply) => reply !== null);

        if (answers.length === 0)
        {
            response.writeHead(202).end();
            return;
        }

        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(Array.isArray(message) ? answers : answers[0]));
    });
});

server.listen(0, "127.0.0.1", () =>
{
    fileSystem.writeFileSync(process.argv[2], String(server.address().port));
});
