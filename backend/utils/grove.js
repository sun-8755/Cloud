/* ============================================================
   그로브 백엔드 공통 도우미
   - 오류 만들기 / 프로시저 오류 변환 / async 핸들러 감싸기
   - 한국 시간(KST) 날짜 계산
   - 입력값 검사
   - 출석 통계·배지 계산 (mock-server.js 의 stats() / badgeOf() 와 같은 규칙)
   ============================================================ */
const db = require('../config/database');

/* ---------- 오류 ---------- */
// errorMiddleware 가 statusCode·code·message 를 그대로 응답해요 (4xx 일 때)
const E = (statusCode, code, message) =>
    Object.assign(new Error(message), { statusCode, code });

// 프로시저가 SIGNAL SQLSTATE '45000' 으로 던진 오류 코드 → API 오류
const SQL_ERRORS = {
    STUDY_NOT_FOUND: [404, '스터디를 찾을 수 없어요.'],
    NOT_FOUND: [404, '요청한 정보를 찾을 수 없어요.'],
    NOT_MEMBER: [403, '이 스터디의 승인된 구성원만 이용할 수 있어요.'],
    NOT_LEADER: [403, '스터디장만 할 수 있어요.'],
    STUDY_FULL: [409, '스터디 정원이 가득 찼어요.'],
    STUDY_LIMIT: [403, '스터디장은 한 계정당 최대 3개까지 맡을 수 있어요.'],
    NOT_EVENT_DAY: [409, '출석은 모임이 있는 날에만 할 수 있어요.'],
    LEADER_CANNOT_LEAVE: [409, '스터디장은 탈퇴할 수 없어요. 먼저 스터디장을 양도하거나 스터디를 삭제해 주세요.'],
    VALIDATION: [422, '입력값을 확인해 주세요.']
};
const mapSqlError = (err) => {
    if (err && err.sqlState === '45000') {
        const code = String(err.sqlMessage || '').trim();
        if (SQL_ERRORS[code]) return E(SQL_ERRORS[code][0], code, SQL_ERRORS[code][1]);
    }
    return err;
};

// async 컨트롤러에서 던진 오류를 errorMiddleware 로 넘겨요
const wrap = (fn) => (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch((err) => next(mapSqlError(err)));

/* ---------- 날짜 (모두 한국 시간 기준) ---------- */
const KST_MS = 9 * 60 * 60 * 1000;
const today = () => new Date(Date.now() + KST_MS).toISOString().slice(0, 10);
const kstYmd = (d) => new Date(new Date(d).getTime() + KST_MS).toISOString().slice(0, 10);
const addDays = (s, n) => {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const monday = (s) => addDays(s, -((dow(s) + 6) % 7));

/* ---------- 입력값 검사 ---------- */
const str = (v, max, label, required = true) => {
    v = (v == null ? '' : String(v)).trim();
    if (required && !v) throw E(422, 'VALIDATION', `${label}을(를) 입력해 주세요.`);
    if (v.length > max) throw E(422, 'VALIDATION', `${label}은(는) ${max}자 이하로 입력해 주세요.`);
    return v;
};
const dateStr = (v, label) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || isNaN(new Date(v + 'T00:00:00Z'))) {
        throw E(422, 'VALIDATION', `${label} 형식이 올바르지 않아요.`);
    }
    return v;
};
const timeStr = (v, label) => {
    if (!/^\d{2}:\d{2}$/.test(v || '')) throw E(422, 'VALIDATION', `${label} 형식이 올바르지 않아요.`);
    return v;
};
const idParam = (v, label = 'ID') => {
    if (!/^\d+$/.test(String(v || ''))) throw E(422, 'VALIDATION', `올바른 ${label}가 아니에요.`);
    return Number(v);
};
const monthStr = (v) => (/^\d{4}-\d{2}$/.test(v || '') ? v : today().slice(0, 7));
// 'YYYY-MM' → [그 달 1일, 그 달 마지막 날]
const monthRange = (v) => {
    const mo = monthStr(v), [y, m] = mo.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    return [`${mo}-01`, addDays(next, -1)];
};

/* ---------- 이름 · 알림 · 스터디 ---------- */
// 작성자 이름: 활동 중인 구성원은 실명, 나간 사람은 '(탈퇴한 회원)'
const NAME_SQL = (alias) =>
    `COALESCE((SELECT n.display_name FROM v_member_names n
                WHERE n.study_id = ${alias}.study_id AND n.user_id = ${alias}.user_id), '(탈퇴한 회원)')`;

const notify = async (conn, userId, studyId, type, message, link = '') => {
    const [s] = await conn.query('SELECT name FROM studies WHERE id = ?', [studyId]);
    await conn.query(
        `INSERT INTO notifications (user_id, study_id, study_name, type, message, link)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, studyId, s[0] ? s[0].name : '', type, message.slice(0, 200), link]
    );
};

/* 댓글 @이름 언급: 글 안의 '@' 바로 뒤에 오는 구성원 이름을 찾아요.
   '@김민서님' 처럼 뒤에 글자가 붙어도 되도록, 이름이 겹치면 가장 긴 이름을 골라요. */
const findMentions = (content, members) => {
    const names = [...new Set(members.map((m) => m.name).filter(Boolean))].sort((a, b) => b.length - a.length);
    const hit = new Set();
    for (let i = content.indexOf('@'); i !== -1; i = content.indexOf('@', i + 1)) {
        const rest = content.slice(i + 1), n = names.find((x) => rest.startsWith(x));
        if (n) hit.add(n);
    }
    return members.filter((m) => hit.has(m.name));
};

// 새로 언급된 구성원에게 알림을 보내요 (나 자신, skip 목록, 이전 글에서 이미 언급된 사람은 제외)
const notifyMentions = async (sid, actorId, content, { prev = '', link = '', skip = [] } = {}) => {
    const [members] = await db.query(
        `SELECT sm.user_id AS userId, u.name FROM study_members sm JOIN users u ON u.id = sm.user_id
          WHERE sm.study_id = ? AND sm.status = 'active' AND u.status = 'active'`, [sid]);
    const before = new Set(findMentions(prev, members).map((m) => m.userId));
    const targets = findMentions(content, members)
        .filter((m) => m.userId !== actorId && !before.has(m.userId) && !skip.includes(m.userId));
    if (!targets.length) return 0;
    const actor = members.find((m) => m.userId === actorId);
    const flat = content.replace(/\s+/g, ' ').trim();
    const snippet = flat.length > 40 ? flat.slice(0, 40) + '…' : flat;
    for (const t of targets) {
        await notify(db, t.userId, sid, 'mention', `${actor ? actor.name : '누군가'}님이 댓글에서 회원님을 언급했어요: "${snippet}"`, link);
    }
    return targets.length;
};

const memberCount = async (sid) => {
    const [r] = await db.query(
        `SELECT COUNT(*) AS n FROM study_members WHERE study_id = ? AND status = 'active'`, [sid]);
    return Number(r[0].n);
};

const activeMember = async (sid, uid) => {
    const [r] = await db.query(
        `SELECT role FROM study_members WHERE study_id = ? AND user_id = ? AND status = 'active'`, [sid, uid]);
    return r[0] || null;
};

// /me/studies 와 같은 모양의 스터디 정보
const studyView = async (sid, uid) => {
    const [rows] = await db.query(
        `SELECT s.id, s.code, s.name, s.description, s.max_members AS maxMembers,
                (SELECT COUNT(*) FROM study_members x WHERE x.study_id = s.id AND x.status = 'active') AS memberCount,
                s.leader_id AS leaderId, lu.name AS leaderName,
                (SELECT role FROM study_members m WHERE m.study_id = s.id AND m.user_id = ? AND m.status = 'active') AS role
           FROM studies s JOIN users lu ON lu.id = s.leader_id
          WHERE s.id = ? AND s.status = 'active'`,
        [uid, sid]
    );
    if (!rows[0]) throw E(404, 'STUDY_NOT_FOUND', '스터디를 찾을 수 없어요.');
    return { ...rows[0], memberCount: Number(rows[0].memberCount) };
};

/* ---------- 출석 통계 · 배지 ---------- */
const STAGES = [[0, '씨앗'], [5, '새싹'], [20, '자라는 새싹'], [30, '피어나는 꽃'], [60, '만개한 꽃'], [70, '빛나는 꽃']];
const badgeOf = (p) => {
    let i = 0;
    STAGES.forEach((s, k) => { if (p >= s[0]) i = k; });
    const nx = STAGES[i + 1];
    return {
        points: p, stage: i, stageName: STAGES[i][1],
        nextName: nx ? nx[1] : '더 환한 빛',
        remaining: nx ? nx[0] - p : 10 - ((p - 70) % 10)
    };
};

// 스터디의 활동 중인 구성원 전체 통계를 한 번에 계산해요
const loadStats = async (sid) => {
    const T = today();
    const [members] = await db.query(
        `SELECT sm.user_id AS userId, sm.role, sm.joined_at AS joinedAt, u.name, u.bio
           FROM study_members sm JOIN users u ON u.id = sm.user_id
          WHERE sm.study_id = ? AND sm.status = 'active'
          ORDER BY sm.role = 'leader' DESC, sm.joined_at`,
        [sid]
    );
    const [events] = await db.query(
        `SELECT id, DATE_FORMAT(event_date, '%Y-%m-%d') AS date
           FROM events WHERE study_id = ? AND event_date <= ? AND attendance_required = 1
          ORDER BY event_date, start_time, id`,
        [sid, T]
    );
    const [att] = await db.query(
        `SELECT a.event_id AS eventId, a.user_id AS userId
           FROM attendance a JOIN events e ON e.id = a.event_id WHERE e.study_id = ? AND e.attendance_required = 1`,
        [sid]
    );
    const attended = new Set(att.map((a) => `${a.eventId}:${a.userId}`));
    const stats = new Map();
    for (const m of members) {
        const joined = kstYmd(m.joinedAt);
        let pts = 0, cnt = 0, total = 0, streak = 0, missRun = 0;
        for (const e of events) {
            if (e.date < joined) continue;
            const a = attended.has(`${e.id}:${m.userId}`);
            if (e.date === T && !a) continue; // 오늘 모임은 출석 전까지 결석으로 세지 않아요
            total++;
            if (a) { cnt++; pts++; streak++; missRun = 0; }
            else { pts = Math.max(0, pts - 1); streak = 0; missRun++; }
        }
        stats.set(m.userId, {
            points: pts, attended: cnt, meetings: total,
            rate: total ? Math.round((cnt / total) * 100) : null,
            streak, missRun, badge: badgeOf(pts)
        });
    }
    return { T, members, events, attended, stats };
};

// 공용 체크리스트 진행률
const sharedProgress = async (sid) => {
    const [[r]] = await db.query(
        `SELECT (SELECT COUNT(*) FROM checklist_shared WHERE study_id = ?) AS items,
                (SELECT COUNT(*) FROM study_members WHERE study_id = ? AND status = 'active') AS members,
                (SELECT COUNT(*) FROM checklist_shared_checks c
                   JOIN checklist_shared i ON i.id = c.item_id
                   JOIN study_members sm ON sm.study_id = i.study_id AND sm.user_id = c.user_id AND sm.status = 'active'
                  WHERE i.study_id = ?) AS done`,
        [sid, sid, sid]
    );
    const items = Number(r.items), n = Number(r.members), done = Number(r.done);
    if (!items || !n) return { percent: 0, done: 0, total: items };
    return { percent: Math.round((done / (items * n)) * 100), done, total: items * n };
};

// 학습 시간 합계
const studySeconds = async (sid, uid, from, to) => {
    const [[r]] = await db.query(
        `SELECT COALESCE(SUM(seconds), 0) AS s FROM study_logs
          WHERE study_id = ? AND user_id = ? AND log_date BETWEEN ? AND ?`,
        [sid, uid, from, to]
    );
    return Number(r.s);
};

module.exports = {
    db, E, wrap, mapSqlError,
    today, kstYmd, addDays, monday,
    str, dateStr, timeStr, idParam, monthStr, monthRange,
    NAME_SQL, notify, findMentions, notifyMentions, memberCount, activeMember, studyView,
    badgeOf, loadStats, sharedProgress, studySeconds
};
