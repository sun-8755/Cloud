
const requireLeader = require('../middleware/requireLeader');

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

const testCases = [
    {
        name: '로그인하지 않은 사용자는 401',
        user: undefined,
        role: undefined,
        expected: 401
    },
    {
        name: '일반 구성원은 403',
        user: { id: 1 },
        role: 'member',
        expected: 403
    },
    {
        name: '스터디장은 다음 단계로 통과',
        user: { id: 1 },
        role: 'leader',
        expected: 200
    }
];

for (const test of testCases) {
    const req = {
        user: test.user,
        studyRole: test.role
    };

    const res = createResponse();
    let passed = false;

    requireLeader(req, res, () => {
        passed = true;
    });

    const success =
        test.expected === 200
            ? passed
            : !passed && res.statusCode === test.expected;

    console.log(
        success ? `[통과] ${test.name}` : `[실패] ${test.name}`
    );
}
