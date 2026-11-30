/* 스터디 정보 · 구성원 · 양도 · 퇴출 · 탈퇴 · 삭제 (API_SPEC 2번) */
const { db, E, wrap, idParam, studyView, loadStats, activeMember } = require('../utils/grove');

// GET /studies/:sid — 스터디 정보 (내 role 포함)
exports.getStudy = wrap(async (req, res) => {
    res.json(await studyView(req.params.sid, req.user.id));
});

// GET /studies/:sid/members — 구성원 목록 + 출석·배지
exports.getMembers = wrap(async (req, res) => {
    const { members, stats } = await loadStats(req.params.sid);
    res.json(members.map((m) => {
        const st = stats.get(m.userId);
        return {
            userId: m.userId, name: m.name, bio: m.bio, role: m.role, joinedAt: m.joinedAt,
            attendanceRate: st.rate, attended: st.attended, meetings: st.meetings,
            streak: st.streak, badge: st.badge
        };
    }));
});

// POST /studies/:sid/transfer-leader — 스터디장 양도 {userId}
exports.transferLeader = wrap(async (req, res) => {
    const to = idParam(req.body && req.body.userId, '스터디원');
    if (to === req.user.id || !(await activeMember(req.params.sid, to))) {
        throw E(422, 'VALIDATION', '양도할 스터디원을 다시 선택해 주세요.');
    }
    await db.query('CALL sp_transfer_leader(?, ?, ?)', [req.params.sid, req.user.id, to]);
    res.json({ ok: true });
});

// DELETE /studies/:sid/members/:uid — 스터디원 퇴출
exports.kickMember = wrap(async (req, res) => {
    const uid = idParam(req.params.uid, '회원 ID');
    if (uid === req.user.id) {
        throw E(422, 'VALIDATION', '나 자신은 퇴출할 수 없어요. 스터디장을 양도하거나 스터디를 삭제해 주세요.');
    }
    if (!(await activeMember(req.params.sid, uid))) throw E(404, 'NOT_FOUND', '스터디원을 찾을 수 없어요.');
    await db.query('CALL sp_kick_member(?, ?, ?, NULL)', [req.params.sid, req.user.id, uid]);
    res.json({ ok: true });
});

// POST /studies/:sid/leave — 스터디 탈퇴 (본인)
exports.leaveStudy = wrap(async (req, res) => {
    await db.query('CALL sp_leave_study(?, ?)', [req.params.sid, req.user.id]);
    res.json({ ok: true });
});

// DELETE /studies/:sid — 스터디 삭제(해산)
exports.deleteStudy = wrap(async (req, res) => {
    await db.query('CALL sp_disband_study(?, ?)', [req.params.sid, req.user.id]);
    res.json({ ok: true });
});
