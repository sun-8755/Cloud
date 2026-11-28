
const db = require('../config/database');

const requireMember = async (req, res, next) => {
    try {
        const studyId = req.params.sid;
        const userId = req.user.id;

        // 스터디 ID 확인
        if (!/^\d+$/.test(String(studyId || ''))) {
            return res.status(422).json({
                error: {
                    code: 'VALIDATION',
                    message: '올바른 스터디 ID가 아닙니다.'
                }
            });
        }

        // 활성 상태의 스터디인지 확인
        const [studies] = await db.execute(
            `SELECT id
             FROM studies
             WHERE id = ? AND status = 'active'`,
            [studyId]
        );

        if (studies.length === 0) {
            return res.status(404).json({
                error: {
                    code: 'STUDY_NOT_FOUND',
                    message: '스터디를 찾을 수 없습니다.'
                }
            });
        }

        // 실제 승인된 구성원인지 확인
        const [members] = await db.execute(
            `SELECT sm.role
             FROM study_members sm
             JOIN users u ON u.id = sm.user_id
             WHERE sm.study_id = ?
               AND sm.user_id = ?
               AND sm.status = 'active'
               AND u.status = 'active'`,
            [studyId, userId]
        );

        if (members.length === 0) {
            return res.status(403).json({
                error: {
                    code: 'NOT_MEMBER',
                    message: '해당 스터디의 구성원이 아닙니다.'
                }
            });
        }

        // 다음 미들웨어에서 사용할 정보
        req.isStudyMember = true;
        req.studyRole = members[0].role;

        next();
    } catch (error) {
        next(error);
    }
};

module.exports = requireMember;
