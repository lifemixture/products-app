---
name: build
description: Execute a feature implementation plan autonomously across services in the monorepo
argument-hint: <feature-folder-name OR task description>
---

## Build Feature

You are implementing a feature.

### Step 1: Load Context

**If a feature folder name is provided** (e.g., `user-profiles`):
- Read `docs/plans/<folder-name>/PRD.md` for requirements and decisions
- Read `docs/plans/<folder-name>/IMPLEMENTATION_PLAN.md` for specific tasks

**If a task description is provided instead**:
- Plan the implementation based on the task description
- If the task is non-trivial and would benefit from a written plan, suggest the user run `/plan` first

For each service directory you'll modify, read its `CLAUDE.md` (if present) before changing files. Repo-level conventions live there.

### Step 2: Execute Implementation

Follow the implementation plan's phase order and dependencies. For each phase:

1. **Read first** — read existing files in the affected area before modifying anything
2. **Follow conventions** — respect patterns documented in each service's `CLAUDE.md` and existing code style
3. **Implementation order** — respect the dependency order from the plan, especially across services (e.g., contracts before consumers, schema before code that depends on it)
4. **Skip empty phases** — if the plan says "no changes required" for a phase, skip it
5. **Stay in scope** — do not introduce refactors or extras outside the plan; if you find something that needs fixing, note it for the report rather than silently expanding scope

### Step 3: Cross-Service Change Checklist

When a change spans multiple services, work in this order:

1. **Contract first** — define or update the shared contract (API schema, event payload, message format) before touching producers/consumers
2. **Producer side** — implement the side that emits/exposes the contract
3. **Consumer side** — update the side that calls/consumes it to match
4. **Auth & access** — update auth rules wherever endpoints or routes were added or changed
5. **Configuration** — update env vars, service config, and any infra files that need to know about the new pieces

Keep each service's changes self-consistent: if a service's tests run in isolation, they should still pass after your changes there.

### Step 4: Report Results

After all phases are complete, provide a summary:
- Which phases completed successfully
- Files created or modified, grouped by service
- Any issues encountered or scope deviations
- Verification steps from the plan that the user should run

### Step 5: Update Plan Documents

Review what was actually implemented against the original plan. If anything diverged — different library chosen, design decision changed, phase reordered, edge case discovered, scope adjusted — update the feature folder documents:

- **`IMPLEMENTATION_PLAN.md`** — update tasks, file paths, code snippets, or phase order to reflect what was actually built
- **`PRD.md`** — update decisions, requirements, or scope if the "what" or "why" changed (not just the "how")

Only update what changed. Do not rewrite documents that are still accurate. If no changes occurred, skip this step.

This keeps the feature folder useful as living documentation rather than a stale snapshot of initial intentions.

### Task

$ARGUMENTS
