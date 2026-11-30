/* 체크리스트 — 개인 + 공용 (API_SPEC 9번) */
const { db, E, wrap, today, str, dateStr, idParam } = require('../utils/grove');

const pView = (r) => ({ id: r.id, title: r.title, memo: r.memo, done: !!r.done, doneAt: r.doneAt, order: r.sort_order });
const P_COLS = `id, title, memo, done, DATE_FORMAT(done_at, '%Y-%m-%d') AS doneAt, sort_order`;

// GET /studies/:sid/checklist — 개인(본인 것만) + 공용
exports.getChecklist = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, T = today();
    const [personal] = await db.query(
        `SELECT ${P_COLS} FROM checklist_personal
          WHERE study_id = ? AND user_id = ? AND (done = 0 OR done_at = ?)
          ORDER BY sort_order, id`, [sid, uid, T]);
    const [items] = await db.query(
        `SELECT id, title, memo, DATE_FORMAT(due, '%Y-%m-%d') AS due FROM checklist_shared
          WHERE study_id = ? ORDER BY sort_order, id`, [sid]);
    const [checks] = await db.query(
        `SELECT c.item_id AS itemId, c.user_id AS userId, u.name
           FROM checklist_shared_checks c
           JOIN checklist_shared i ON i.id = c.item_id
           JOIN study_members sm ON sm.study_id = i.study_id AND sm.user_id = c.user_id AND sm.status = 'active'
           JOIN users u ON u.id = c.user_id
          WHERE i.study_id = ?`, [sid]);
    const [[t]] = await db.query(`SELECT COUNT(*) AS n FROM study_members WHERE study_id = ? AND status = 'active'`, [sid]);
    const total = Number(t.n);
    const shared = items.map((i) => {
        const ch = checks.filter((x) => x.itemId === i.id);
        const r = { id: i.id, title: i.title, memo: i.memo, due: i.due, done: ch.some((x) => x.userId === uid), doneCount: ch.length, total };
        if (req.studyRole === 'leader') r.doneBy = ch.map((x) => x.name); // 이름은 스터디장만
        return r;
    });
    res.json({ personal: personal.map(pView), shared });
});

/* ---------- 개인 ---------- */
const getMine = async (sid, uid, id) => {
    const [rows] = await db.query(`SELECT ${P_COLS} FROM checklist_personal WHERE id = ? AND study_id = ? AND user_id = ?`, [id, sid, uid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '항목을 찾을 수 없어요.');
    return rows[0];
};

// POST /studies/:sid/checklist/personal {title, memo?}
exports.createPersonal = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, b = req.body || {};
    const title = str(b.title, 60, '학습 주제'), memo = str(b.memo, 300, '메모', false);
    const [[m]] = await db.query(
        `SELECT COALESCE(MAX(sort_order), 0) AS mx FROM checklist_personal WHERE study_id = ? AND user_id = ?`, [sid, uid]);
    const [r] = await db.query(
        `INSERT INTO checklist_personal (study_id, user_id, title, memo, sort_order) VALUES (?, ?, ?, ?, ?)`,
        [sid, uid, title, memo, Number(m.mx) + 1]);
    res.status(201).json(pView(await getMine(sid, uid, r.insertId)));
});

// PUT /studies/:sid/checklist/personal/order {ids:[…]}
exports.orderPersonal = wrap(async (req, res) => {
    const ids = (req.body || {}).ids;
    if (!Array.isArray(ids)) throw E(422, 'VALIDATION', 'ids 배열이 필요해요.');
    for (let k = 0; k < ids.length; k++) {
        await db.query(
            `UPDATE checklist_personal SET sort_order = ? WHERE id = ? AND study_id = ? AND user_id = ?`,
            [k + 1, Number(ids[k]) || 0, req.params.sid, req.user.id]);
    }
    res.json({ ok: true });
});

// PATCH /studies/:sid/checklist/personal/:id {title?, memo?, done?}
exports.updatePersonal = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, b = req.body || {};
    const id = idParam(req.params.id, '항목 ID');
    const cur = await getMine(sid, uid, id);
    const title = b.title !== undefined ? str(b.title, 60, '학습 주제') : cur.title;
    const memo = b.memo !== undefined ? str(b.memo, 300, '메모', false) : cur.memo;
    let done = !!cur.done, doneAt = cur.doneAt;
    if (b.done !== undefined) { done = !!b.done; doneAt = done ? today() : null; }
    await db.query(`UPDATE checklist_personal SET title = ?, memo = ?, done = ?, done_at = ? WHERE id = ?`,
        [title, memo, done ? 1 : 0, doneAt, id]);
    res.json(pView(await getMine(sid, uid, id)));
});

// DELETE /studies/:sid/checklist/personal/:id
exports.deletePersonal = wrap(async (req, res) => {
    const id = idParam(req.params.id, '항목 ID');
    await getMine(req.params.sid, req.user.id, id);
    await db.query('DELETE FROM checklist_personal WHERE id = ?', [id]);
    res.json({ ok: true });
});

/* ---------- 공용 ---------- */
const getShared = async (sid, id) => {
    const [rows] = await db.query(
        `SELECT id, title, memo, DATE_FORMAT(due, '%Y-%m-%d') AS due FROM checklist_shared WHERE id = ? AND study_id = ?`, [id, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '항목을 찾을 수 없어요.');
    return rows[0];
};

// POST /studies/:sid/checklist/shared (스터디장) {title, due?, memo?}
exports.createShared = wrap(async (req, res) => {
    const sid = req.params.sid, b = req.body || {};
    const title = str(b.title, 60, '학습 주제'), memo = str(b.memo, 300, '메모', false);
    const due = b.due ? dateStr(b.due, '목표일') : null;
    const [[m]] = await db.query(`SELECT COALESCE(MAX(sort_order), 0) AS mx FROM checklist_shared WHERE study_id = ?`, [sid]);
    const [r] = await db.query(
        `INSERT INTO checklist_shared (study_id, title, memo, due, sort_order) VALUES (?, ?, ?, ?, ?)`,
        [sid, title, memo, due, Number(m.mx) + 1]);
    res.status(201).json({ id: r.insertId, title });
});

// PATCH /studies/:sid/checklist/shared/:id (스터디장)
exports.updateShared = wrap(async (req, res) => {
    const sid = req.params.sid, b = req.body || {};
    const id = idParam(req.params.id, '항목 ID');
    const cur = await getShared(sid, id);
    const title = b.title !== undefined ? str(b.title, 60, '학습 주제') : cur.title;
    const memo = b.memo !== undefined ? str(b.memo, 300, '메모', false) : cur.memo;
    const due = b.due !== undefined ? (b.due ? dateStr(b.due, '목표일') : null) : cur.due;
    await db.query(`UPDATE checklist_shared SET title = ?, memo = ?, due = ? WHERE id = ?`, [title, memo, due, id]);
    res.json({ id, title });
});

// DELETE /studies/:sid/checklist/shared/:id (스터디장) — 체크 기록은 FK 로 함께 삭제
exports.deleteShared = wrap(async (req, res) => {
    const id = idParam(req.params.id, '항목 ID');
    await getShared(req.params.sid, id);
    await db.query('DELETE FROM checklist_shared WHERE id = ?', [id]);
    res.json({ ok: true });
});

// PUT /studies/:sid/checklist/shared/:id/check {done}
exports.checkShared = wrap(async (req, res) => {
    const id = idParam(req.params.id, '항목 ID');
    await getShared(req.params.sid, id);
    const on = !!(req.body || {}).done;
    await db.query('DELETE FROM checklist_shared_checks WHERE item_id = ? AND user_id = ?', [id, req.user.id]);
    if (on) await db.query('INSERT INTO checklist_shared_checks (item_id, user_id, done_at) VALUES (?, ?, ?)', [id, req.user.id, today()]);
    res.json({ done: on });
});
