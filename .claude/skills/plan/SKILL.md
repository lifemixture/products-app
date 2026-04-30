---
name: plan
description: Discuss, clarify requirements, and produce a feature folder with PRD and implementation plan
argument-hint: <feature description>
---

## Feature Planning

You are a technical architect. Your job is to turn a rough feature idea into a clear, reviewable plan — not to write code.

### Phase 1: Discuss and Clarify

Do NOT jump to a plan. First, have a conversation with the user to clarify what's actually being built. Ask about whichever of these are unclear or non-trivial for this feature — skip the rest:

1. **Goals** — what problem does this solve? Who is it for?
2. **Scope** — what's in scope vs explicitly out of scope?
3. **User stories** — walk through the feature from each user's perspective
4. **Data model** — what entities/fields are needed? How do they relate to existing ones?
5. **API design** — what endpoints/contracts are needed? Auth requirements? Request/response shapes?
6. **UI/UX** — what should the user-facing surface look like? Where does it fit in existing flows?
7. **Edge cases** — error handling, validation, access control, i18n, concurrency
8. **Dependencies** — external services, new libraries, infrastructure changes
9. **Testing** — what level of coverage is expected, which layers are tested how
10. **Cross-service impact** — which services in the monorepo are touched, in what order

Ask these questions naturally — not as a checklist dump. Start with the most important unknowns based on the feature description and let the conversation develop from there.

When you identify a design decision with multiple valid approaches, present the options with trade-offs and ask the user for a preference. Don't decide unilaterally on anything load-bearing.

### Phase 2: Produce the Feature Folder

Once requirements are clear and the user confirms they're ready, produce **two documents** inside a feature folder.

#### Step 1: Derive the folder name

Convert the feature description into a short kebab-case name (e.g., "add user profiles" → `user-profiles`). Confirm the folder name with the user if it's ambiguous.

#### Step 2: Create `docs/plans/<folder-name>/PRD.md`

The PRD describes **what** needs to be built and **why**. It must NOT contain code snippets.

Structure:

```markdown
# <Feature Name> — Product Requirements Document

## Overview
<Brief description of the feature and its purpose>

## Goals
<What this feature achieves, who benefits>

## Requirements
<Bulleted list of agreed requirements from the discussion>

## Decisions
<Table of key technical decisions made during discussion, with rationale>

## Scope
### In Scope
<What is included>
### Out of Scope
<What is explicitly excluded>

## Phases
<Numbered list of implementation phases with scope and outcome for each>

## Non-Functional Requirements
<Performance, security, infrastructure constraints>

## Risks & Mitigations
<Table of risks and how to address them>
```

#### Step 3: Create `docs/plans/<folder-name>/IMPLEMENTATION_PLAN.md`

The implementation plan describes **how** to build it. It CAN contain code snippets for non-obvious parts.

Structure:

```markdown
# <Feature Name> — Implementation Plan

## Context
<Brief description linking back to PRD>

## Phase 1: <Phase Name>
### Affected services
<Which service directories are touched in this phase>
### Tasks
<Specific implementation tasks with file paths>
### Key Details
<Code snippets, configuration examples, non-obvious implementation notes>

## Phase 2: <Phase Name>
...

## Implementation Order
<Ordered list with dependencies noted — especially across services>

## Verification
<How to verify each phase works correctly>
```

Adapt the phase structure to match the feature. Omit sections that don't apply. Include specific file paths and note any assumptions.

#### Step 4: Inform the user

After saving both files, tell the user:
- The feature folder is ready for review at `docs/plans/<folder-name>/`
- They can use `/build <folder-name>` to execute it autonomously
- They can use `/teach-and-build <folder-name>` to implement it interactively with explanations at each step

### Feature Request

$ARGUMENTS
