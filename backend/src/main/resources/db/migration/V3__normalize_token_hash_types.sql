ALTER TABLE organization_invitations
    ALTER COLUMN token_hash TYPE VARCHAR(64);

ALTER TABLE password_recovery_tokens
    ALTER COLUMN token_hash TYPE VARCHAR(64);
