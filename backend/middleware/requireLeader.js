
const requireLeader = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({
            error: {
                code: 'UNAUTHENTICATED',
                message: '로그인이 필요합니다.'
            }
        });
    }

    // requireMember에서 DB로 확인한 실제 역할 검사
    if (req.studyRole !== 'leader') {
        return res.status(403).json({
            error: {
                code: 'NOT_LEADER',
                message: '스터디장만 이용할 수 있는 기능입니다.'
            }
        });
    }

    next();
};

module.exports = requireLeader;
