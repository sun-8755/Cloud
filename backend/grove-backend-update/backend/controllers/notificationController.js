/* 알림함 (API_SPEC 10번) */
const { db, wrap } = require('../utils/grove');

// GET /notifications — 최근 30개
exports.getNotifications = wrap(async (req, res) => {
    const [rows] = await db.query(
        `SELECT id, study_id AS studyId, type, message, link, is_read AS \`read\`, created_at AS createdAt
           FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30`,
        [req.user.id]
    );
    res.json(rows.map((r) => ({ ...r, read: !!r.read })));
});

// POST /notifications/read-all
exports.readAll = wrap(async (req, res) => {
    await db.query('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user.id]);
    res.json({ ok: true });
});

// POST /notifications/:id/read
exports.readOne = wrap(async (req, res) => {
    await db.query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [Number(req.params.id) || 0, req.user.id]);
    res.json({ ok: true });
});
