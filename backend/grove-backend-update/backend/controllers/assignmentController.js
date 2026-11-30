/* 과제 · 블라인드 제출 · 수정본 이력 (API_SPEC 5번) */
const { db, E, wrap, str, idParam, memberCount, notify } = require('../utils/grove');
const { presignDownload } = require('../utils/s3');

/* ---------- 과제 ---------- */
const COLS = (uid) => `
    a.id, a.title, a.description, a.cautions, a.due_at AS dueAt,
    (a.due_at <= UTC_TIMESTAMP()) AS closed, a.created_at AS createdAt,
    (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.user_id = ${Number(uid)}) AS myVersions,
    (SELECT COUNT(DISTINCT s.user_id) FROM submissions s
       JOIN study_members sm ON sm.study_id = a.study_id AND sm.user_id = s.user_id AND sm.status = 'active'
      WHERE s.assignment_id = a.id) AS submittedCount`;
const view = (r, total) => ({
    id: r.id, title: r.title, description: r.description, cautions: r.cautions,
    dueAt: r.dueAt, closed: !!r.closed, createdAt: r.createdAt,
    mySubmitted: Number(r.myVersions) > 0, myVersions: Number(r.myVersions),
    submittedCount: Number(r.submittedCount), total
});

// 다른 컨트롤러(대시보드)에서도 써요 — 마감 늦은 순
const listAssignments = async (sid, uid) => {
    const [rows] = await db.query(`SELECT ${COLS(uid)} FROM assignments a WHERE a.study_id = ? ORDER BY a.due_at DESC, a.id DESC`, [sid]);
    const total = await memberCount(sid);
    return rows.map((r) => view(r, total));
};
exports.listAssignments = listAssignments;

const getAssignment = async (sid, aid, uid) => {
    const [rows] = await db.query(`SELECT ${COLS(uid)} FROM assignments a WHERE a.id = ? AND a.study_id = ?`, [aid, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '과제를 찾을 수 없어요.');
    return view(rows[0], await memberCount(sid));
};

const body = (b) => {
    const due = String(b.dueAt || '').trim();
    const d = new Date(due);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(due) || isNaN(d)) {
        throw E(422, 'VALIDATION', '마감 일시 형식이 올바르지 않아요. 예: 2026-12-01T23:59:00+09:00');
    }
    return {
        title: str(b.title, 60, '과제 제목'),
        description: str(b.description, 3000, '설명', false),
        cautions: str(b.cautions, 1000, '주의사항', false),
        dueAt: d
    };
};

// GET /studies/:sid/assignments
exports.getAssignments = wrap(async (req, res) => {
    res.json(await listAssignments(req.params.sid, req.user.id));
});

// POST /studies/:sid/assignments (스터디장) — 구성원에게 알림
exports.createAssignment = wrap(async (req, res) => {
    const v = body(req.body || {});
    const sid = req.params.sid;
    const conn = await db.getConnection();
    let id;
    try {
        await conn.beginTransaction();
        const [r] = await conn.query(
            `INSERT INTO assignments (study_id, title, description, cautions, due_at, author_id) VALUES (?, ?, ?, ?, ?, ?)`,
            [sid, v.title, v.description, v.cautions, v.dueAt, req.user.id]
        );
        id = r.insertId;
        const [mems] = await conn.query(
            `SELECT user_id FROM study_members WHERE study_id = ? AND status = 'active' AND user_id <> ?`, [sid, req.user.id]);
        for (const m of mems) await notify(conn, m.user_id, sid, 'assignment', `새 과제가 등록됐어요: ${v.title}`, '#tasks');
        await conn.commit();
    } catch (e) {
        await conn.rollback();
        throw e;
    } finally {
        conn.release();
    }
    res.status(201).json(await getAssignment(sid, id, req.user.id));
});

// PATCH /studies/:sid/assignments/:aid (스터디장)
exports.updateAssignment = wrap(async (req, res) => {
    const aid = idParam(req.params.aid, '과제 ID');
    const cur = await getAssignment(req.params.sid, aid, req.user.id);
    const b = { ...cur, dueAt: new Date(cur.dueAt).toISOString(), ...(req.body || {}) };
    const v = body(b);
    await db.query(
        `UPDATE assignments SET title = ?, description = ?, cautions = ?, due_at = ? WHERE id = ?`,
        [v.title, v.description, v.cautions, v.dueAt, aid]
    );
    res.json(await getAssignment(req.params.sid, aid, req.user.id));
});

// DELETE /studies/:sid/assignments/:aid (스터디장) — 제출물·댓글 함께 삭제(FK·트리거)
exports.deleteAssignment = wrap(async (req, res) => {
    const [r] = await db.query('DELETE FROM assignments WHERE id = ? AND study_id = ?', [idParam(req.params.aid, '과제 ID'), req.params.sid]);
    if (!r.affectedRows) throw E(404, 'NOT_FOUND', '과제를 찾을 수 없어요.');
    res.json({ ok: true });
});

/* ---------- 제출 ---------- */
const subView = (s) => ({
    id: s.id, version: s.version, kind: s.kind, late: !!s.is_late,
    fileName: s.file_name, fileSize: Number(s.file_size), note: s.note, createdAt: s.created_at
});

// GET /studies/:sid/assignments/:aid — 상세 (블라인드 규칙 적용)
exports.getAssignmentDetail = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id;
    const aid = idParam(req.params.aid, '과제 ID');
    const assignment = await getAssignment(sid, aid, uid);
    const [subs] = await db.query(
        `SELECT * FROM submissions WHERE assignment_id = ? ORDER BY version DESC`, [aid]);
    const [mems] = await db.query(
        `SELECT sm.user_id AS userId, u.name FROM study_members sm JOIN users u ON u.id = sm.user_id
          WHERE sm.study_id = ? AND sm.status = 'active' ORDER BY sm.role = 'leader' DESC, sm.joined_at`, [sid]);

    const mine = subs.filter((s) => s.user_id === uid).map(subView);
    const status = mems.map((m) => {
        const ms = subs.filter((s) => s.user_id === m.userId);
        return { userId: m.userId, name: m.name, submitted: ms.length > 0, versions: ms.length, latestAt: ms[0] ? ms[0].created_at : null };
    });
    const out = {
        assignment, mine,
        submittedCount: status.filter((x) => x.submitted).length,
        total: status.length,
        submissions: []
    };
    if (req.studyRole === 'leader') out.status = status; // 누가 냈는지만 (내용은 마감 후)

    if (assignment.closed) {
        const [cc] = await db.query(
            `SELECT target_id AS id, COUNT(*) AS n FROM comments
              WHERE study_id = ? AND target_type = 'submission'
                AND target_id IN (SELECT id FROM submissions WHERE assignment_id = ?)
              GROUP BY target_id`, [sid, aid]);
        const cnt = new Map(cc.map((c) => [c.id, Number(c.n)]));
        out.submissions = status.filter((x) => x.submitted).map((x) => {
            const ms = subs.filter((s) => s.user_id === x.userId);
            return {
                userId: x.userId, name: x.name,
                latest: subView(ms[0]),
                versions: ms.map(subView),
                commentCount: ms.reduce((a, s) => a + (cnt.get(s.id) || 0), 0)
            };
        });
    }
    res.json(out);
});

// POST /studies/:sid/assignments/:aid/submissions — 제출 (새 버전)
exports.submit = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, b = req.body || {};
    const aid = idParam(req.params.aid, '과제 ID');
    const note = str(b.note, 500, '메모', false);
    const fileKey = b.fileKey ? String(b.fileKey) : null;
    if (!fileKey && !note) throw E(422, 'VALIDATION', '파일이나 메모 중 하나는 있어야 해요.');
    if (fileKey && !fileKey.startsWith(`studies/${sid}/submissions/${uid}/`)) {
        throw E(422, 'VALIDATION', '올바르지 않은 파일이에요. 다시 올려 주세요.');
    }
    const fileName = fileKey ? str(b.fileName, 200, '파일 이름') : null;
    const [r] = await db.query('CALL sp_submit_assignment(?, ?, ?, ?, ?, ?, ?)',
        [sid, uid, aid, fileKey, fileName, fileKey ? Number(b.fileSize) || 0 : 0, note]);
    const row = Array.isArray(r[0]) ? r[0][0] : null;
    res.status(201).json(row ? subView(row) : { ok: true });
});

const getSub = async (sid, id) => {
    const [rows] = await db.query(
        `SELECT s.*, (a.due_at <= UTC_TIMESTAMP()) AS closed
           FROM submissions s JOIN assignments a ON a.id = s.assignment_id
          WHERE s.id = ? AND a.study_id = ?`, [id, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '제출물을 찾을 수 없어요.');
    return rows[0];
};

// DELETE /studies/:sid/submissions/:id — 내 제출 버전 (마감 전만)
exports.deleteSubmission = wrap(async (req, res) => {
    const s = await getSub(req.params.sid, idParam(req.params.id, '제출물 ID'));
    if (s.user_id !== req.user.id) throw E(403, 'FORBIDDEN', '내 제출물만 삭제할 수 있어요.');
    if (s.closed) throw E(409, 'CLOSED', '마감 후에는 제출물을 삭제할 수 없어요.');
    await db.query('DELETE FROM submissions WHERE id = ?', [s.id]);
    res.json({ ok: true });
});

// GET /studies/:sid/submissions/:id/download-url
exports.submissionDownloadUrl = wrap(async (req, res) => {
    const s = await getSub(req.params.sid, idParam(req.params.id, '제출물 ID'));
    if (s.user_id !== req.user.id && !s.closed) throw E(403, 'BLIND_PERIOD', '마감 전에는 다른 사람의 제출물을 볼 수 없어요.');
    if (!s.file_key) throw E(404, 'NOT_FOUND', '파일이 없는 제출물이에요.');
    res.json({ url: await presignDownload(s.file_key, s.file_name), fileName: s.file_name, expiresIn: 300 });
});
