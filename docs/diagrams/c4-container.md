# C4 container

Purpose: deployable units and datastores.

```mermaid
C4Container
    title <PROJECT> containers
    Person(user, "User")
    System_Boundary(sys, "<PROJECT>") {
        Container(web, "Web app", "SvelteKit", "SSR + client UI")
        Container(api, "API", "Go net/http", "Business logic, REST under /v1")
        ContainerDb(db, "Database", "PostgreSQL", "System of record")
    }
    Rel(user, web, "Uses", "HTTPS")
    Rel(web, api, "Calls", "JSON/HTTPS, contract: docs/api/openapi.yaml")
    Rel(api, db, "Reads/writes", "pgx")
```
