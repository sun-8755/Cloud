/* 공지 (API_SPEC 4번) */
const { db, E, wrap, str, idParam } = require('../utils/grove');

const COLS = `
    n.id, n.title, n.content, n.category, n.pinned,
    COALESCE((SELECT v.display_name FROM v_member_names v
               WHERE v.study_id = n.study_id AND v.user_id = n.author_id), '(탈퇴한 회원)') AS authorName,
    n.created_at AS createdAt, (n.updated_at IS NOT NULL) AS edited`;
const view = (r) => ({ ...r, pinned: !!r.pinned, edited: !!r.edited });

// 다른 컨트롤러(대시보드)에서도 써요
const listNotices = async (sid, limit) => {
    const [rows] = await db.query(
        `SELECT ${COLS} FROM notices n WHERE n.study_id = ?
          ORDER BY n.pinned DESC, n.created_at DESC, n.id DESC ${limit ? 'LIMIT ' + Number(limit) : ''}`,
        [sid]
    );
    return rows.map(view);
};
exports.listNotices = listNotices;

const getNotice = async (sid, nid) => {
    const [rows] = await db.query(`SELECT ${COLS} FROM notices n WHERE n.id = ? AND n.study_id = ?`, [nid, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '공지를 찾을 수 없어요.');
    return view(rows[0]);
};

const body = (b) => {
    const category = b.category || '안내';
    if (!['중요', '안내'].includes(category)) throw E(422, 'VALIDATION', '공지 종류는 중요 또는 안내예요.');
    return {
        title: str(b.title, 60, '공지 제목'),
        content: str(b.content, 3000, '공지 내용', false),
        category
    };
};

// GET /studies/:sid/notices — 고정 먼저, 그다음 최신순
exports.getNotices = wrap(async (req, res) => {
    res.json(await listNotices(req.params.sid));
});

// POST /studies/:sid/notices (스터디장)
exports.createNotice = wrap(async (req, res) => {
    const b = req.body || {}, v = body(b);
    const [r] = await db.query(
        `INSERT INTO notices (study_id, title, content, category, pinned, author_id) VALUES (?, ?, ?, ?, ?, ?)`,
        [req.params.sid, v.title, v.content, v.category, b.pinned ? 1 : 0, req.user.id]
    );
    res.status(201).json(await getNotice(req.params.sid, r.insertId));
});

// PATCH /studies/:sid/notices/:nid (스터디장) — {pinned} 만 오면 고정/해제만
exports.updateNotice = wrap(async (req, res) => {
    const nid = idParam(req.params.nid, '공지 ID');
    const cur = await getNotice(req.params.sid, nid);
    const b = req.body || {};
    if (b.pinned !== undefined && Object.keys(b).length === 1) {
        await db.query('UPDATE notices SET pinned = ? WHERE id = ?', [b.pinned ? 1 : 0, nid]);
    } else {
        const v = body({ ...cur, ...b });
        const pinned = b.pinned !== undefined ? !!b.pinned : cur.pinned;
        await db.query(
            `UPDATE notices SET title = ?, content = ?, category = ?, pinned = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`,
            [v.title, v.content, v.category, pinned ? 1 : 0, nid]
        );
    }
    res.json(await getNotice(req.params.sid, nid));
});

// DELETE /studies/:sid/notices/:nid (스터디장)
exports.deleteNotice = wrap(async (req, res) => {
    const [r] = await db.query('DELETE FROM notices WHERE id = ? AND study_id = ?', [idParam(req.params.nid, '공지 ID'), req.params.sid]);
    if (!r.affectedRows) throw E(404, 'NOT_FOUND', '공지를 찾을 수 없어요.');
    res.json({ ok: true });
});
