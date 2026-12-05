# C4 context

Purpose: who uses the system and which external systems it talks to.

```mermaid
C4Context
    title <PROJECT> system context
    Person(user, "User", "TBD role")
    System(app, "<PROJECT>", "Web app and API")
    System_Ext(ext, "External system", "TBD, delete if none")
    Rel(user, app, "Uses", "HTTPS")
    Rel(app, ext, "Calls", "HTTPS")
```
