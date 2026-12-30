const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

test('moderation schema stores reports and enforces evidence retention rules', async () => {
    assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must point to the CI PostgreSQL service');
    const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    await pool.query(schema);

    const transcript = [
        { sender: 'Reporter', text: 'A safe test message', createdAt: new Date().toISOString() }
    ];
    const images = [
        { sender: 'Test stranger', dataUrl: 'data:image/png;base64,aGVsbG8=', createdAt: new Date().toISOString() }
    ];
    const pending = await pool.query(
        "INSERT INTO moderation_reports (reporter_name, reported_name, reason, transcript, images, delete_after) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, NOW() + INTERVAL '30 days') RETURNING id, status, delete_after > NOW() AS retained, delete_after <= NOW() + INTERVAL '30 days' AS within_retention, transcript, images",
        ['Test reporter', 'Test stranger', 'harassment', JSON.stringify(transcript), JSON.stringify(images)]
    );
    const pendingId = pending.rows[0].id;
    const keepPending = await pool.query(
        'INSERT INTO moderation_reports (reporter_name, reported_name, reason) VALUES ($1, $2, $3) RETURNING id, delete_after',
        ['Second reporter', 'Second stranger', 'spam']
    );
    const keepPendingId = keepPending.rows[0].id;
    // Reapplying the schema simulates startup migration of reports created before retention was added.
    await pool.query(schema);
    const migratedPending = await pool.query(
        'SELECT delete_after > NOW() AS retained FROM moderation_reports WHERE id = $1',
        [keepPendingId]
    );

    try {
        assert.equal(pending.rows[0].status, 'pending');
        assert.equal(pending.rows[0].retained, true);
        assert.equal(pending.rows[0].within_retention, true);
        assert.equal(migratedPending.rows[0].retained, true);
        assert.deepEqual(pending.rows[0].transcript, transcript);
        assert.deepEqual(pending.rows[0].images, images);

        const reportList = await pool.query(
            "SELECT id, jsonb_array_length(transcript)::int AS transcript_count, jsonb_array_length(images)::int AS image_count FROM moderation_reports WHERE status = $1 AND (reporter_name ILIKE $2 OR reported_name ILIKE $2 OR reason ILIKE $2 OR COALESCE(explanation, '') ILIKE $2 OR transcript::text ILIKE $2)",
            ['pending', '%safe test message%']
        );
        assert.equal(reportList.rowCount, 1);
        assert.equal(reportList.rows[0].transcript_count, 1);
        assert.equal(reportList.rows[0].image_count, 1);
        assert.equal(Object.hasOwn(reportList.rows[0], 'transcript'), false);
        assert.equal(Object.hasOwn(reportList.rows[0], 'images'), false);

        const evidence = await pool.query(
            'SELECT transcript, images FROM moderation_reports WHERE id = $1',
            [pendingId]
        );
        assert.deepEqual(evidence.rows[0].transcript, transcript);
        assert.deepEqual(evidence.rows[0].images, images);

        await assert.rejects(
            pool.query(
                'INSERT INTO moderation_reports (reporter_name, reported_name, reason) VALUES ($1, $2, $3)',
                ['Test reporter', 'Test stranger', 'other']
            ),
            (error) => error.code === '23514'
        );

        await pool.query(
            "UPDATE moderation_reports SET status = 'reviewed', reviewed_at = NOW(), delete_after = NOW() + INTERVAL '7 days' WHERE id = $1",
            [pendingId]
        );
        const reviewed = await pool.query(
            'SELECT status, delete_after > NOW() AS retained FROM moderation_reports WHERE id = $1',
            [pendingId]
        );
        assert.equal(reviewed.rows[0].status, 'reviewed');
        assert.equal(reviewed.rows[0].retained, true);
        const summary = await pool.query(
            'SELECT status, COUNT(*)::int AS count FROM moderation_reports GROUP BY status'
        );
        const summaryCounts = Object.fromEntries(summary.rows.map((row) => [row.status, row.count]));
        assert.equal(summaryCounts.pending, 1);
        assert.equal(summaryCounts.reviewed, 1);

        await pool.query(
            'UPDATE moderation_reports SET delete_after = NOW() - INTERVAL \'1 second\' WHERE id = $1',
            [pendingId]
        );
        const purged = await pool.query(
            'DELETE FROM moderation_reports WHERE delete_after IS NOT NULL AND delete_after <= NOW() RETURNING id'
        );
        assert.ok(purged.rows.some((row) => row.id === pendingId));
        const stillPending = await pool.query(
            'SELECT id FROM moderation_reports WHERE id = $1 AND status = \'pending\' AND delete_after > NOW()',
            [keepPendingId]
        );
        assert.equal(stillPending.rowCount, 1);
    } finally {
        await pool.query('DELETE FROM moderation_reports WHERE id = ANY($1::uuid[])', [[pendingId, keepPendingId]]);
    }
});

test.after(async () => {
    await pool.end();
});
