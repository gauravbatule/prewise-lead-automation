# Qualification prompt pack

| Version | Purpose |
|---|---|
| [v1](v1.txt) | Compact baseline with field definitions and safety categories |
| [v2](v2.txt) | Explicit trust boundary, multilingual examples, timing detail, and latest-turn resolution |
| [Schema](schema.json) | Closed set of fields with enum constraints and grounded company and location strings |

Inputs contain only masked lead turns. Contact identities come from the intake adapter so the model cannot choose whom to contact. Company and location must appear literally in the model input. Persist bounded, validated outputs. A syntax, shape, enum or grounding error triggers another request with repair instructions. Provider timeouts and transient errors retry. A refusal or exhausted provider failure creates a human review item. The audit stores validation outcomes and the validated fields. It avoids storing arbitrary malformed model output.

Approved action templates are versioned in src/policy.mjs and are selected by backend policy. The model sees no booking URL, tool, send credential or scoring threshold.
