/* 집중 타이머 · 대시보드 · 주간 리포트 · 참여 저하 알림 · 응원 (API_SPEC 10번)
   계산 규칙은 프론트 mock-server.js 의 alertsOf() / weekOf() / sharedProgress() 와 같아요. */
const {
    db, E, wrap, today, kstYmd, addDays, monday, str, dateStr, idParam,
    loadStats, sharedProgress, studySeconds, activeMember, notify
} = require('../utils/grove');
const { listEvents } = require('./eventController');
const { listNotices } = require('./noticeController');
const { listAssignments } = require('./assignmentController');

/* ---------- 학습 타이머 ---------- */

// POST /studies/:sid/study-logs {seconds, startedAt?}
exports.createStudyLog = wrap(async (req, res) => {
    const b = req.body || {}, s = Math.floor(Number(b.seconds));
    if (!(s >= 1 && s <= 86400)) throw E(422, 'VALIDATION', '기록 시간은 1초~24시간이에요.');
    const started = b.startedAt && !isNaN(new Date(b.startedAt)) ? new Date(b.startedAt) : new Date();
    await db.query(
        'INSERT INTO study_logs (study_id, user_id, log_date, seconds, started_at) VALUES (?, ?, ?, ?, ?)',
        [req.params.sid, req.user.id, today(), s, started]);
    res.status(201).json({ ok: true });
});

// GET /studies/:sid/study-logs/summary
exports.getStudyLogSummary = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, T = today();
    res.json({
        todaySeconds: await studySeconds(sid, uid, T, T),
        weekSeconds: await studySeconds(sid, uid, monday(T), T),
        totalSeconds: await studySeconds(sid, uid, '1000-01-01', '9999-12-31')
    });
});

/* ---------- 참여 저하 알림 ---------- */
const alertsOf = async (sid) => {
    const { T, members, events, attended, stats } = await loadStats(sid);
    const from = addDays(T, -13);
    const [closed] = await db.query(
        `SELECT a.id, a.due_at AS dueAt FROM assignments a
          WHERE a.study_id = ? AND a.due_at <= UTC_TIMESTAMP()`, [sid]);
    const recent = closed.filter((a) => kstYmd(a.dueAt) >= from);
    const [subs] = recent.length
        ? await db.query(`SELECT DISTINCT assignment_id AS aid, user_id AS uid FROM submissions WHERE assignment_id IN (?)`, [recent.map((a) => a.id)])
        : [[]];
    const submitted = new Set(subs.map((s) => `${s.aid}:${s.uid}`));
    const [logs] = await db.query(
        `SELECT user_id AS uid, SUM(seconds) AS s FROM study_logs
          WHERE study_id = ? AND log_date BETWEEN ? AND ? GROUP BY user_id`, [sid, addDays(T, -6), T]);
    const week = new Map(logs.map((l) => [l.uid, Number(l.s)]));

    const res = [];
    for (const m of members.filter((x) => x.role !== 'leader')) {
        const reasons = [], st = stats.get(m.userId), joined = kstYmd(m.joinedAt);
        const evs = events.filter((e) => e.date >= from && e.date < T && e.date >= joined);
        if (evs.length >= 2) {
            const a = evs.filter((e) => attended.has(`${e.id}:${m.userId}`)).length;
            const r = Math.round((a / evs.length) * 100);
            if (r < 50) reasons.push(`최근 2주 출석률 ${r}%`);
        }
        if (st.missRun >= 2) reasons.push(`연속 ${st.missRun}회 결석`);
        const miss = recent.filter((a) => !submitted.has(`${a.id}:${m.userId}`)).length;
        if (miss) reasons.push(`과제 미제출 ${miss}건`);
        if (!week.get(m.userId)) reasons.push('7일간 학습 기록 없음');
        if (reasons.length) res.push({ userId: m.userId, name: m.name, reasons, severity: reasons.length >= 2 ? 'high' : 'mid' });
    }
    return res.sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1));
};

// GET /studies/:sid/alerts (스터디장)
exports.getAlerts = wrap(async (req, res) => {
    res.json(await alertsOf(req.params.sid));
});

// POST /studies/:sid/members/:uid/nudge (스터디장) {message?}
exports.nudge = wrap(async (req, res) => {
    const sid = req.params.sid, uid = idParam(req.params.uid, '회원 ID');
    if (!(await activeMember(sid, uid))) throw E(404, 'NOT_FOUND', '스터디원을 찾을 수 없어요.');
    const [[s]] = await db.query('SELECT name FROM studies WHERE id = ?', [sid]);
    const msg = str((req.body || {}).message, 100, '메시지', false) || '스터디장이 응원을 보냈어요. 이번 모임에서 만나요!';
    await notify(db, uid, sid, 'nudge', `[${s.name}] ${msg}`);
    res.json({ ok: true });
});

/* ---------- 대시보드 ---------- */

// GET /studies/:sid/dashboard
exports.getDashboard = wrap(async (req, res) => {
    const sid = req.params.sid, uid = req.user.id, T = today(), mon = monday(T);
    const week = await listEvents(sid, uid, mon, addDays(mon, 6));
    const upcoming = await listEvents(sid, uid, T, '9999-12-31');
    // 오늘 출석해야 할 일정이 있으면 그걸 먼저 보여 줘요 (출석 없는 일정은 출석 버튼이 없어요)
    const todayEvs = week.filter((e) => e.date === T);
    const todayEvent = todayEvs.find((e) => e.attendanceRequired && !e.myAttended) || todayEvs[0] || null;
    const next = upcoming.find((e) => !(e.date === T && (e.myAttended || !e.attendanceRequired))) || null;
    const asg = await listAssignments(sid, uid);
    const { stats } = await loadStats(sid);
    const st = stats.get(uid);
    const out = {
        week: { start: mon, events: week },
        nextEvent: next,
        todayEvent,
        me: { badge: st.badge, attendanceRate: st.rate, attended: st.attended, meetings: st.meetings, streak: st.streak },
        group: await sharedProgress(sid),
        notices: await listNotices(sid, 3),
        assignments: asg.filter((a) => !a.closed).concat(asg.filter((a) => a.closed).slice(0, 1)).slice(0, 4),
        timer: {
            todaySeconds: await studySeconds(sid, uid, T, T),
            totalSeconds: await studySeconds(sid, uid, '1000-01-01', '9999-12-31')
        }
    };
    if (req.studyRole === 'leader') {
        const [[p]] = await db.query('SELECT COUNT(*) AS n FROM join_requests WHERE study_id = ?', [sid]);
        out.leader = { pendingRequests: Number(p.n), alerts: (await alertsOf(sid)).length };
    }
    res.json(out);
});

/* ---------- 주간 리포트 ---------- */

// GET /studies/:sid/reports/weekly?weekStart=YYYY-MM-DD
exports.getWeeklyReport = wrap(async (req, res) => {
    const sid = req.params.sid;
    const start = monday(req.query.weekStart ? dateStr(req.query.weekStart, '주 시작일') : today());
    const end = addDays(start, 6);
    const { T, members, events, attended } = await loadStats(sid);

    const [asgAll] = await db.query('SELECT id, due_at AS dueAt FROM assignments WHERE study_id = ?', [sid]);
    const asg = asgAll.filter((a) => { const d = kstYmd(a.dueAt); return d >= start && d <= end; });
    const [subs] = asg.length
        ? await db.query('SELECT DISTINCT assignment_id AS aid, user_id AS uid FROM submissions WHERE assignment_id IN (?)', [asg.map((a) => a.id)])
        : [[]];
    const submitted = new Set(subs.map((s) => `${s.aid}:${s.uid}`));
    const [logs] = await db.query(
        `SELECT user_id AS uid, DATE_FORMAT(log_date, '%Y-%m-%d') AS d, SUM(seconds) AS s FROM study_logs
          WHERE study_id = ? AND log_date BETWEEN ? AND ? GROUP BY user_id, log_date`, [sid, start, end]);
    const [personal] = await db.query(
        `SELECT user_id AS uid, done, DATE_FORMAT(done_at, '%Y-%m-%d') AS doneAt FROM checklist_personal WHERE study_id = ?`, [sid]);
    const [[items]] = await db.query('SELECT COUNT(*) AS n FROM checklist_shared WHERE study_id = ?', [sid]);
    const [checks] = await db.query(
        `SELECT c.user_id AS uid, COUNT(*) AS n FROM checklist_shared_checks c
           JOIN checklist_shared i ON i.id = c.item_id WHERE i.study_id = ? GROUP BY c.user_id`, [sid]);
    const sharedDone = new Map(checks.map((c) => [c.uid, Number(c.n)]));

    const all = members.map((m) => {
        const joined = kstYmd(m.joinedAt);
        const evs = events.filter((e) => e.date >= start && e.date <= end && e.date <= T && e.date >= joined);
        const att = evs.filter((e) => attended.has(`${e.id}:${m.userId}`)).length;
        const daily = Array.from({ length: 7 }, (_, i) => {
            const d = addDays(start, i);
            return logs.filter((l) => l.uid === m.userId && l.d === d).reduce((a, l) => a + Number(l.s), 0);
        });
        const mine = personal.filter((p) => p.uid === m.userId);
        return {
            userId: m.userId, name: m.name,
            attendance: { attended: att, meetings: evs.length, rate: evs.length ? Math.round((att / evs.length) * 100) : null },
            assignments: { submitted: asg.filter((a) => submitted.has(`${a.id}:${m.userId}`)).length, total: asg.length },
            studySeconds: daily.reduce((a, b) => a + b, 0),
            dailySeconds: daily,
            checklist: {
                personalDone: mine.filter((p) => p.done && p.doneAt >= start && p.doneAt <= end).length,
                personalOpen: mine.filter((p) => !p.done).length,
                sharedDone: sharedDone.get(m.userId) || 0,
                sharedTotal: Number(items.n)
            }
        };
    });

    const rates = all.map((x) => x.attendance.rate).filter((x) => x != null);
    const subT = all.reduce((a, x) => ({ sub: a.sub + x.assignments.submitted, total: a.total + x.assignments.total }), { sub: 0, total: 0 });
    const out = {
        weekStart: start, weekEnd: end,
        me: all.find((x) => x.userId === req.user.id),
        group: {
            avgAttendanceRate: rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null,
            totalStudySeconds: all.reduce((a, x) => a + x.studySeconds, 0),
            submissionRate: subT.total ? Math.round((subT.sub / subT.total) * 100) : null,
            sharedProgress: (await sharedProgress(sid)).percent
        }
    };
    if (req.studyRole === 'leader') out.members = all;
    res.json(out);
});
