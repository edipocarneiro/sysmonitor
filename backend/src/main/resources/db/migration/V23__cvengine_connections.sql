CREATE TABLE cvengine_connections (
    organization_id uuid PRIMARY KEY REFERENCES organizations(id),
    revision uuid NOT NULL,
    origin varchar(255) NOT NULL,
    project varchar(100) NOT NULL,
    encrypted_credential text NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (origin, project)
);
