
const db = require('../config/database');
const requireMember = require('../middleware/requireMember');

const createResponse = () => ({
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
});

const runTest = async (name, test) => {
    try {
        await test();
        console.log(`[통과] ${name}`);
    } catch (error) {
        console.log(`[실패] ${name}: ${error.message}`);
    }
};

const testMember = async () => {
    const originalExecute = db.execute;

    try {
        // 1. 승인된 구성원
        await runTest('승인된 구성원은 통과', async () => {
            let queryCount = 0;

            db.execute = async () => {
                queryCount++;

                if (queryCount === 1) {
                    return [[{ id: 1 }]];
                }

                return [[{ role: 'member' }]];
            };

            const req = {
                params: { sid: '1' },
                user: { id: 10 }
            };

            const res = createResponse();
            let passed = false;

            await requireMember(req, res, () => {
                passed = true;
            });

            if (!passed || req.studyRole !== 'member') {
                throw new Error('구성원 인증에 실패했습니다.');
            }
        });

        // 2. 승인되지 않은 사용자
        await runTest('승인되지 않은 사용자는 403', async () => {
            let queryCount = 0;

            db.execute = async () => {
                queryCount++;

                if (queryCount === 1) {
                    return [[{ id: 1 }]];
                }

                return [[]];
            };

            const req = {
                params: { sid: '1' },
                user: { id: 10 }
            };

            const res = createResponse();

            await requireMember(req, res, () => {
                throw new Error('승인되지 않은 사용자가 통과했습니다.');
            });

            if (res.statusCode !== 403) {
                throw new Error('403 응답이 아닙니다.');
            }
        });

        // 3. 존재하지 않는 스터디
        await runTest('존재하지 않는 스터디는 404', async () => {
            db.execute = async () => [[]];

            const req = {
                params: { sid: '999' },
                user: { id: 10 }
            };

            const res = createResponse();

            await requireMember(req, res, () => {
                throw new Error('존재하지 않는 스터디가 통과했습니다.');
            });

            if (res.statusCode !== 404) {
                throw new Error('404 응답이 아닙니다.');
            }
        });

        // 4. 잘못된 스터디 ID
        await runTest('잘못된 스터디 ID는 422', async () => {
            const req = {
                params: { sid: 'abc' },
                user: { id: 10 }
            };

            const res = createResponse();

            await requireMember(req, res, () => {
                throw new Error('잘못된 스터디 ID가 통과했습니다.');
            });

            if (res.statusCode !== 422) {
                throw new Error('422 응답이 아닙니다.');
            }
        });

    } finally {
        db.execute = originalExecute;
    }
};

testMember();
