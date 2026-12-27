ALTER TABLE organizations DROP CONSTRAINT ck_organizations_status;

ALTER TABLE organizations
    ADD CONSTRAINT ck_organizations_status
    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED'));
