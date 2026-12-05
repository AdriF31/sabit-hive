# ERD

Mermaid. Must match `backend/db/migrations/`. See `.agents/docs/docs-standards.md`.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "has"
    USERS {
        uuid id PK
        text email UK "NOT NULL"
        timestamptz created_at
        timestamptz updated_at
    }
    SESSIONS {
        uuid id PK
        uuid user_id FK "NOT NULL"
        timestamptz expires_at
        timestamptz created_at
    }
```

_Example only. Replace with the real model in the first `02-backend` run. TBD-critical._
