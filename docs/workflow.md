# Break workflow: investigation, maker-checker and the audit trail

What happens to a difference after a run finds it, which rules hold it in place, and where each rule is enforced.
State diagrams are in [domain-model.md](domain-model.md#status-models); the matching rules that create breaks are in
[reconciliation-rules.md](reconciliation-rules.md).

## 1. A run creates breaks

A completed run stores one immutable result per record (`match_results`) and opens one break for every result whose
outcome is `BREAK`. A break starts in `open` and carries the run, the rule (R02, R03, R05–R09), a plain-language
explanation, the amount at issue and a reference date (its age is counted from there). The run writes
`run.completed` and one `break.created` audit event per break, in the same transaction as the results.

## 2. Investigation (analyst)

On the break page an analyst sees the finding, both records side by side with the difference marked, the batch the
settlement line belongs to, related records with the same reference, "what to check" guidance for the break type,
and the timeline. *Find a reference* (`/`) shows every appearance of a reference across files and runs. Notes are
append-only (`break_notes` has an update/delete trigger) and each one writes `break.note_added`.

## 3. Maker-checker resolution

| Step | Who | What the server checks | Where it is enforced |
|---|---|---|---|
| Propose | an **analyst** (`proposals:create`) | the break is `open`; the caller's `breakVersion` equals the current version; the note is at least 10 characters | route permission; service locks the break row (`FOR UPDATE`); partial unique index: at most one pending proposal per break; transition trigger `open → pending_review` |
| Decide | a **supervisor** (`proposals:decide`) who did **not** propose it | the proposal is pending; `breakVersion` matches | route permission; service check; trigger `enforce_maker_checker()` on `resolution_decisions` rejects a decider who is the proposer or not a supervisor |
| Approve | | break `pending_review → resolved`, resolution code recorded | transition trigger; a resolved break can never change |
| Reject | | break `pending_review → open`; the proposal stays on record | transition trigger |

Every one of these checks lives on the server or in the database. The interface only *shows* the rule: the break
page draws it as two steps (Maker, Checker) with the real names and times and tells the viewer what their role may do
([design-system.md](design-system.md#components)). A self-decision attempt that reaches the server is refused with
`403 SELF_DECISION_FORBIDDEN` and recorded as `proposal.self_decision_blocked`. Concurrency is covered by
[ADR 0007](decisions/0007-maker-checker-concurrency.md): two reviewers deciding at once get one success and one `409`.

Resolution codes: *Correct the ledger*, *Dispute with processor*, *Recover duplicate payment*, *Write off variance*,
*No action required*. Approving records the decision; nothing is posted to any ledger or payment system.

## 4. The audit trail

Every state-changing request writes an `audit_events` row **in the same transaction** as the change, with the actor,
their role, the IP address, the request id, the entity and a JSON context (for example the resolution code and note).
Sign-ins, failed sign-ins and lockouts are recorded too.

* **Append-only.** Triggers reject `UPDATE`, `DELETE` and `TRUNCATE` on `audit_events`, also for the table owner
  using plain SQL ([ADR 0008](decisions/0008-append-only-audit.md); tested on a clean install). It is not
  tamper-proof against a superuser who drops the triggers ([security.md](security.md#honest-limitations)).
* **Readable.** The audit log page writes each event as a sentence, groups events by IST day, and shows the status
  change an action makes. Those changes are fixed by the state machine, not inferred:

  | Action | Status change |
  |---|---|
  | `proposal.created` | Break: open → awaiting review |
  | `break.resolved` | Break: awaiting review → resolved |
  | `break.reopened` | Break: awaiting review → open |
  | `proposal.approved` / `proposal.rejected` | Proposal: pending → approved / rejected |
  | `run.completed` / `run.failed` | Run: running → completed / failed |

* **Who can read it.** Supervisors and auditors (`audit:read`); analysts cannot. Filters: action family, actor, run,
  break, date range, and "hide sign-in activity". `GET /api/audit/export.csv` exports the filtered events.
