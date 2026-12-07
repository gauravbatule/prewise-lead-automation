# Workflow and failure paths

~~~mermaid
flowchart TD
  IG["Instagram-style webhook"] --> N8N["n8n intake"]
  W["Website-style webhook"] --> N8N
  N8N --> N["Normalize and match identity"]
  N --> R{"New source event?"}
  R -->|Replay| RET["Return stored result"]
  R -->|New| G{"Safety gate"}
  G -->|Opt-out or sensitive| P["Code policy"]
  G -->|Clear| Q["Qualification and schema validation"]
  Q -->|Validated| P
  Q -->|Retries exhausted| P
  P --> DB["SQLite lead, audit and outbox transaction"]
  DB -->|Write fails| E["Retry or error queue"]
  DB -->|Committed| ROUTE{"Disposition"}
  ROUTE --> H["Hot: consultation invitation"]
  ROUTE --> F["Warm or incomplete: follow-up or question"]
  ROUTE --> C["Cold or opted out: suppress"]
  ROUTE --> O["Sensitive or low confidence: sales review"]
  H --> D["Simulated delivery"]
  F --> D
  D -->|Retry exhausted| E
  E -->|Delivery or qualification failure| O
~~~

~~~mermaid
stateDiagram-v2
  [*] --> New
  New --> Qualifying
  Qualifying --> Scored
  Qualifying --> HandedOver
  Scored --> AwaitingReply
  Scored --> FollowUpSent
  Scored --> BookingOffered
  Scored --> Parked
  Scored --> HandedOver
  AwaitingReply --> Qualifying: Reply or timeout
  FollowUpSent --> Qualifying: New enquiry
  Parked --> Qualifying: New enquiry
  BookingOffered --> Qualifying: Lead reply
  BookingOffered --> Booked: Simulated confirmation
  HandedOver --> Closed
  Booked --> Closed
~~~

An opt-out can transition any active or closed lead to Opted-out. Opted-out is absorbing. The application exposes a simulated calendar confirmation endpoint. Closed is reserved for a future operator interface.
