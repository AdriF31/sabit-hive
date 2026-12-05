# Sequence: <flow> (template)

Purpose: <one line>. Requirement: REQ-###.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web (SvelteKit)
    participant A as API (handler)
    participant S as Service
    participant R as Repository
    participant D as PostgreSQL
    U->>W: action (MK-###)
    W->>A: POST /v1/... (operationId)
    A->>A: decode + validate
    A->>S: UseCase(ctx, input)
    S->>R: Save(ctx, entity)
    R->>D: INSERT
    D-->>R: row
    R-->>S: entity
    S-->>A: result
    A-->>W: 201 JSON
    W-->>U: success state
```

Copy to `seq-<flow>.md` and delete this line.
