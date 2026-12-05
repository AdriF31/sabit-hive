# State: <entity> (template)

Purpose: lifecycle of <entity>. Requirement: REQ-###.

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Submitted: submit
    Submitted --> Approved: approve
    Submitted --> Rejected: reject
    Approved --> [*]
    Rejected --> Draft: revise
```

Copy to `state-<entity>.md` and replace.
