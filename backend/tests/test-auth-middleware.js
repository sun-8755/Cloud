
require('dotenv').config();

const jwt = require('jsonwebtoken');
const db = require('../config/database');
const authMiddleware = require('../middleware/authMiddleware');

const createResponse = () => {
    return {
        statusCode: 200,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(data) {
            this.body = data;
            return this;
        }
    };
};

const createRequest = (token) => ({
    headers: token
        ? { authorization: `Bearer ${token}` }
        : {}
});

const createToken = () => {
    return jwt.sign(
        { id: 1, email: 'test@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
    );
};

const runTest = async (name, test) => {
    try {
        await test();
        console.log(`[통과] ${name}`);
    } catch (error) {
        console.log(`[실패] ${name}: ${error.message}`);
    }
};

const testAuthMiddleware = async () => {
    const originalExecute = db.execute;

    try {
        // 1. 토큰이 없는 경우
        await runTest('토큰이 없는 요청은 401', async () => {
            const req = createRequest(null);
            const res = createResponse();

            await authMiddleware(req, res, () => {
                throw new Error('인증을 통과하면 안 됩니다.');
            });

            if (res.statusCode !== 401) {
                throw new Error('401 응답이 아닙니다.');
            }
        });

        // 2. 잘못된 토큰
        await runTest('잘못된 토큰은 401', async () => {
            const req = createRequest('invalid.token.value');
            const res = createResponse();

            await authMiddleware(req, res, () => {
                throw new Error('인증을 통과하면 안 됩니다.');
            });

            if (res.statusCode !== 401) {
                throw new Error('401 응답이 아닙니다.');
            }
        });

        // 3. 활성 계정
        await runTest('활성 계정은 인증 통과', async () => {
            db.execute = async () => [[{ id: 1 }]];

            const req = createRequest(createToken());
            const res = createResponse();
            let passed = false;

            await authMiddleware(req, res, () => {
                passed = true;
            });

            if (!passed || req.user.id !== 1) {
                throw new Error('활성 계정 인증에 실패했습니다.');
            }
        });

        // 4. 탈퇴 계정
        await runTest('탈퇴 계정은 401', async () => {
            db.execute = async () => [[]];

            const req = createRequest(createToken());
            const res = createResponse();

            await authMiddleware(req, res, () => {
                throw new Error('탈퇴 계정이 인증을 통과했습니다.');
            });

            if (res.statusCode !== 401) {
                throw new Error('401 응답이 아닙니다.');
            }
        });

        // 5. DB 오류
        await runTest('DB 오류는 다음 오류 처리 단계로 전달', async () => {
            db.execute = async () => {
                throw new Error('TEST_DB_ERROR');
            };

            const req = createRequest(createToken());
            const res = createResponse();
            let receivedError = false;

            await authMiddleware(req, res, (error) => {
                if (error && error.message === 'TEST_DB_ERROR') {
                    receivedError = true;
                }
            });

            if (!receivedError) {
                throw new Error('DB 오류가 전달되지 않았습니다.');
            }
        });

    } finally {
        // 실제 DB 메서드 원상 복구
        db.execute = originalExecute;
    }
};

testAuthMiddleware();
