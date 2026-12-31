# Azure DevOps MCP — canonical reference

Single source of truth for all Azure DevOps (ADO) MCP mechanics used across the Terylon plugins. This document is the heavy reference behind the `forge-ops` engine skill, the **Azure DevOps body of the `terylon-forge` port**; its sibling is `terylon-github:forge-ops`, the same catalog over the `gh` CLI. Two bodies, one contract: where they disagree about what an operation means, the port's declaration decides and one of them is wrong. The transport callers (`review-pr`, `address-pr-comments`, `write-pr-description` and the `pr-reviewer` agent, all in `terylon-forge`; `create-user-story`, `create-feature` in `terylon-product`; `develop` in `terylon-dev`) delegate their ADO recipes here and issue their own tool calls following these recipes.

---

## 1. Overview & scope

`forge-ops` owns **all mechanical ADO operations**: URL/ID parsing, `repositoryId` resolution, PR and work-item metadata fetches, local diff construction, thread/comment listing and posting, and the ADO posting conventions (field encodings, `threadContext` anchoring, markdown rendering).

It does **NOT** own any judgment or generation. The following always stay in the calling skill:

- **Footer / version resolution** — the caller stamps its own footer from its own `plugin.json` (see §14).
- **Eligibility *decisions*** — `forge-ops` returns raw flags; the caller decides draft policy, ownership gating, and the prior-run BLOCK / ASK / PROCEED branch (see §12).
- **Thread classification** — mechanical vs inline-text vs conceptual is caller-owned.
- **Review diff dot-choice** — the `code-review` engine (in `terylon-git`, loaded by name) builds its own `A...B` diff, not here (see §11).
- **All generation / judgment** — confidence scoring, description authoring, user-story and feature drafting.

This file is the single source of truth; when a recipe changes, it changes here and nowhere else.

---

## 2. MCP server prerequisites & tool namespace

All ADO calls use tools from the `ado` MCP server: **Microsoft's remote Azure DevOps MCP server at `https://mcp.dev.azure.com`, over OAuth as the owner**. It is registered at the user scope by this plugin's `connect` skill from `ADO_MCP_CLIENT_ID` and `ADO_MCP_TENANT_ID`, and signed in once in `/mcp`; `shared/ado-server.js` says why it is not shipped in a `.mcp.json`. No plugin declares this one as a dependency: the consumer enables it.

**Tool namespace:** `mcp__ado__<tool>` (e.g. `mcp__ado__repo_pull_request` with `action="get"`) — a user-scope server named `ado`. This is the form you call and the form each calling skill's `allowed-tools` names.

**Every call carries `orgName`**, the bare organisation name — from the URL being worked on, else `ADO_ORGANIZATION` (§9). The server is addressed at its **root**: `https://mcp.dev.azure.com/<org>` fails sign-in with AADSTS9010010, its resource not matching the `.default` scope, so the organisation cannot live in the address and lives in the call. A call without `orgName` is refused.

**Write from the live tool list, not from memory.** The remote server is Microsoft's and moves without a release here. `/mcp` → `ado` lists the tools; the schemas the recipes below follow were read from the live server on 2026-10-11.

---

## 3. Tool catalog — the remote server's surface

The remote server has **action-based tools**: one tool per resource, an `action` parameter selecting the operation, and every one taking **`orgName`**. Call them as `mcp__ado__*`.

**Four mistakes reject the whole call**, and all four come from writing one from memory:

| Mistake | Consequence |
|---|---|
| `orgName` is missing | the call is refused: the server has no organisation of its own |
| a parameter the schema does not list | every schema is `additionalProperties: false`, so one unknown parameter rejects the entire call |
| `projectName` for the project | the parameter is **`project`**; `projectName` is an unknown one |
| a tool named for one operation, such as `repo_update_pull_request` | it does not resolve; the operation is an `action` of a tool in the tables below |

### Reads

| Tool | Actions | Key parameters |
|---|---|---|
| `repo_repository` | `get`, `list` | `repositoryNameOrId`, `project` |
| `repo_pull_request` | `get`, `list`, `list_by_commits`, `get_changes`, `list_policy_evaluations` | `pullRequestId`, `repositoryId`, `project`, `includeWorkItemRefs?`, `includeChangedFiles?`, `status?`, `sourceRefName?`, `createdByMe?`, `iAmReviewer?`, `reviewStatus?` |
| `repo_pull_request_thread` | `list`, `list_comments` | `repositoryId`, `pullRequestId` (**both required**), `project`, `threadId` (for `list_comments`), `status?` |
| `wit_work_item` | `get`, `get_batch`, `list_comments`, `my`, `list_revisions`, `list_for_iteration`, `get_type` | see the per-action parameter table below |
| `wit_query` | `get`, `get_results`, `search`, `list` | `project`, `top?` — a WIQL query is `wit_query_by_wiql`, offered to MCP Insiders only |
| `search_workitem` | — (no action) | `searchText` (**required**), `project?`, `top?` |

**There is no identity lookup on the remote server.** `update_reviewers` takes an email address as a reviewer id, which is what `resolve-identity` hands on.

### Writes

| Tool | Actions | Key parameters |
|---|---|---|
| `repo_pull_request_write` | `create`, `update`, `update_reviewers`, `vote` | `repositoryId`, `project`, `sourceRefName`, `targetRefName`, `title`, `description` (**≤4000**), `workItems?`, `isDraft?`, `autoComplete?`, `mergeStrategy?`, `reviewerIds?`, `reviewerAction?` |
| `repo_pull_request_thread_write` | `create`, `reply`, `update`, `update_status` | `repositoryId`, `pullRequestId` (**both required**), `content`, `threadId`, `filePath?`, `rightFileStartLine?`, `rightFileEndLine?`, `status?` |
| `wit_work_item_write` | `create`, `update`, `update_batch`, `add_child` | `workItemType`, `fields[]`, `id`, `updates[]`, `parentId`, `items[]` |
| `wit_work_item_comment_write` | `add`, `update` | `workItemId`, `text`, `commentId` (for `update`), `format?` |
| `wit_work_item_link_write` | `link`, `unlink`, `link_to_pull_request`, `add_artifact_link` | `updates[]`, `projectId` / `repositoryId` (**GUIDs**), `pullRequestId`, `workItemId` |
| `wit_work_item_attachment_upload` | — (no action) | `project`, `fileName` (a name, not a path), `contentBase64` (standard Base64, **≤ 20 MB decoded**) |
| `wit_work_item_attachment_link` | — (no action) | `project`, `workItemId`, `attachmentUrl` (from the upload), `comment?` |

### `wit_work_item` — the parameter name changes per action

This one is a genuine trap: the work item's id is called something different depending on what you are doing with it.

| Action | Id parameter | Other |
|---|---|---|
| `get` | `id` | `expand` **or** `fields` — never both |
| `get_batch` | `ids[]` | `fields[]` |
| `list_comments` | `workItemId` | `top?` |
| `my` | — | `project` (**required**), `type?` (`assignedtome`), `includeCompleted?`, `top?` |
| `list_revisions` | `workItemId` | `expand?`, `skip?`, `top?` |

### Responses omit what they just did

Several writes return a trimmed object that does not contain the field the call set. Measured: `repo_pull_request(action="get", includeWorkItemRefs=true)` returned **no `workItemRefs` key at all** on a PR that demonstrably had a linked work item, and the `update` response strips `autoCompleteSetBy` and `completionOptions`.

**Never report an outcome from the response that produced it.** Read the state back — and for work-item links, read it from the *work item* (`wit_work_item(action="get", expand="Relations")`), which is where the relation actually lives.

### Batch reads are all-or-nothing

`wit_work_item(action="get_batch")` returns `null` for the **entire batch** when a single id is unknown, so a batch of untrusted ids tells you nothing about the good ones. Validate untrusted candidates one call at a time. A `null` also conflates not-found, deleted and no-permission — report "could not be resolved", never "does not exist".

---

## 4. Operation catalog

One subsection per operation: its IN/OUT contract, the tool(s) it uses, and which skills consume it. Full mechanics (recipes, JSON shapes, gotchas) are in the cited sections below. **Every call below also carries `orgName`** (§2); the recipes leave it out of each argument list rather than repeat it thirty times.

### `parse-pr-url`

- **In:** PR URL string. **Out:** `org`, `project`, `repoName`, `prId`.
- **Tools:** none (string parsing). **Consumers:** review-pr, address-pr-comments, write-pr-description, pr-reviewer.
- **Recipe:** §9 (bash + PowerShell).

### `parse-item-url`

- **In:** WI URL string or bare number. **Out:** `org`, `project`, `WI_ID`.
- **Tools:** none. **Consumers:** create-user-story, create-feature.
- **Recipe:** §9. Bare number → use directly; `org` / `project` come from the resolution order in *Resolving org / project without a URL* (§9) — `ADO_ORGANIZATION` for the org, `ADO_PROJECT` or the git remote for the project.

### `resolve-repo-id`

- **In:** `repoName` (or GUID) + `project`. **Out:** `repositoryId` (`id` GUID).
- **Tools:** `repo_repository(action="get")`. **Consumers:** review-pr, address-pr-comments, write-pr-description, pr-reviewer.
- **Invariant:** resolve once per repo per run; cache (§5).

### `fetch-pr-metadata`

- **In:** `prId`, `repositoryId`, `project`. **Out:** the whole PR object — `status`, `isDraft`, `createdBy`, `sourceRefName`, `targetRefName`, `lastMergeSourceCommit`, `description`, **`mergeStatus`**, **`autoCompleteSetBy`** and **`completionOptions`**. The last three are what `set-auto-merge`'s gate reads and what it echoes back; an output list omitting them leaves that gate with nothing to test.
- **Tools:** `repo_pull_request(action="get")`. **Consumers:** review-pr, address-pr-comments, write-pr-description, pr-reviewer.

### `eligibility-check`

- **In:** PR metadata. **Out:** the **normalised verdict** below, plus the raw flags it was derived from.

**The normalised verdict is what a transport reads. It never reads the raw fields.** Azure DevOps words `status` its own way (`Completed`) and GitHub has no `status` key at all, so a transport comparing against `"completed"` matches nothing on either side and passes everything — the gate then fails **open**, which is how a run posts to a pull request somebody already merged.

| Normalised | Type | Derived here from |
|---|---|---|
| `isOpen` | boolean | `status == "Active"`. `Completed` and `Abandoned` are both not-open |
| `isDraft` | boolean | `isDraft` |
| `author` | string | `createdBy.uniqueName` — email-shaped |
| `sourceBranch` | string | `sourceRefName`, stripped of `refs/heads/` |
| `targetBranch` | string | `targetRefName`, stripped of `refs/heads/` |
| `headSha` | string | `lastMergeSourceCommit.commitId` — the commit the diff's `$HEAD` must be |
| `isMergeable` | boolean | `mergeStatus == "Succeeded"` |
| `autoMergeAlreadySet` | boolean | `autoCompleteSetBy` present |

**These are words, capitalised**: `"Active"`, `"Completed"`, `"Abandoned"`, `"Succeeded"` (measured 2026-12-31 on the live server; the REST API behind it numbers them).

**The two branch keys are stripped here, once.** The other body reports the same two keys with nothing to strip.

- **Tools:** `repo_pull_request(action="get")`. **Consumers:** review-pr, address-pr-comments, write-pr-description, pr-reviewer.
- **Decisions stay skill-side** (§12). Two-phase: phase-1 before read, phase-2 re-check before write.

### `detect-prior-run`

- **In:** PR threads or WI comments. **Out:** boolean (prior Claude post present).
- **Tools:** `repo_pull_request_thread(action="list")` (PR) / `wit_work_item(action="get")` (WI). **Consumers:** review-pr, address-pr-comments, create-user-story, pr-reviewer.
- **Sentinel:** version-less `Generated with [Claude Code]` (§13).

### `list-threads`

- **In:** `prId`, `repositoryId`, `project`. **Out:** the **normalised thread shape** below. The raw form is `[{ id, status, comments: [{ id, content, author, … }] }]` and stays here.

**Both bodies return this shape, key for key**, or a transport cannot be written once against them:

| Key | Meaning | From, here |
|---|---|---|
| `threadId` | opaque handle for replies and status changes | `id` |
| `isResolved` | boolean | `status` in `{Fixed, Closed, ByDesign}` |
| `isSystem` | boolean — generated, not written by a person | `status == "Unknown"`: the list carries no `commentType`, and the generated threads read `Unknown` (measured 2026-12-31, on two pull requests) |
| `anchor` | `null` for PR-wide, else `{ path, startLine, endLine }` **inclusive** | `threadContext`, with `rightFileEnd.line - 1` as `endLine` |
| `comments[]` | `{ commentId, body, author }` | `{ id, content, author.uniqueName }` |

The `- 1` is load-bearing: this side stores the end one past the last covered line, and reporting it raw makes every consumer edit one line too many.

- **Tools:** `repo_pull_request_thread(action="list")`. **Consumers:** review-pr, address-pr-comments, pr-reviewer.
- Classification/filtering stay skill-side.

### `list-thread-comments`

- **In:** `prId`, `repositoryId`, `project`, `threadId`. **Out:** comments in that thread.
- **Tools:** `repo_pull_request_thread(action="list_comments")`. **Consumers:** address-pr-comments.

### `post-pr-thread`

- **In:** comment body, `status`, optional file path and line span. **Out:** created thread.
- **Tools:** `repo_pull_request_thread_write(action="create")`. **Consumers:** review-pr, pr-reviewer.
- **Merged op:** inline and PR-wide are one call, keyed on `filePath` presence (§7, §8).

### `reply-to-thread`

- **In:** `threadId`, reply `content`. **Out:** created reply.
- **Tools:** `repo_pull_request_thread_write(action="reply")`. **Consumers:** address-pr-comments.
- Does **not** change thread status.

### `update-thread-status`

- **In:** `threadId`, `status`. **Out:** updated thread.
- **Tools:** `repo_pull_request_thread_write(action="update_status")`. **Consumers:** *(none today — exposed for completeness)*.
- **Policy-guarded — never auto-resolve to `Fixed`** (§6).

### `update-pr-description`

- **In:** `prId`, `repositoryId`, `project`, full `description` string (**≤4000 chars**). **Out:** updated PR.
- **Tools:** `repo_pull_request_write(action="update")`. **Consumers:** write-pr-description.
- Overwrites the whole `description` field; the Claude-region locate-or-append logic stays skill-side.
- **`description` is capped at 4000 characters** and the cap counts the *whole* field, not just the region you are writing. Over the limit the call fails validation before reaching ADO (`too_big`), so nothing is written — the failure is safe but the work is wasted. Measure before calling, and remember that a locate-or-append write carries any content that was already there.

### Work-item keys — the authoring contract

`fetch-work-item`, `create-work-item` and `update-work-item` speak these keys, **key for key with the GitHub body**, so an authoring skill is written once against them. A skill never names a field reference; it names a key, and this table says where the key lives here. A row marked *not carried* is a **declared difference**: the caller states it before writing rather than dropping the value silently.

| Key | Meaning | Here | Carried |
|---|---|---|---|
| `type` | the item's kind, in the port's vocabulary: `user-story`, `feature`, `epic` | `System.WorkItemType` — `User Story`, `Feature`, `Epic` | yes |
| `title` | plain text | `System.Title` | yes |
| `description` | markdown, everything but the criteria and the footer | `System.Description`, written `Markdown` | yes |
| `acceptanceCriteria` | a markdown `- [ ]` list with no heading; absent when the item has none | `Microsoft.VSTS.Common.AcceptanceCriteria`, written `Markdown` | yes |
| `footer` | the caller's finished footer line — **composed by the caller, only placed here** | appended last to `System.Description` | yes |
| `parent` | id of the parent item, or `null` | `System.Parent` on a fetch; set only by `link-work-item-parent` | yes |
| `children` | `[{ id, title, description }]` | the `System.LinkTypes.Hierarchy-Forward` relations, each fetched | yes |
| `isClosed` | boolean | `System.State` is `Closed`, `Removed` or `Done` | yes |
| `url` | the item's web URL | `_links.html.href` | yes |
| `planning` | where the item sits in the team's plan; opaque to the caller, which copies it from a parent's fetch into a child's create | `System.AreaPath` and `System.IterationPath` | yes |
| `estimate` | a number | `Microsoft.VSTS.Scheduling.StoryPoints` | yes |
| `priority` | a number | `Microsoft.VSTS.Common.Priority` | yes |
| `tags` | a list of strings | `System.Tags`, `; `-joined | yes |

**The encoding is this body's business, not the caller's.** Every multiline key is written `Markdown` here, and a caller never passes a format: it hands over markdown and gets markdown rendered.

### `fetch-work-item`

- **In:** `WI_ID`, `project`, `expand`. **Out:** the work-item keys above, plus the raw fields + relations they were read from.
- **Tools:** `wit_work_item(action="get")` with `expand="relations"`, then one `get` per child for `children`. **Consumers:** create-user-story, create-feature.
- Use `expand="relations"`; HTML fields pass as-is (§10), and `description` / `acceptanceCriteria` are reported with the encoding `multilineFieldsFormat` names, because an inherited HTML field is not markdown and must not be parsed as such.
- **Gotcha — `multilineFieldsFormat` is empty under a `fields` filter.** The response reports which multiline fields are markdown in a `multilineFieldsFormat` object, and **that object comes back `{}` whenever the call passes an explicit `fields` list**, even for fields it asked for. It is populated under `expand`. Measured on a work item whose description and acceptance criteria are both markdown: the filtered fetch reported `{}` and the `expand` fetch reported both as `markdown`. **A check that confirms the format must use `expand`** — the filtered form fails it every time, and fails it in the direction that looks like a real defect.

### `item-comments-read`

- **In:** `WI_ID`, `project`. **Out:** `{ totalCount, comments: [{ id, text, createdBy }] }`.
- **Tools:** `wit_work_item(action="list_comments")`. **Consumers:** update-work-item-checklist.
- Doubles as the WI `detect-prior-run` source (grep `comments[].text`).

### `item-comment-post`

- **In:** `WI_ID`, `project`, `text` (already includes the caller's footer). **Out:** `{ id }`.
- **Tools:** `wit_work_item_comment_write(action="add")`, and `(action="update")` for the idempotent re-run. **Consumers:** update-work-item-checklist.
- **Update form:** pass the existing `commentId` with `action="update"`. A re-run **updates** its previous comment rather than posting a second; both bodies must offer this or the idempotence the callers rely on has no call behind it.
- Plain text; print the returned `id`.

### `build-pr-diff`

- **In:** PR refs + `lastMergeSourceCommit`. **Out:** local `git diff` text.
- **Tools:** none (git). **Consumers:** review-pr, write-pr-description, pr-reviewer.
- **TWO flag profiles — see §11.** Never `git diff HEAD`.

### `create-work-item`

- **In:** `project` (resolved per *Resolving org / project without a URL* (§9) when not taken from a URL) and the work-item keys `type`, `title`, `description`, `footer`, and when given `acceptanceCriteria`, `planning`, `estimate`, `priority`, `tags`. **Out:** the new item's `id` and `url`.
- **Tool:** `wit_work_item_write(action="create")`. **Consumers:** create-user-story, create-feature.
- **Recipe:** `workItemType` from `type`; `fields: [{name, value, format?}]` mapped through the key table — `System.Title`; `System.Description` = `description` + a blank line + `footer`, with **`format: "Markdown"`**; `Microsoft.VSTS.Common.AcceptanceCriteria` with **`format: "Markdown"`** when `acceptanceCriteria` is present; `System.AreaPath` and `System.IterationPath` from `planning`; `Microsoft.VSTS.Scheduling.StoryPoints`, `Microsoft.VSTS.Common.Priority`, `System.Tags` from `estimate`, `priority`, `tags`.
- **Gotcha (parent):** sets *field values* only — it CANNOT set the parent relation. Link the parent in a separate step (`link-work-item-parent`).
- **Gotcha (checkboxes):** `- [ ]` renders as an interactive checkbox **only when the field is written with `format: "Markdown"`**. ADO defaults every multiline field to HTML, where the same line is a plain bullet or a literal `[ ]`. Pass `format: "Markdown"` for **each** multiline field independently — `System.Description` and `Microsoft.VSTS.Common.AcceptanceCriteria` do not inherit from one another, and setting only the first leaves a story whose description renders and whose criteria do not.

### `link-work-item-parent`

- **In:** `child`, `parent` — two item ids, the same two keys on both bodies. **Out:** linked work item.
- **Tool:** `wit_work_item_link_write(action="link")`. **Consumers:** create-user-story, create-feature.
- **Recipe:** `updates: [{ id: <child>, linkToId: <parent>, type: "parent" }]` — `id` is the work item being updated (the new story); `linkToId` is the Feature; `type: "parent"` makes the story a child of the Feature.
- **Verify by reading the parent back** — `fetch-work-item` on `parent` lists `child` among its `children`. The link response is trimmed (§3) and is not evidence.
- **Alternative (one call, limited fields):** `wit_work_item_write(action="add_child")(parentId, workItemType, items:[{title, description, format, areaPath?, iterationPath?}])` creates AND links a child in one call — but supports only title/description/format/area/iteration, NOT StoryPoints/Priority/Tags. Use create-work-item + link-work-item-parent when any extra metadata is needed.

### `update-work-item`

- **In:** `id` and any of the work-item keys `title`, `description`, `acceptanceCriteria`, `footer`; each given key replaces what the item holds. **Out:** updated work item. The JSON-Patch below is how this body writes them — a caller passes keys, never patch paths.
- **Tool:** `wit_work_item_write(action="update")` — or `action="update_batch"` with `batchUpdates: [{ id, op, path, value, format }]`. **Consumers:** create-feature, update-work-item-checklist.
- **The two update forms are not equivalent, and only one can state a format.** `update_batch` accepts a per-op **`format`**; the single `update` does not. So rewriting a markdown multiline field — acceptance criteria, a description — goes through `update_batch` **even for one item**, or the write lands in whatever encoding the field already carries, and Markdown sent to an HTML field renders as literal `#` and `-` characters. Measured: `update_batch` with `format: "Markdown"` on a single-element array round-tripped the criteria with `multilineFieldsFormat` still `markdown`.
- **Recipe:** patch existing fields — `op: "replace"` (or the schema default `add`, which ADO upserts), `path: "/fields/<FieldRef>"` (e.g. `/fields/System.Title`, `/fields/System.Description`), `value: "<new value>"`.

- **Converting an existing field to Markdown.** The encoding lives at its own patch path, so an update *can* switch it — patch the format and the content in the same call, format first:

  ```
  wit_work_item_write(action="update")(
    id: <WI_ID>,
    updates: [
      { op: "add", path: "/multilineFieldsFormat/System.Description", value: "Markdown" },
      { op: "add", path: "/fields/System.Description",                value: "<markdown body>" }
    ]
  )
  ```

  Verified on a real Feature: `multilineFieldsFormat["System.Description"]` flips from `html` to `markdown` and the body renders as Markdown thereafter. This is the repair path for a work item created as HTML — recreating it is not necessary.

- **Every multiline field this repo writes should be Markdown.** HTML costs the interactive `- [ ]` checkbox, needs hand-written `<p>` / `<ul><li>` tags, and renders tables and code spans worse. Create with `format: "Markdown"`; if you inherit an HTML field, convert it with the patch above rather than writing HTML into it.

- **Gotcha (angle brackets are eaten on update).** ADO sanitises anything that looks like an HTML tag, and the two calls differ in how:

  | Call | `feat/<slug>` arrives as |
  |---|---|
  | `wit_work_item_write(action="create")` | `feat/&lt;slug&gt;` — escaped, renders correctly |
  | `wit_work_item_write(action="update")` | `feat/` — **the tag is silently dropped** |

  Nothing in the response signals it, so the loss is only visible by reading the stored value back.

  When updating, write placeholders in a form that is not tag-shaped — `feat/` plus a description in prose, `{slug}`, or `feat/SLUG`. Reserve `<…>` for content you create in one call and never patch.

- **Acceptance criteria belong in `Microsoft.VSTS.Common.AcceptanceCriteria`.** It is the field named for them and the one a reader looks at. Set its `format` to `"Markdown"` as well — it defaults to HTML independently of `System.Description`, so a story can easily end up with a Markdown description and an HTML criteria field whose checkboxes are dead. Do not duplicate the list into the description: two copies drift, and nothing marks which is current.
- **Gotcha (blast radius):** title edits are higher blast-radius than description edits — the caller confirms a title change separately. The confirm-before-write decision and any footer stay caller-side (this engine never stamps a footer, §14).

### `attach-work-item-file`

- **In:** `project`, `id` (the work item), `fileName`, the file's local path, and a one-line `comment`. **Out:** the attachment's `url`, read back from the item.
- **Tools:** `wit_work_item_attachment_upload`, then `wit_work_item_attachment_link`, then `wit_work_item(action="get")` with `expand="relations"`. **Consumers:** create-feature.
- **Recipe:** encode the file as standard Base64 on one line (`base64 -w 0 <file>`; no `data:` prefix, never Base64URL) and upload it with `project`, `fileName`, `contentBase64`. The upload answers with an `attachmentUrl` and **attaches nothing**: link it with `project`, `workItemId: <id>`, `attachmentUrl`, `comment`, which adds an `AttachedFile` relation to the item.
- **Verify by reading the item back**: among its `relations`, one with `rel: "AttachedFile"` and `url` equal to the `attachmentUrl`. The link response is trimmed (§3) and is not evidence; a relation not found is reported **not attached**.
- **Gotcha (two calls, one effect):** an upload that is never linked leaves an orphan in the attachment store and nothing on the item. A refused link is reported as such, with the upload's URL, never as attached.
- **Gotcha (no replace):** a second run with the same `fileName` adds a second `AttachedFile` relation beside the first; the server offers no replace. The `comment` carries the date and the caller's version, so the newest is the one a reader takes. Removing an older relation is not part of this recipe.
- The tools take no `action` parameter, unlike the rest of the surface; an `action` is an unknown parameter and rejects the call (§3).

### `create-pull-request`

- **In:** `repositoryId`, `sourceRefName`, `targetRefName`, `title` (required); `project` (required when `repositoryId` is a name), `description?` (≤4000), `isDraft?`, `labels?`, `workItems?`. **Out:** new PR (`pullRequestId`).
- **Tool:** `repo_pull_request_write(action="create")`. **Consumers:** create-pr, develop (terylon-dev).
- **Recipe:** pass **full ref names** (`refs/heads/<branch>`) for `sourceRefName` / `targetRefName` — do NOT strip `refs/heads/` here (that stripping is only for diff building, §11). Resolve `repositoryId` once via `resolve-repo-id` (§5); pass `project` when `repositoryId` is a name. `description` is capped at 4000 chars — keep the generated PR body within the limit.
- **Associate work items:** `workItems` (space-separated WI IDs, e.g. `"101055 98792"`) links work items at creation — an alternative to a separate `link-work-item-to-pull-request` call. Draft/eligibility decisions and footer stay caller-side.

### `check-preconditions`

- **In:** nothing. **Out:** usable / not usable, with the reason.
- **Tools:** none (environment + git). **Consumers:** create-pr, and any transport before its first call.
- **Recipe:** `ADO_ORGANIZATION` must be set — there is no default (§9) — and it must equal the organisation in the repository's remote, or every call goes to an organisation the remote does not describe. Report the mismatch and stop; do not "correct" either side.
- **The `ado` server must be connected:** its `mcp__ado__*` tools are present in the session. When they are absent it is not registered or not signed in — say so and stop before the first call, as `resolve-forge` prescribes, and point at `check-access` and `connect`; the sign-in is the owner's, in `/mcp`.

### `list-pull-requests`

- **In:** `repositoryId`, `project`, optional `sourceRefName` (full `refs/heads/<branch>`), `status`.
- **Out:** one entry per matching pull request, each carrying the **same normalised `isOpen` / `isDraft` / `author`** that `eligibility-check` reports, derived the same way. **Tool:** `repo_pull_request(action="list")`. **Consumers:** create-pr.
- **Gotcha:** the `status` input takes `"Active"`, `"Completed"`, `"Abandoned"` or `"All"`; the response's own `status` word never leaves this file.

### `list-review-requests`

- **In:** `repositoryId` (§5). **Out:** `{ total, entries }` — the open pull requests of this repository that wait for the signed-in person's vote, oldest first. **Tool:** `repo_pull_request(action="list")`. **Consumers:** pick-next-task.

| Key | Meaning | From, here |
|---|---|---|
| `id` | the pull request's id | `pullRequestId` |
| `title` | plain text, written by its author | `title` |
| `url` | the web URL | `webUrl` |
| `author` | who opened it, in the form `eligibility-check` reports `author` | `createdBy.uniqueName` |
| `isAuthorBot` | boolean — an app opened it, not a person | always `false`: this forge does not mark one |
| `isDraft` | boolean | `isDraft` |
| `createdAt` | when it was opened | `creationDate` |

```
repo_pull_request(action="list", iAmReviewer=true, reviewStatus="pending", top=100)
→ keep the entries whose repositoryId is this repository's; total = how many stay
```

- **Leave out `project` and `repositoryId`.** Only the organisation-wide form takes `reviewStatus`, and only its entries carry `repositoryId`, `reviewers` and `webUrl` (measured 2026-12-31). A scoped list also returns the pull requests the person has already voted on.
- **Leave out the person's own pull requests** — this forge lets an author review their own. They are the ones `list-my-pull-requests` returns.
- **A request made to a group is not listed**: the server matches the person as an individual reviewer only.

### `list-my-pull-requests`

- **In:** `repositoryId`, `project`. **Out:** `{ total, entries }` — the signed-in person's own open pull requests in this repository, newest first, each with the states that decide whether it can be merged. **Tools:** `repo_pull_request(action="list" | "get" | "list_policy_evaluations")`, `repo_pull_request_thread(action="list")`. **Consumers:** pick-next-task.

| Key | Meaning | From, here |
|---|---|---|
| `id` | the pull request's id | `pullRequestId` |
| `title` | plain text | `title` |
| `url` | the web URL | `webUrl` |
| `isDraft` | boolean | `isDraft` |
| `hasConflicts` | boolean, or `null` when the forge has not computed it | `mergeStatus`: `Conflicts` is `true`, `Succeeded` is `false`, anything else is `null` |
| `checks` | `passing`, `failing`, `pending`, `none` or `unknown` | the policy evaluations of type `Build` and `Status`, by the table below |
| `review` | `approved`, `changes-requested`, `required` or `none` | `reviewers[].vote` and the reviewer policies, by the table below |
| `unresolvedThreads` | a count | the threads whose `status` is `Active` or `Pending` |
| `openChecklistItems` | a count of `- [ ]` boxes in the description | `description` |
| `isBlocked` | boolean, or `null` when unknown — a rule of the target branch refuses the merge | any blocking evaluation below that is not `Approved` |

```
repo_pull_request(action="list", createdByMe=true, top=100)          organisation-wide, as above; keep this repository's
    └── for each of the first 10:
        ├── repo_pull_request(action="get", …)                       mergeStatus, description, reviewers
        ├── repo_pull_request(action="list_policy_evaluations", …)   status and configuration of each policy
        └── repo_pull_request_thread(action="list", …)               the threads and their status
```

Read the evaluations whose `configuration.isBlocking` is true, and leave out `Require a merge strategy`, which the merge itself settles. The first row that matches decides:

| Key | Evaluations | Value |
|---|---|---|
| `checks` | a `Build` or `Status` is `Rejected` or `Broken` | `failing` |
| `checks` | a `Build` or `Status` is `Queued` or `Running` | `pending` |
| `checks` | there is one, and all are `Approved` | `passing` |
| `checks` | there is none | `none` |
| `review` | a reviewer's `vote` is `-10` or `-5` | `changes-requested` |
| `review` | `Minimum number of reviewers` or `Required reviewers` is not `Approved` | `required` |
| `review` | a reviewer's `vote` is `10` or `5` | `approved` |
| `review` | otherwise | `none` |

- **An entry past the tenth keeps only the keys the list itself gives**, and the caller says how many it did not read.
- **An evaluation list that fails is `unknown` and `null`, not `none` and `false`.** `null` and `unknown` are never a pass.
- **`mergeStatus` answers for the moment it was last computed.** A merge into the target since then does not refresh it.
- **Measured 2026-12-31, read-only:** the calls, `mergeStatus: "Succeeded"`, `vote: 10`, an empty evaluation list where the branch has no policy, and the type names of the reviewer, comment, work-item and merge-strategy policies. **From Microsoft's documentation, not measured:** `Conflicts`, the type names `Build`, `Status` and `Required reviewers`, and every evaluation status but `Approved`.

### `list-my-work-items`

- **In:** `project`. **Out:** `{ total, entries }` — the open work items assigned to the signed-in person, most recently changed first. **Tools:** `wit_work_item(action="my" | "get_batch")`, `repo_pull_request(action="list")`. **Consumers:** pick-next-task.
- **The items are the project's, not the repository's**: a work item belongs to a project here. A declared difference; the caller says so.

| Key | Meaning | From, here |
|---|---|---|
| `id` | the work item's id | `id` |
| `title` | plain text | `System.Title` |
| `url` | the web URL | `https://dev.azure.com/{org}/{project}/_workitems/edit/{id}` |
| `updatedAt` | when it last changed | `System.ChangedDate` |
| `openPullRequests` | the ids of the open pull requests linked to it, anybody's | the `Pull Request` relations, those still active |

```
1  wit_work_item(action="my", type="assignedtome", top=200)          ids only: `fields` comes back empty
2  wit_work_item(action="get_batch", ids=[…], fields=["System.Title", "System.State", "System.ChangedDate"])
       → leave out System.State "Removed"; sort by System.ChangedDate, newest first; total = how many stay
3  wit_work_item(action="get_batch", ids=[the first 10], expand="Relations")
       → the relations named "Pull Request"; the id is the last segment of their url, after %2f
4  repo_pull_request(action="list", project=…, status="Active", top=100)
       → keep the ids that are in this list
```

- **`my` leaves out the completed items and still returns the removed ones** (measured 2026-12-31: every one of 14 sampled ids was `Removed`), so step 2 is not optional. A process with its own state names marks a removed state with the category `Removed` in `get_type`.
- **A full page of 200 may hide open items behind removed ones.** When step 1 returns 200, the caller says the list is incomplete.

### `resolve-current-user`

- **In:** nothing. **Out:** the identity of whoever the run is acting as, in the same form `eligibility-check` reports `author`.
- **Recipe:** `git config user.email` — on this forge `createdBy.uniqueName` is email-shaped, so the two compare directly.
- **Why it is an operation:** the ownership gate needs "am I the author", and the answer is a platform question. Without it a transport reaches for a platform command of its own and crosses the port boundary to ask something the port should have answered.

### `resolve-identity`

- **In:** an email or display name. **Out:** the reviewer id `update_reviewers` takes. **Tool:** none — the remote server has no identity lookup. **Consumers:** create-pr.
- **Recipe:** an email passes as-is: `reviewerIds` takes email addresses. A display name is not resolvable here — ask for the email, never guess one.

### `add-reviewers`

- **In:** `orgName`, `repositoryId`, `pullRequestId`, `project`, `reviewerIds` (emails or ids), `reviewerAction: "add"`.
- **Out:** updated reviewers. **Tool:** `repo_pull_request_write(action="update_reviewers")`. **Consumers:** create-pr.
- **Gotcha:** the request body carries `{ id }` only, so every reviewer added here is **optional** — required comes from a branch policy. On read-back an optional reviewer **omits** `isRequired` rather than reporting `false`; never test for an explicit `false`.

### `set-auto-merge`

- **In:** `repositoryId`, `pullRequestId`, `project`, `autoComplete`, `mergeStrategy`, `deleteSourceBranch`, `transitionWorkItems`.
- **Out:** updated pull request. **Tool:** `repo_pull_request_write(action="update")`. **Consumers:** create-pr.
- **Gate before calling:** `status == "Active"`, `isDraft == false`, `mergeStatus == "Succeeded"`, `autoCompleteSetBy` absent.
- **Gotchas:** completion options are sent whole, so read and echo back what a human already chose; `transitionWorkItems` defaults to `true` and moves every linked item on the board; **never send `bypassReason`** — any non-empty string overrides branch policies. The response **strips** `autoCompleteSetBy` and `completionOptions`, so read the pull request back to confirm.

### `list-linked-items`

- **In:** `repositoryId`, `pullRequestId`, `project`. **Out:** the items already linked to the pull request.
- **Tool:** `repo_pull_request(action="get", includeWorkItemRefs=true)`, **read back from the work item** when it returns nothing.
- **Measured gotcha:** that call returned **no `workItemRefs` key at all** on a pull request that demonstrably had a linked work item. Never report "no links" from its absence — confirm against `wit_work_item(action="get", expand="Relations")`, which is where the relation actually lives.

### `link-work-item-to-pull-request`

- **In:** `projectId`, `repositoryId`, `pullRequestId`, `workItemId` (optional `pullRequestProjectId` for cross-project links). **Out:** linked work item.
- **Tool:** `wit_work_item_link_write(action="link_to_pull_request")`. **Consumers:** develop (terylon-dev).
- **Gotcha (GUIDs, not names):** `projectId` must be the **project GUID** (the tool rejects a project name) and `repositoryId` must be the **repo GUID**. Resolve both via `resolve-repo-id` (§5) — `repo_repository(action="get")` returns the repo object with its `project.id`. Most other ops accept a project *name*; this one does not.
- **Vs `link-work-item-parent`:** that op links a work item to a parent *work item* (`wit_work_item_link_write(action="link")`); this op links a work item to a *pull request* (an artifact link). Different tools, different purposes.

---

## 5. `repositoryId` resolution invariant

A PR URL gives you `repoName`, not the GUID `repositoryId` that every `repo_*` call needs. **Resolve `repositoryId` once per repo per run, before any other `repo_*` call, and cache it** for all subsequent calls in that run.

```
repo_repository(action="get")(repositoryNameOrId=<repoName>, project=<project>)
→ returns { id: "<uuid>", name: "...", ... }
```

`repo_repository(action="get")` accepts a name **or** a GUID. In a multi-repo run, cache one `repositoryId` per repo.

---

## 6. Field encodings & enums

- **System threads** — a read marks them with `status: "Unknown"` and carries no `commentType`. **Skip them.**
- **Thread `status`** — `Active`, `Fixed`, `WontFix`, `Closed`, `Pending`, `ByDesign`, `Unknown`: the words the server's own schema lists for a read filter and for a write.
  - **Skills create threads with `Active`.**
  - **NO-AUTO-RESOLVE prohibition (co-located here on purpose):** do **NOT** auto-resolve a thread to `Fixed`. Leave status changes for the reviewer or the user to decide. This applies to `update-thread-status` and to every skill that replies to threads.
- **Line offsets** — 1-based (both `line` and `offset`).
- **File sides** — `rightFileStart` / `rightFileEnd` anchor to the post-change (right) side; use these for added/modified lines. `leftFileStart` / `leftFileEnd` anchor to the pre-change (left) side; use them only for comments on deleted lines, and omit otherwise.

---

## 7. Request shapes

The server takes **flat parameters**, not the nested request bodies the REST API uses. The `comments[]` array and the `threadContext` object exist on the **read** side only (§8).

### Inline suggestion thread

`repo_pull_request_thread_write(action="create")`

| Parameter | Value |
|---|---|
| `repositoryId`, `pullRequestId` | both **required**, at the top level |
| `project` | required when `repositoryId` is a name |
| `filePath` | `/path/from/repo/root.cpp` — leading `/`, forward slashes, no leading dot |
| `rightFileStartLine` | `N` |
| `rightFileEndLine` | `N+1` for a single line; `M+1` for a span `N..M` — always **one past** the last line covered |
| `rightFileStartOffset`, `rightFileEndOffset` | `1` |
| `content` | the comment body, including the suggestion block and the footer |
| `status` | `Active` |

The content of a ` ```suggestion ` block replaces the covered lines, so its indentation must match the file exactly — tabs against tabs.

### PR-wide thread

The same call **without** `filePath` and without the `rightFile*` parameters. Their absence is what makes the thread PR-wide; there is no separate tool.

### Reply to a thread

`repo_pull_request_thread_write(action="reply")` with `threadId` and `content`. **There is no `parentCommentId`**: a reply attaches to the thread rather than to a comment within it.

### Update a thread's status

`repo_pull_request_thread_write(action="update_status")` with `threadId` and `status`. **Status is the only thing it can change.**

### Update a PR description

`repo_pull_request_write(action="update")` with `pullRequestId`, `repositoryId`, `project` and `description`.

**`description` is capped at 4000 characters and the schema rejects an over-length value outright** (`too_big`) — it does not truncate, and nothing is written. Measure the whole field, not the part you generated.

### Post a work-item comment

`wit_work_item_comment_write(action="add")` with `workItemId`, `text`, and `format: "Markdown"`.

### Create a work item

`wit_work_item_write(action="create")` with `workItemType` and **`fields` as an array of `{name, value, format?}`** — not an object keyed by field name. `format: "Markdown"` belongs on each large text field individually.

```
fields = [
  { name: "System.Title",       value: "<title>" },
  { name: "System.Description", value: "<markdown>", format: "Markdown" },
  { name: "Microsoft.VSTS.Common.AcceptanceCriteria", value: "<markdown>", format: "Markdown" }
]
```

It **cannot set the parent relation** — link it afterwards with `wit_work_item_link_write(action="link", updates=[{id, linkToId, type: "parent"}])`.

### Update a work item

`wit_work_item_write(action="update")` with `id` and **`updates` as JSON-Patch operations** — `[{op, path, value}]`, where `path` is `/fields/<ReferenceName>`.

---

## 8. `threadContext` anchoring (BOTH directions)

`filePath` starts with `/`, uses forward slashes, and has no leading dot (e.g. `/src/foo.cpp`, never `./src/foo.cpp` or `src\foo.cpp`).

**Write side (anchoring a new thread to a line).** The server takes these as **flat parameters** — `rightFileStartLine`, `rightFileEndLine`, `rightFileStartOffset`, `rightFileEndOffset` — not as the nested `threadContext` object a read returns:

- Single line `N` → `rightFileStartLine = N`, `rightFileEndLine = N+1`.
- Span `N..M` inclusive → `rightFileStartLine = N`, `rightFileEndLine = M+1`.

So the end line is always **one past** the last line you intend to cover.

(Verified against a live inline thread.)

**Read side (inverse — mapping an existing thread anchor back to file lines).** Reads return the nested `threadContext` object, so the two directions differ in shape: flat going out, nested coming back.

When you read a thread's `threadContext` to find which lines a comment covers (e.g. `address-pr-comments` locating the edited region), invert the write-side math: the actual last edited line is `rightFileEnd.line - 1` (NOT `rightFileEnd.line`). The covered range is therefore `rightFileStart.line .. rightFileEnd.line - 1`. The `- 1` is load-bearing — omitting it produces an off-by-one that edits or quotes one line too many.

**Suggestion-block indentation** must match the file exactly (tabs vs spaces). Azure DevOps shows whitespace churn in the diff preview if it differs, and an applied suggestion with the wrong indentation corrupts the line.

---

## 9. URL parsing

### Pull request URL

```
https://dev.azure.com/{org}/{project}/_git/{repoName}/pullrequest/{prId}
                       ^^^   ^^^^^^^         ^^^^^^^^             ^^^^
```

In bash:

```bash
url="https://dev.azure.com/contoso/Platform/_git/ExampleRepo/pullrequest/12345"
ORG=$(echo "$url"     | sed -E 's|.*dev\.azure\.com/([^/]+)/.*|\1|')
PROJECT=$(echo "$url" | sed -E 's|.*dev\.azure\.com/[^/]+/([^/]+)/.*|\1|')
REPO=$(echo "$url"    | sed -E 's|.*/_git/([^/]+)/.*|\1|')
PRID=$(echo "$url"    | sed -E 's|.*/pullrequest/([0-9]+).*|\1|')
```

In PowerShell:

```powershell
$url   = "https://dev.azure.com/contoso/Platform/_git/ExampleRepo/pullrequest/12345"
$ORG   = ([regex]'dev\.azure\.com/([^/]+)/').Match($url).Groups[1].Value
$PROJ  = ([regex]'dev\.azure\.com/[^/]+/([^/]+)/').Match($url).Groups[1].Value
$REPO  = ([regex]'/_git/([^/]+)/').Match($url).Groups[1].Value
$PRID  = ([regex]'/pullrequest/(\d+)').Match($url).Groups[1].Value
```

### Work item URL

```
https://dev.azure.com/{org}/{project}/_workitems/edit/{id}
                       ^^^   ^^^^^^^                   ^^^
```

In bash:

```bash
wi_url="https://dev.azure.com/contoso/Platform/_workitems/edit/98310"
ORG=$(echo "$wi_url"     | sed -E 's|.*dev\.azure\.com/([^/]+)/.*|\1|')
PROJECT=$(echo "$wi_url" | sed -E 's|.*dev\.azure\.com/[^/]+/([^/]+)/.*|\1|')
WI_ID=$(echo "$wi_url"   | sed -E 's|.*/edit/([0-9]+).*|\1|')
```

In PowerShell:

```powershell
$wi_url  = "https://dev.azure.com/contoso/Platform/_workitems/edit/98310"
$ORG     = ([regex]'dev\.azure\.com/([^/]+)/').Match($wi_url).Groups[1].Value
$PROJECT = ([regex]'dev\.azure\.com/[^/]+/([^/]+)/').Match($wi_url).Groups[1].Value
$WI_ID   = ([regex]'/edit/(\d+)').Match($wi_url).Groups[1].Value
```

**Bare-number shortcut:** if the user passes a bare number, skip URL parsing and use it directly as `WI_ID` (or `prId`). `ORG` / `PROJECT` then come from the resolution order below, not from the (absent) URL.

### Resolving `org` / `project` without a URL

When there is no URL to parse — a bare work-item number, or a skill grounding against the current repository — resolve `org` and `project` in this order, first hit wins:

| Source | Supplies | Precedence |
|---|---|---|
| An explicit URL argument | `org`, `project`, `repo`, `id` | highest — a pasted URL always wins |
| `ADO_ORGANIZATION` / `ADO_PROJECT` env vars | `org`, `project` | override |
| `git remote get-url origin` of the consuming repository | `org`, `project`, `repo` | the normal path |

**`org` is passed in every call as `orgName`.** The remote server is addressed at its root and holds no organisation of its own, so the call says which. Take it from `ADO_ORGANIZATION` — the owner's configuration — and check it equals the remote's (`check-preconditions`), so the two never disagree. Derive `project` and `repo` from the remote unless `ADO_PROJECT` says otherwise.

**There is no fallback.** With `ADO_ORGANIZATION` unset there is no organisation to name, so **stop and say the variable is unset** rather than guessing one.

Deriving `project` / `repo` from the git remote: both the HTTPS form (`https://dev.azure.com/{org}/{project}/_git/{repo}`) and the SSH form (`git@ssh.dev.azure.com:v3/{org}/{project}/{repo}`) carry the same three segments; the SSH form has no `/_git/`, so `repo` is its last path segment. In bash:

```bash
REMOTE=$(git remote get-url origin 2>/dev/null)
REMOTE=$(echo "$REMOTE" | sed -E 's#//[^@/]+@#//#')   # drop any "user@" before the host

case "$REMOTE" in
    *dev.azure.com*)      # https://dev.azure.com/{org}/{project}/_git/{repo}  and  git@ssh.dev.azure.com:v3/{org}/{project}/{repo}
        PROJECT=$(echo "$REMOTE" | sed -E 's#.*dev\.azure\.com[:/](v3/)?([^/]+)/([^/]+).*#\3#')
        ;;
    *visualstudio.com*)   # https://{org}.visualstudio.com/{project}/_git/{repo}  (legacy)
        PROJECT=$(echo "$REMOTE" | sed -E 's#.*visualstudio\.com/([^/]+)/.*#\1#')
        ;;
esac

case "$REMOTE" in
    */_git/*) REPO=$(echo "$REMOTE" | sed -E 's#.*/_git/([^/]+).*#\1#') ;;   # HTTPS
    *)        REPO=$(echo "$REMOTE" | sed -E 's#.*/([^/]+)$#\1#') ;;         # SSH: last segment
esac
REPO="${REPO%.git}"

ORG="${ADO_ORGANIZATION:?ADO_ORGANIZATION is not set - no default organisation exists}"
PROJECT="${ADO_PROJECT:-$PROJECT}"
```

In PowerShell:

```powershell
$REMOTE = (git remote get-url origin 2>$null) -replace '//[^@/]+@', '//'

if ($REMOTE -match 'dev\.azure\.com[:/](?:v3/)?([^/]+)/([^/]+)')
{
    $PROJECT = $Matches[2]
}
elseif ($REMOTE -match '//([^.]+)\.visualstudio\.com/([^/]+)')
{
    $PROJECT = $Matches[2]
}

if     ($REMOTE -match '/_git/([^/]+)') { $REPO = $Matches[1] }   # HTTPS
elseif ($REMOTE -match '/([^/]+)$')     { $REPO = $Matches[1] }   # SSH: last segment
if ($REPO) { $REPO = $REPO -replace '\.git$', '' }

$ORG     = if ($env:ADO_ORGANIZATION) { $env:ADO_ORGANIZATION } else { throw "ADO_ORGANIZATION is not set - no default organisation exists" }
$PROJECT = if ($env:ADO_PROJECT)      { $env:ADO_PROJECT }      else { $PROJECT }
```

---

## 10. Work item structure

`wit_work_item(action="get")` with `expand="relations"` returns:

```json
{
  "id": 98310,
  "fields": {
    "System.Title": "...",
    "System.Description": "<p>HTML content</p>",
    "System.WorkItemType": "User Story",
    "System.State": "Active",
    "System.Parent": 98000,
    "Microsoft.VSTS.Common.AcceptanceCriteria": "<p>...</p>",
    "Microsoft.VSTS.TCM.ReproSteps": "<p>...</p>"
  },
  "relations": [
    {
      "rel": "ArtifactLink",
      "url": "vstfs:///Git/PullRequestId/<projectGuid>%2F<repoGuid>%2F<prId>",
      "attributes": { "name": "Pull Request" }
    }
  ]
}
```

- **Fields used:** `System.Title`, `System.Description`, `System.WorkItemType`, `System.State`, `Microsoft.VSTS.Common.AcceptanceCriteria`, `Microsoft.VSTS.TCM.ReproSteps`.
- **Encoding varies per work item — read it, do not assume.** `System.Description`, `AcceptanceCriteria` and `ReproSteps` carry whatever format they were written with; `multilineFieldsFormat` in the response says which. Items this marketplace writes are Markdown; older ones and anything created through the ADO web UI are typically HTML. Check the field's format before parsing, and pass the content to a generation sub-agent as-is rather than guessing at its syntax.
- **`System.Parent`** is a **top-level field** (under `fields`), not a relation. It holds the parent WI's numeric ID, or is absent if the WI is top-level.

---

## 11. Diff recipes — TWO profiles

Build the diff **locally with `git`** — the MCP server exposes metadata, not raw diffs. The two consuming skills differ in **load-bearing** flags *and* merge-base arguments; do not collapse them. All are two-dot (author view). **Never use `git diff HEAD`** — it picks up unrelated local commits. If PRs span multiple repos, `git fetch` each repo's local clone separately. Always strip `refs/heads/` from `sourceRefName` / `targetRefName`.

### Profile (a) — review-pr

```bash
SOURCE=$sourceBranch      # normalised; derived here from sourceRefName
TARGET=$targetBranch      # normalised; derived here from targetRefName
HEAD=$headSha             # normalised; derived here from lastMergeSourceCommit.commitId

git fetch origin "$SOURCE" "$TARGET"
BASE=$(git merge-base "origin/$TARGET" "origin/$SOURCE")
git diff --name-only "$BASE".."$HEAD"
```

### Profile (b) — write-pr-description

```bash
git fetch origin "<base>"
BASE_SHA=$(git merge-base HEAD "origin/<base>")
git diff --no-prefix --unified=100000 --minimal "$BASE_SHA"..HEAD
git log --oneline "$BASE_SHA"..HEAD
git diff --stat "$BASE_SHA"..HEAD
```

The `--no-prefix --unified=100000 --minimal` flags are load-bearing (full-file context for generation).

> The `code-review` engine, in `terylon-git` and loaded by name, builds its own `A...B` diff. It is neither of these profiles.

---

## 12. Eligibility — two-phase

`eligibility-check` returns the **normalised verdict** — `isOpen`, `isDraft`, `author`, `isMergeable`, `autoMergeAlreadySet`, `sourceBranch`, `targetBranch` — plus the raw flags it derived them from. **A caller reads the normalised keys and never the raw ones.** The **decisions** stay caller-side.

- **Phase 1 — before any read/work:** fetch metadata, evaluate the caller's skip rules (completed/abandoned, draft policy, ownership gate).
- **Phase 2 — re-check before any write:** re-fetch metadata immediately before posting; abort if `isOpen` went false or `isDraft` flipped to `true` (the PR may have been completed mid-run). **Read-only skills are exempt from the phase-2 write half.**

**Sequencing obligation:** call `detect-prior-run` **before** phase-1 so the prior-run check and the eligibility flags are evaluated together — this reproduces `review-pr`'s fused gate (a prior Claude post is part of the skip decision, not a separate later step).

**Caller-owned decisions** (never decided here): the draft policy (write-pr-description allows drafts; review-pr/address skip them), the ownership gate (address-pr-comments compares the normalised `author` against `resolve-current-user`), and the prior-run BLOCK / ASK / PROCEED branch.

---

## 13. Prior-run detection

Detect a prior skill run by searching for the **version-less sentinel substring** `Generated with [Claude Code]` (it survives the `@<version>` suffix, so match the substring, not the full footer).

- **PR path:** list threads and search the **`body` of each thread's first comment** — the normalised key `list-threads` returns, not the raw field it is derived from.
- **WI path:** fetch the parent work item with `expand="relations"`, then read its child work items and search each `fields["System.Description"]` (this is the duplicate guard `create-user-story` runs before creating a story).
- **WI comments:** search each comment `item-comments-read` returns — how `update-work-item-checklist` finds the comment an earlier run left.

If a prior post is found, the caller decides what to do (ask before re-running, overwrite under `--auto`, etc. — §12).

---

## 14. Footer / version contract

**`forge-ops` does NOT resolve a version or stamp a footer.** The calling skill assembles the footer from its **own** `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` (which resolves to the *caller's* plugin root) plus its own skill `name`, and passes the finished content into the write op (`post-pr-thread`, `update-pr-description`, `item-comment-post`).

The footer is, as a **placeholder template only**:

```
---
*🤖 Generated with [Claude Code](https://claude.ai/code) — <skill-name>@<plugin-version> · <model> / <effort>*
```

`<skill-name>` = the calling skill's slug; `<plugin-version>` = the `version` from the caller's own `plugin.json`; the last segment is left out when `CLAUDE_EFFORT` is unset. **Never substitute a concrete example here** — an LLM caller could copy a hard-coded version verbatim and stamp the wrong identity. The version-less substring `Generated with [Claude Code]` also serves as the prior-run sentinel (§13).

---

## 15. ADO markdown rendering

Applies to every write (PR threads, PR descriptions, WI comments):

- **Never hard-wrap** paragraphs or bullets. Azure DevOps renders line breaks verbatim, so a hard-wrapped paragraph shows mid-sentence breaks. Let lines run long; break only at real paragraph boundaries.
- **`!<id>` is safe inside a pull request and unsafe outside it.** Azure DevOps renders `!<id>` as a link to a pull request and `#<id>` as a link to a work item, so the two sigils are needed. But **pull request numbers are per-repository while the sigil carries no repository**, so outside the pull request's own threads the renderer guesses which one you meant. In a work-item comment it can link the same number in a different repository of the same project. **In a work-item comment, write the full URL.** The sigil stays correct in a thread on the pull request itself, where the repository is implied by where the text lives.
- **Checklists use unchecked `- [ ]` only.** Never emit `- [x]`. The reason is that ADO renders a pre-checked box as a static tick the reader cannot untick, so a box checked on the author's say-so is both a claim nobody verified and one nobody can withdraw.

  **One carve-out, and it is narrow.** A skill that **executed** the item may write `- [X]`, on five conditions: it ran the thing rather than reading about it, the run **passed**, what it ran **bears on that item** rather than merely passing nearby, the evidence is posted where a reader can check it, and any item it could not execute stays `- [ ]`. The exemption belongs to whichever skill meets all five, not to any named one. The third condition is the one that gets skipped: a green suite that never touches the behaviour under test satisfies "it ran" and proves nothing. The rule above still binds every skill that *generates* a checklist — `write-pr-description`, `create-user-story`, `review-pr` — because generating is not executing, however sure the author feels.

  **A generator must not erase a tick it finds.** Regenerating a checklist over one that a verification pass has ticked destroys the evidence and cannot be undone, since ADO keeps no revision history for a description. Carry the existing state across the regeneration, or leave the section alone and say so.
