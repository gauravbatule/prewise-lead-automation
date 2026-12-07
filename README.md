# Prewise Lead Automation

Take-home assignment for the AI Engineer (AI Workflows) role. Two synthetic lead channels converge on one qualification engine, SQLite CRM and audited policy. n8n receives webhooks and returns decisions. The backend owns persistent state and workflow rules.

## Run the demo

Use Node.js 24.15+ and npm. No packages, credentials or cloud accounts are required for the offline demo.

~~~powershell
npm start
~~~

Open [the local lead desk](http://127.0.0.1:8787). Try Hot, Warm, Cold and Adversarial, then select **Send lead**. The CRM shows the score, status and owner. A Hot lead gets an approved Google Meet consultation invitation. The demo calendar button simulates confirmation. Replay a webhook to verify that the outbox count stays the same.

~~~powershell
npm test
npm run eval
~~~

The harness creates a fresh, in-memory CRM for each variant. The offline comparison runs two rule-based extractors through the full business workflow. It does not measure an LLM. See [the report](eval/results.md), [structured results](eval/results.json) and [labelled dataset](eval/dataset.mjs).

## Use n8n

1. Keep the backend running on port 8787. Start n8n on the same machine with npx n8n, or use an existing local installation. In Docker, configure host access for the HTTP Request node when running both processes.
2. Import [Prewise Lead Intake](n8n/prewise-intake.json) and publish or activate it to register the two production webhooks.
3. Send website events to http://localhost:5678/webhook/prewise-website and Instagram events to http://localhost:5678/webhook/prewise-instagram. The Code nodes set the source from the route. The HTTP Request node forwards to the same backend used by the demo and propagates its HTTP status. See the two payloads below.

~~~json
{"event_id":"web-1","form":{"email":"demo@example.test","message":"I own the business. Need a website this week. Budget approved."}}
~~~

~~~json
{"event_id":"ig-1","sender":{"handle":"demo_team","email":"demo@example.test"},"dm":{"text":"Following up about the website."}}
~~~

To measure the webhook path, start the backend against a fresh SQLite file per variant. Set EVAL_WEBHOOK_ORIGIN to http://localhost:5678, and set EVAL_PROMPT_VERSION to match the backend PROMPT_VERSION. Run npm run eval for v1, then start against a new CRM file and repeat for v2. Webhook replay measures actual webhook latency. The fast-forward timeout assertion is available when the harness owns the engine clock. The dashboard uses the engine endpoint directly.

## Switch on live LLM extraction

Copy .env.example to .env. Set MODEL_PROVIDER=openai and supply your own OPENAI_API_KEY. The default model is gpt-4.1-mini. Run npm start for the live demo or npm run eval to run **both prompt versions on the same 35 cases**. Optional environment rates convert reported input and output tokens to estimated USD using your provider pricing. Keep keys outside Git and use synthetic inputs. See [OpenAI's Responses API reference](https://developers.openai.com/api/reference/typescript/resources/responses).

The provider sees masked message turns and has no tools. The API requests structured output and the backend checks keys, enums, length and grounding. Invalid responses trigger up to three attempts with schema repair instructions. Exhausted or non-retryable provider failures route to human review. Offline extracts are deterministic for a credential-free demo. Production decisions never depend on an offline fallback approving a live failure.

## Design choices

| Choice | Rationale |
|---|---|
| n8n for intake | Inspectable source triggers, easy replay and a straightforward upgrade path to real connectors. |
| Node and SQLite | Single local setup and transactional writes for event receipts, lead state, audit records and outbound actions. SQLite is the brief's permitted alternative to Supabase. |
| LLM for language | Normalize varied wording and languages. Keep scoring, suppression and routing in predictable code. |
| Simulated delivery and booking callback | Reproduce the demonstration with synthetic leads and no Meta or Calendar accounts. A configured approved Google Calendar appointment URL can be used in invitations. Calendar confirmation remains simulated. |

Identity matching uses exact normalized email, international phone or Instagram handle. Cross-channel merges require a shared contact key. Conflicting matches go to review and opt-out suppresses known matched aliases. Use a stable source event ID. Replay returns the original decision even after later activity. Changing the same event payload returns HTTP 409. Lead IDs are UUIDs.

One clarification round asks up to two questions. Clarification expires after 24 hours. The next action uses available evidence and routes low-confidence cases to a human. The automation reserves at most three outbound actions per lead. Each action type can send once. A proactive warm message is held during the one-hour cooldown. Direct replies and the first Hot invitation can proceed immediately. Opt-out and human takeover cancel pending delivery.

CRM transactions retry up to three times. If they fail, the caller sees HTTP 503 and can replay the same event. The error queue records the failure. If SQLite cannot write the error record, a local sidecar records the event hash when storage is available. Delivery retries keep the same delivery ID and escalate after three failed attempts. The included simulator writes its receipt and sent flag in one transaction. Deploy one backend process per database.

Human review ownership lives in the CRM as sales-review. The demo exposes a queue with lead state. Production needs an authenticated operator interface, a real handover notification, and signed source and calendar events. The demo bind address is loopback only. CRM snapshots omit contact details and names. Email, phone-like strings and social handles are masked in message audit logs. Free-text PII detection is heuristic and the synthetic-only scope is intentional.

Scoring details, delivery lifecycle and product decisions are in [the documentation](docs/). The booking simulator requires an existing booking offer and rejects other states.

## Deliverables

- [Workflow diagram](docs/architecture.md) and [n8n export](n8n/prewise-intake.json)
- [Prompt pack](prompts/README.md), [v1](prompts/v1.txt), [v2](prompts/v2.txt) and [schema](prompts/schema.json)
- [Scoring rubric](docs/scoring.md) and [evaluation report](eval/results.md)
- [3:36 demo video](demo/Prewise-Demo.mp4) with synthetic narration and captured workflow results
- [Mini PRD](docs/prd.md), [reflection](docs/reflection.md) and [demo walkthrough](docs/walkthrough.md)

## AI assistance disclosure

I used ChatGPT Codex to scaffold and implement the workflow, propose rubric and test cases, build the dashboard and evaluation harness, and draft the documentation and demo. The candidate should verify the final live run, review the labels and explain each design decision in the interview.
