/* 일정 · 출석 · 날짜 메모 (API_SPEC 3번) */
const {
    db, E, wrap, str, dateStr, timeStr, idParam, monthRange,
    NAME_SQL, memberCount, loadStats
} = require('../utils/grove');

/* ---------- 일정 ---------- */
const EVENT_COLS = (uid) => `
    e.id, e.title,
    DATE_FORMAT(e.event_date, '%Y-%m-%d') AS date,
    TIME_FORMAT(e.start_time, '%H:%i') AS startTime,
    TIME_FORMAT(e.end_time, '%H:%i') AS endTime,
    e.place, e.description,
    e.attendance_required AS attendanceRequired,
    EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = e.id AND a.user_id = ${Number(uid)}) AS myAttended,
    (SELECT COUNT(*) FROM attendance a WHERE a.event_id = e.id) AS attendedCount`;

// 다른 컨트롤러(대시보드)에서도 써요
const listEvents = async (sid, uid, from, to) => {
    const [rows] = await db.query(
        `SELECT ${EVENT_COLS(uid)} FROM events e
          WHERE e.study_id = ? AND e.event_date BETWEEN ? AND ?
          ORDER BY e.event_date, e.start_time, e.id`,
        [sid, from, to]
    );
    const mc = await memberCount(sid);
    return rows.map((r) => ({ ...r, attendanceRequired: !!r.attendanceRequired, myAttended: !!r.myAttended, attendedCount: Number(r.attendedCount), memberCount: mc }));
};
exports.listEvents = listEvents;

const getEvent = async (sid, eid, uid) => {
    const [rows] = await db.query(`SELECT ${EVENT_COLS(uid)} FROM events e WHERE e.id = ? AND e.study_id = ?`, [eid, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '일정을 찾을 수 없어요.');
    return { ...rows[0], attendanceRequired: !!rows[0].attendanceRequired, myAttended: !!rows[0].myAttended, attendedCount: Number(rows[0].attendedCount), memberCount: await memberCount(sid) };
};

// 출석 체크 여부: 값을 안 보내면 기존처럼 '출석 필요'로 저장해요
const boolVal = (v, def) => (v === undefined || v === null || v === '' ? def : v === true || v === 1 || v === 'true' || v === '1');

// 시간은 선택 사항이에요: 둘 다 비움 / 시작만 / 시작+종료 모두 가능
const eventBody = (b) => {
    const startTime = b.startTime ? timeStr(b.startTime, '시작 시간') : null;
    const endTime = b.endTime ? timeStr(b.endTime, '종료 시간') : null;
    if (endTime && !startTime) throw E(422, 'VALIDATION', '종료 시간만 입력할 수는 없어요. 시작 시간도 입력해 주세요.');
    if (startTime && endTime && endTime <= startTime) throw E(422, 'VALIDATION', '종료 시간은 시작 시간보다 늦어야 해요.');
    return {
        title: str(b.title, 40, '일정 제목'),
        date: dateStr(b.date, '날짜'),
        startTime,
        endTime,
        place: str(b.place, 80, '장소', false),
        description: str(b.description, 300, '설명', false),
        attendanceRequired: boolVal(b.attendanceRequired, true)
    };
};

// GET /studies/:sid/events?month=YYYY-MM
exports.getEvents = wrap(async (req, res) => {
    const [from, to] = monthRange(req.query.month);
    res.json(await listEvents(req.params.sid, req.user.id, from, to));
});

// POST /studies/:sid/events (스터디장)
exports.createEvent = wrap(async (req, res) => {
    const v = eventBody(req.body || {});
    const [r] = await db.query(
        `INSERT INTO events (study_id, title, event_date, start_time, end_time, place, description, attendance_required)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.params.sid, v.title, v.date, v.startTime, v.endTime, v.place, v.description, v.attendanceRequired ? 1 : 0]
    );
    res.status(201).json(await getEvent(req.params.sid, r.insertId, req.user.id));
});

// PATCH /studies/:sid/events/:eid (스터디장)
exports.updateEvent = wrap(async (req, res) => {
    const eid = idParam(req.params.eid, '일정 ID');
    const cur = await getEvent(req.params.sid, eid, req.user.id);
    const v = eventBody({ ...cur, ...(req.body || {}) });
    await db.query(
        `UPDATE events SET title = ?, event_date = ?, start_time = ?, end_time = ?, place = ?, description = ?, attendance_required = ?
          WHERE id = ? AND study_id = ?`,
        [v.title, v.date, v.startTime, v.endTime, v.place, v.description, v.attendanceRequired ? 1 : 0, eid, req.params.sid]
    );
    res.json(await getEvent(req.params.sid, eid, req.user.id));
});

// DELETE /studies/:sid/events/:eid (스터디장) — 출석 기록은 FK 로 함께 삭제
exports.deleteEvent = wrap(async (req, res) => {
    const [r] = await db.query('DELETE FROM events WHERE id = ? AND study_id = ?', [idParam(req.params.eid, '일정 ID'), req.params.sid]);
    if (!r.affectedRows) throw E(404, 'NOT_FOUND', '일정을 찾을 수 없어요.');
    res.json({ ok: true });
});

// 출석 가능 시간: 모임 시작 시간 전후 몇 분 (시작 시간이 없는 일정은 당일 언제든)
const CHECKIN_WINDOW_MIN = 5;
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fromMin = (m) => `${String(Math.floor(((m + 1440) % 1440) / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;

// POST /studies/:sid/events/:eid/attendance — 내 출석 체크
exports.checkIn = wrap(async (req, res) => {
    const eid = idParam(req.params.eid, '일정 ID');
    const ev = await getEvent(req.params.sid, eid, req.user.id);
    if (!ev.attendanceRequired) throw E(409, 'NO_ATTENDANCE', '출석 체크가 없는 일정이에요.');
    if (ev.startTime && !ev.myAttended) {
        const nowKst = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(11, 16); // 한국 시간 HH:mm
        const diff = toMin(nowKst) - toMin(ev.startTime);
        if (Math.abs(diff) > CHECKIN_WINDOW_MIN) {
            const from = fromMin(toMin(ev.startTime) - CHECKIN_WINDOW_MIN), to = fromMin(toMin(ev.startTime) + CHECKIN_WINDOW_MIN);
            throw E(409, 'NOT_CHECKIN_TIME', `출석은 모임 시작 시간 전후 ${CHECKIN_WINDOW_MIN}분(${from}~${to})에만 할 수 있어요.`);
        }
    }
    await db.query('CALL sp_check_in(?, ?, ?)', [req.params.sid, req.user.id, eid]); // 당일 확인·중복 방지
    const { stats } = await loadStats(req.params.sid);
    res.json(stats.get(req.user.id));
});

// GET /studies/:sid/events/:eid/attendance (스터디장) — 일정별 출석 현황
exports.getAttendance = wrap(async (req, res) => {
    const eid = idParam(req.params.eid, '일정 ID');
    await getEvent(req.params.sid, eid, req.user.id);
    const [rows] = await db.query(
        `SELECT sm.user_id AS userId, u.name, a.checked_at AS at
           FROM study_members sm
           JOIN users u ON u.id = sm.user_id
           LEFT JOIN attendance a ON a.event_id = ? AND a.user_id = sm.user_id
          WHERE sm.study_id = ? AND sm.status = 'active'
          ORDER BY sm.role = 'leader' DESC, sm.joined_at`,
        [eid, req.params.sid]
    );
    res.json(rows.map((r) => ({ userId: r.userId, name: r.name, attended: !!r.at, at: r.at || null })));
});

/* ---------- 날짜 메모 (12/01 변경: 내가 쓴 메모는 나만 볼 수 있어요) ---------- */
const MEMO_COLS = `
    m.id, DATE_FORMAT(m.memo_date, '%Y-%m-%d') AS date, m.user_id AS userId,
    ${NAME_SQL('m')} AS userName, m.content, m.created_at AS createdAt,
    (m.updated_at IS NOT NULL) AS edited`;
const memoView = (r) => ({ ...r, edited: !!r.edited });

const getMemo = async (sid, mid) => {
    const [rows] = await db.query(`SELECT ${MEMO_COLS} FROM memos m WHERE m.id = ? AND m.study_id = ?`, [mid, sid]);
    if (!rows[0]) throw E(404, 'NOT_FOUND', '메모를 찾을 수 없어요.');
    return memoView(rows[0]);
};

// GET /studies/:sid/memos?month=YYYY-MM
exports.getMemos = wrap(async (req, res) => {
    const [from, to] = monthRange(req.query.month);
    const [rows] = await db.query(
        `SELECT ${MEMO_COLS} FROM memos m
          WHERE m.study_id = ? AND m.user_id = ? AND m.memo_date BETWEEN ? AND ?
          ORDER BY m.created_at, m.id`,
        [req.params.sid, req.user.id, from, to]
    );
    res.json(rows.map(memoView));
});

// POST /studies/:sid/memos {date, content}
exports.createMemo = wrap(async (req, res) => {
    const b = req.body || {};
    const date = dateStr(b.date, '날짜'), content = str(b.content, 500, '메모');
    const [r] = await db.query(
        'INSERT INTO memos (study_id, memo_date, user_id, content) VALUES (?, ?, ?, ?)',
        [req.params.sid, date, req.user.id, content]
    );
    res.status(201).json(await getMemo(req.params.sid, r.insertId));
});

// PATCH /studies/:sid/memos/:mid — 내 메모만
exports.updateMemo = wrap(async (req, res) => {
    const mid = idParam(req.params.mid, '메모 ID');
    const m = await getMemo(req.params.sid, mid);
    if (m.userId !== req.user.id) throw E(403, 'FORBIDDEN', '내가 쓴 메모만 수정할 수 있어요.');
    const content = str((req.body || {}).content, 500, '메모');
    await db.query('UPDATE memos SET content = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', [content, mid]);
    res.json(await getMemo(req.params.sid, mid));
});

// DELETE /studies/:sid/memos/:mid — 내 메모만 (메모는 개인용이라 스터디장도 남의 메모는 못 봐요)
exports.deleteMemo = wrap(async (req, res) => {
    const mid = idParam(req.params.mid, '메모 ID');
    const m = await getMemo(req.params.sid, mid);
    if (m.userId !== req.user.id) throw E(403, 'FORBIDDEN', '내가 쓴 메모만 삭제할 수 있어요.');
    await db.query('DELETE FROM memos WHERE id = ?', [mid]);
    res.json({ ok: true });
});

