CREATE TABLE monitor_binding (
    organization_id uuid PRIMARY KEY,
    project_id integer NOT NULL UNIQUE REFERENCES dashboard_project(id),
    user_id integer NOT NULL UNIQUE REFERENCES auth_user(id),
    revision uuid NOT NULL,
    token_id integer UNIQUE REFERENCES dashboard_apitoken(id),
    ciphertext text,
    changed_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((token_id IS NULL) = (ciphertext IS NULL))
);

CREATE TABLE monitor_report (
    id uuid PRIMARY KEY,
    organization_id uuid NOT NULL REFERENCES monitor_binding(organization_id),
    environment_id uuid NOT NULL,
    system_id uuid NOT NULL,
    system_name varchar(160) NOT NULL,
    environment_name varchar(120) NOT NULL,
    observed_at timestamptz NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    digest char(64) NOT NULL,
    current_report boolean NOT NULL DEFAULT true,
    summary jsonb NOT NULL,
    UNIQUE (organization_id, id),
    UNIQUE (organization_id, environment_id, observed_at)
);
CREATE UNIQUE INDEX monitor_current ON monitor_report(organization_id, environment_id) WHERE current_report;
CREATE INDEX monitor_history ON monitor_report(organization_id, imported_at DESC, id);

CREATE TABLE monitor_finding (
    id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    organization_id uuid NOT NULL,
    report_id uuid NOT NULL,
    asset_hash char(64) NOT NULL,
    cve varchar(22) NOT NULL,
    severity varchar(10) NOT NULL CHECK (severity IN ('critical','high','medium','low','info','unknown')),
    diff varchar(10) NOT NULL CHECK (diff IN ('new','changed','unchanged','resolved')),
    UNIQUE (organization_id, report_id, asset_hash, cve),
    FOREIGN KEY (organization_id, report_id) REFERENCES monitor_report(organization_id, id)
);
CREATE INDEX monitor_finding_page ON monitor_finding(organization_id, report_id, id DESC);

-- Only the local broker can provision accounts. HTTPS readers cannot access the encrypted credential.
GRANT CONNECT ON DATABASE cvereports TO cvebridge;
GRANT USAGE ON SCHEMA public TO cvebridge;
GRANT SELECT, INSERT ON dashboard_org, dashboard_project, dashboard_projectmembership,
    auth_user, dashboard_apitoken, monitor_finding TO cvebridge;
GRANT UPDATE(revoked) ON dashboard_apitoken TO cvebridge;
GRANT SELECT, INSERT, UPDATE ON monitor_binding, monitor_report TO cvebridge;
GRANT USAGE ON SEQUENCE dashboard_org_id_seq, dashboard_project_id_seq, auth_user_id_seq,
    dashboard_projectmembership_id_seq, dashboard_apitoken_id_seq, monitor_finding_id_seq TO cvebridge;
GRANT SELECT(organization_id, project_id, token_id) ON monitor_binding TO cvereports;
GRANT SELECT ON monitor_report, monitor_finding TO cvereports;
