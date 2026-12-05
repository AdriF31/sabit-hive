# Data dictionary

One section per table. Keep in step with migrations.

## users (example)

| Column | Type | Null | Default | Description | Constraint / index | Requirement |
|---|---|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | Primary key | PK | TBD |
| email | text | no | | Login identifier, lowercase | UNIQUE `users_email_key` | TBD |
| created_at | timestamptz | no | `now()` | | | |
| updated_at | timestamptz | no | `now()` | | | |
