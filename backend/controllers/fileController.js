/* 자료실 · 파일 업로드 준비(presign) · 댓글 (API_SPEC 6·7·8번) */
const { db, E, wrap, str, idParam, NAME_SQL, notify, notifyMentions } = require('../utils/grove');

// 알림을 눌렀을 때 그 댓글로 바로 이동하는 주소: #화면:과제ID:대상종류:대상ID:댓글ID
//   (프론트 app.js 의 go() 가 이 모양을 읽어서 해당 글을 열고 댓글로 스크롤해요)
const cmLink = (type, aid, tid, cid) => `#${type === 'file' ? 'files' : 'tasks'}:${aid || 0}:${type}:${tid}:${cid}`;
const { presignUpload, presignDownload } = require('../utils/s3');

const MAX_FILE = 50 * 1024 * 1024;

/* ---------- 자료실 ---------- */
const label = (f) => (f.type === 'link'
    ? '링크'
    : ((f.fileName || '').match(/\.([a-z0-9]{1,4})$/i) || [0, '파일'])[1].toUpperCase());

const COLS = `
    f.id, f.type, f.title, f.file_name AS fileName, f.size, f.url, f.description,
    f.user_id AS userId, ${NAME_SQL('f')} AS userName, f.created_at AS createdAt,
    (SELECT COUNT(*) FROM comments c WHERE c.target_type = 'file' AND c.target_id = f.id) AS commentCount`;
const view = (r) => ({ ...r, label: label(r), size: Number(r.size), commentCount: Number(r.commentCount) });

const getFile = async (sid, fid) => {
    const [rows] = await db.query(`SELECT ${COLS}, f.file_key AS fileKey FROM files f WHERE f.id = ? AND f.study_id = ?`, [fid, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '자료를 찾을 수 없어요.');
    return rows[0];
};
const strip = (f) => { const { fileKey, ...rest } = view(f); return rest; };

const checkKey = (key, sid, uid, kind) => {
    if (!String(key || '').startsWith(`studies/${sid}/${kind}/${uid}/`)) {
        throw E(422, 'VALIDATION', '올바르지 않은 파일이에요. 다시 올려 주세요.');
    }
};

// GET /studies/:sid/files?q=&type=
exports.getFiles = wrap(async (req, res) => {
    const q = String(req.query.q || '').toLowerCase(), t = String(req.query.type || '').toLowerCase();
    const [rows] = await db.query(`SELECT ${COLS} FROM files f WHERE f.study_id = ? ORDER BY f.created_at DESC, f.id DESC`, [req.params.sid]);
    res.json(rows.map(view).filter((f) =>
        (!q || f.title.toLowerCase().includes(q)) &&
        (!t || (t === 'link' ? f.type === 'link' : f.label.toLowerCase() === t))));
});

// POST /studies/:sid/files — 파일 또는 링크 등록
exports.createFile = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, b = req.body || {};
    const type = b.type === 'link' ? 'link' : 'file';
    const title = str(b.title, 80, '자료 이름'), description = str(b.description, 500, '설명', false);
    let fileKey = null, fileName = null, size = 0, url = null;
    if (type === 'link') {
        if (!/^https?:\/\/\S+$/.test(b.url || '') || b.url.length > 500) throw E(422, 'VALIDATION', '링크는 http:// 또는 https:// 로 시작해야 해요.');
        url = b.url;
    } else {
        checkKey(b.fileKey, sid, uid, 'files');
        fileKey = b.fileKey; fileName = str(b.fileName, 200, '파일 이름'); size = Number(b.size) || 0;
    }
    const [r] = await db.query(
        `INSERT INTO files (study_id, user_id, type, title, file_key, file_name, size, url, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sid, uid, type, title, fileKey, fileName, size, url, description]
    );
    res.status(201).json(strip(await getFile(sid, r.insertId)));
});

// PATCH /studies/:sid/files/:fid — 올린 사람만
exports.updateFile = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, b = req.body || {};
    const fid = idParam(req.params.fid, '자료 ID');
    const f = await getFile(sid, fid);
    if (f.userId !== uid) throw E(403, 'FORBIDDEN', '내가 올린 자료만 수정할 수 있어요.');
    const title = b.title !== undefined ? str(b.title, 80, '자료 이름') : f.title;
    const description = b.description !== undefined ? str(b.description, 500, '설명', false) : f.description;
    let { fileKey, fileName, size, url } = f;
    if (f.type === 'file' && b.fileKey) {
        checkKey(b.fileKey, sid, uid, 'files');
        fileKey = b.fileKey; fileName = str(b.fileName, 200, '파일 이름'); size = Number(b.size) || 0;
    }
    if (f.type === 'link' && b.url !== undefined) {
        if (!/^https?:\/\/\S+$/.test(b.url) || b.url.length > 500) throw E(422, 'VALIDATION', '링크 형식을 확인해 주세요.');
        url = b.url;
    }
    await db.query(
        `UPDATE files SET title = ?, description = ?, file_key = ?, file_name = ?, size = ?, url = ? WHERE id = ?`,
        [title, description, fileKey, fileName, size, url, fid]
    );
    res.json(strip(await getFile(sid, fid)));
});

// DELETE /studies/:sid/files/:fid — 올린 사람 또는 스터디장 (댓글은 트리거로 함께 삭제)
exports.deleteFile = wrap(async (req, res) => {
    const f = await getFile(req.params.sid, idParam(req.params.fid, '자료 ID'));
    if (f.userId !== req.user.id && req.studyRole !== 'leader') throw E(403, 'FORBIDDEN', '내가 올린 자료만 삭제할 수 있어요.');
    await db.query('DELETE FROM files WHERE id = ?', [f.id]);
    res.json({ ok: true });
});

// GET /studies/:sid/files/:fid/download-url
exports.fileDownloadUrl = wrap(async (req, res) => {
    const f = await getFile(req.params.sid, idParam(req.params.fid, '자료 ID'));
    if (f.type === 'link') return res.json({ url: f.url, fileName: null, expiresIn: 0 });
    res.json({ url: await presignDownload(f.fileKey, f.fileName), fileName: f.fileName, expiresIn: 300 });
});

// POST /studies/:sid/uploads/presign {fileName, size, contentType, purpose}
exports.presign = wrap(async (req, res) => {
    const b = req.body || {}, size = Number(b.size) || 0;
    const name = str(b.fileName, 200, '파일 이름');
    if (size > MAX_FILE) throw E(413, 'TOO_LARGE', '파일은 50MB 이하만 올릴 수 있어요.');
    const kind = b.purpose === 'submission' ? 'submissions' : 'files';
    const safe = name.replace(/[^\w.\-가-힣]/g, '_');
    const key = `studies/${req.params.sid}/${kind}/${req.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
    const contentType = String(b.contentType || 'application/octet-stream');
    res.json({ uploadUrl: await presignUpload(key, contentType), fileKey: key, expiresIn: 300 });
});

/* ---------- 댓글 ---------- */
const CM_COLS = `
    c.id, c.target_type AS targetType, c.target_id AS targetId, c.user_id AS userId, ${NAME_SQL('c')} AS userName, c.content,
    c.created_at AS createdAt, (c.updated_at IS NOT NULL) AS edited`;
const cmView = (r, me) => ({ ...r, edited: !!r.edited, mine: r.userId === me });

// 댓글 대상 확인 (제출물은 마감 후에만)
const checkTarget = async (sid, type, id) => {
    const tid = idParam(id, '대상 ID');
    if (type === 'file') {
        const [r] = await db.query('SELECT id FROM files WHERE id = ? AND study_id = ?', [tid, sid]);
        if (!r[0]) throw E(404, 'NOT_FOUND', '자료를 찾을 수 없어요.');
    } else if (type === 'assignment') {
        const [r] = await db.query('SELECT id FROM assignments WHERE id = ? AND study_id = ?', [tid, sid]);
        if (!r[0]) throw E(404, 'NOT_FOUND', '과제를 찾을 수 없어요.');
    } else if (type === 'submission') {
        const [r] = await db.query(
            `SELECT s.user_id, s.assignment_id, (a.due_at <= UTC_TIMESTAMP()) AS closed FROM submissions s
               JOIN assignments a ON a.id = s.assignment_id WHERE s.id = ? AND a.study_id = ?`, [tid, sid]);
        if (!r[0]) throw E(404, 'NOT_FOUND', '제출물을 찾을 수 없어요.');
        if (!r[0].closed) throw E(403, 'BLIND_PERIOD', '피드백 댓글은 마감 후에 남기고 볼 수 있어요.');
        return { tid, owner: r[0].user_id, aid: r[0].assignment_id };
    } else {
        throw E(422, 'VALIDATION', 'targetType 은 file, assignment, submission 중 하나예요.');
    }
    return { tid, aid: type === 'assignment' ? tid : 0 };
};

const getComment = async (sid, id, me) => {
    const [rows] = await db.query(`SELECT ${CM_COLS} FROM comments c WHERE c.id = ? AND c.study_id = ?`, [id, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '댓글을 찾을 수 없어요.');
    return cmView(rows[0], me);
};

// GET /studies/:sid/comments?targetType=&targetId=
exports.getComments = wrap(async (req, res) => {
    const type = req.query.targetType, { tid } = await checkTarget(req.params.sid, type, req.query.targetId);
    const [rows] = await db.query(
        `SELECT ${CM_COLS} FROM comments c WHERE c.study_id = ? AND c.target_type = ? AND c.target_id = ?
          ORDER BY c.created_at, c.id`, [req.params.sid, type, tid]);
    res.json(rows.map((r) => cmView(r, req.user.id)));
});

// POST /studies/:sid/comments {targetType, targetId, content}
exports.createComment = wrap(async (req, res) => {
    const sid = req.params.sid, b = req.body || {};
    const { tid, owner, aid } = await checkTarget(sid, b.targetType, b.targetId);
    const content = str(b.content, 1000, '댓글');
    const [r] = await db.query(
        `INSERT INTO comments (study_id, target_type, target_id, user_id, content) VALUES (?, ?, ?, ?, ?)`,
        [sid, b.targetType, tid, req.user.id, content]);
    const link = cmLink(b.targetType, aid, tid, r.insertId), fed = owner && owner !== req.user.id;
    if (fed) {
        const [[u]] = await db.query('SELECT name FROM users WHERE id = ?', [req.user.id]);
        await notify(db, owner, sid, 'feedback', `${u.name}님이 내 제출물에 피드백을 남겼어요.`, link);
    }
    // @이름 언급 알림 (제출물 주인은 위에서 피드백 알림을 받았으니 한 번만)
    await notifyMentions(sid, req.user.id, content, { link, skip: fed ? [owner] : [] });
    res.status(201).json(await getComment(sid, r.insertId, req.user.id));
});

// PATCH /studies/:sid/comments/:id — 내 댓글만
exports.updateComment = wrap(async (req, res) => {
    const id = idParam(req.params.id, '댓글 ID');
    const c = await getComment(req.params.sid, id, req.user.id);
    if (!c.mine) throw E(403, 'FORBIDDEN', '내가 쓴 댓글만 수정할 수 있어요.');
    const content = str((req.body || {}).content, 1000, '댓글');
    await db.query('UPDATE comments SET content = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', [content, id]);
    // 수정하면서 새로 언급한 사람에게만 알림
    const t = await checkTarget(req.params.sid, c.targetType, c.targetId);
    await notifyMentions(req.params.sid, req.user.id, content, { prev: c.content, link: cmLink(c.targetType, t.aid, t.tid, id) });
    res.json(await getComment(req.params.sid, id, req.user.id));
});

// DELETE /studies/:sid/comments/:id — 내 댓글 (스터디장은 모두)
exports.deleteComment = wrap(async (req, res) => {
    const id = idParam(req.params.id, '댓글 ID');
    const c = await getComment(req.params.sid, id, req.user.id);
    if (!c.mine && req.studyRole !== 'leader') throw E(403, 'FORBIDDEN', '내가 쓴 댓글만 삭제할 수 있어요.');
    await db.query('DELETE FROM comments WHERE id = ?', [id]);
    res.json({ ok: true });
});
