
const jwt = require('jsonwebtoken');
const db = require('../config/database');
require('dotenv').config();

const authMiddleware = async (req, res, next) => {
    const authHeader = req.headers.authorization;

    // 1. 토큰 존재 여부 확인
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            error: {
                code: 'UNAUTHENTICATED',
                message: '로그인이 필요합니다.'
            }
        });
    }

    const token = authHeader.split(' ')[1];

    // 2. JWT 검증
    let decoded;

    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
        return res.status(401).json({
            error: {
                code: 'UNAUTHENTICATED',
                message: '로그인 정보가 유효하지 않습니다.'
            }
        });
    }

    // 3. DB에서 계정 활성 상태 확인
    try {
        const [users] = await db.execute(
            `SELECT id
             FROM users
             WHERE id = ? AND status = 'active'`,
            [decoded.id]
        );

        if (users.length === 0) {
            return res.status(401).json({
                error: {
                    code: 'UNAUTHENTICATED',
                    message: '로그인 정보를 확인할 수 없습니다.'
                }
            });
        }

        // 4. 다음 미들웨어에서 사용할 사용자 정보
        req.user = decoded;

        next();

    } catch (error) {
        next(error);
    }
};

module.exports = authMiddleware;
