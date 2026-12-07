# Mini PRD

## Problem and users

A small technology-services business loses time checking Instagram and website leads, re-entering data and deciding whom to pursue. A prospective customer wants a quick, relevant response. The sales operator wants one record per person, a rationale and a queue they can act on.

## Product scope

A synthetic lead enters via either channel. The system captures known contact details, extracts buying signals, assigns a score, sends one approved follow-up where eligible and records the decision. A qualified Hot lead receives a consultation invitation. Warm replies can add evidence. Cold enquiries stay searchable. One thread can wait 24 hours for clarification. The CRM shows an owner and auditable history.

| Owner | Responsibility |
|---|---|
| Automation | Intake, dedup, extraction, score, clarification, approved messages, suppression, CRM history and retriable delivery |
| Sales review | Complaints, legal threats, abusive messages, requested humans, low-confidence leads, identity collisions and exhausted failures |
| Sales operator after booking | Verify booking, own the consultation and record its outcome |

## Proposed success metrics

| Metric | Definition | Pilot target |
|---|---|---|
| Speed to first action | p95 from accepted lead to first simulated delivery, park or handover | Under 30 seconds |
| Hot capture | True Hot leads classified Hot before handover or closure | At least 90% on a fresh labelled holdout |
| Handover acceptance | Review items accepted within one business hour | At least 85% |
| Duplicate delivery rate | Repeated webhook IDs producing an extra delivery | 0% in replay testing |
| Opt-out suppression | Attempted sends after a recorded opt-out | 0 |

The current evaluation measures the first action at engine level. Acceptance and conversion require operator timestamps and real outcomes.

## Risks and release criteria

A false Hot may generate unhelpful outreach. Require strong positive evidence and use approved templates. Missed Hot leads may lose business. Keep multiple paths to Hot and use clarification and fallback handover. Identity collisions may expose one customer's details to another. Require exact aliases and hold conflicts. Provider failures must be visible to the operator. Queue the failure with its cause and prevent fabricated messages.

Before a client pilot, add access controls, agreed retention, published customer consent rules, signed callbacks, credential rotation, auditable owner acceptance and verified calendar integration. Run a blinded holdout including difficult multilingual inputs and opt-out phrasing.
