CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS moderation_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_name VARCHAR(32) NOT NULL,
    reported_name VARCHAR(32) NOT NULL,
    reason VARCHAR(32) NOT NULL CHECK (
        reason IN ('harassment', 'threats', 'sexual_content', 'spam', 'impersonation', 'other')
    ),
    explanation VARCHAR(1000),
    transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
    status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'reviewed', 'dismissed', 'actioned')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    delete_after TIMESTAMPTZ,
    CHECK (
        (reason = 'other' AND length(trim(COALESCE(explanation, ''))) > 0)
        OR reason <> 'other'
    ),
    CHECK (jsonb_typeof(transcript) = 'array')
);

CREATE INDEX IF NOT EXISTS moderation_reports_status_created_idx
    ON moderation_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS moderation_reports_delete_after_idx
    ON moderation_reports (delete_after)
    WHERE delete_after IS NOT NULL;

COMMENT ON TABLE moderation_reports IS
    'Stores only user-submitted moderation reports and the recent text-only conversation evidence attached at submission. Do not store unreported chats, images, or voice recordings.';
