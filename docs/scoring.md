# Lead scoring rubric

| Signal | Points | Evidence |
|---|---:|---|
| In-scope need | 35 | Website, workflow automation, analytics or defensive security project |
| Funding | 25 | Stated amount or clear approval |
| Timeline | 25 or 10 | Within 30 days earns 25. A concrete later timeline earns 10. |
| Authority | 15 | The sender explicitly owns or can approve the decision |

**Hot** requires an in-scope need and at least 75 points. Funding, urgency and authority can compensate for one missing signal in several combinations. The rule protects recall while requiring a service fit.

**Warm** requires an in-scope need below 75. The system asks for missing scope, budget or timing once. If enough information remains, it sends a service-specific follow-up. A reply can promote the lead.

**Cold** covers explicit exclusions, clearly exploratory enquiries without funding or authority, and unverified scope. Incomplete Cold records get a clarification when contact exists. Clear exclusions are parked.

Confidence is a heuristic for evidence coverage. Exclusions get 0.95, unknown scope gets 0.25 and identified scope starts at 0.52. Each known budget, timeline and authority adds 0.12 and a usable contact adds 0.07. After the clarification opportunity, confidence below 0.58 goes to a human. A failed live extraction has confidence 0.15. This value has not been calibrated against production outcomes.

Opt-out, sensitive messages and identity conflicts override routing. The score and the action remain separate audit fields. A Handover classification can carry a Hot score while sending nothing.
