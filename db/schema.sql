CREATE TABLE IF NOT EXISTS moderation_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_name VARCHAR(32) NOT NULL,
    reported_name VARCHAR(32) NOT NULL,
    reason VARCHAR(32) NOT NULL CHECK (
        reason IN ('harassment', 'threats', 'sexual_content', 'spam', 'impersonation', 'other')
    ),
    explanation VARCHAR(1000),
    transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
    images JSONB NOT NULL DEFAULT '[]'::jsonb,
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
    CHECK (jsonb_typeof(transcript) = 'array'),
    CHECK (jsonb_typeof(images) = 'array')
);

ALTER TABLE moderation_reports
    ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Apply a finite retention deadline to legacy pending reports as the schema is applied on startup.
UPDATE moderation_reports
SET delete_after = created_at + INTERVAL '30 days'
WHERE status = 'pending' AND delete_after IS NULL;

COMMENT ON COLUMN moderation_reports.delete_after IS
    'Pending reports expire 30 days after submission; resolved reports expire 7 days after review.';

COMMENT ON COLUMN moderation_reports.images IS
    'Up to three recent, bounded image data URLs captured only when a user explicitly submits a report.';

CREATE INDEX IF NOT EXISTS moderation_reports_status_created_idx
    ON moderation_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS moderation_reports_delete_after_idx
    ON moderation_reports (delete_after)
    WHERE delete_after IS NOT NULL;

COMMENT ON TABLE moderation_reports IS
    'Stores only user-submitted moderation reports and bounded recent text/image evidence attached at submission. Unreported chats and voice recordings are not stored.';
