
const { validateSignup } = require('../utils/validation');

// 테스트할 회원가입 정보
const testCases = [
    {
        name: '정상적인 회원가입',
        data: {
            email: 'test@example.com',
            password: 'password123',
            name: '홍길동',
            bio: '안녕하세요!'
        }
    },
    {
        name: '이메일 누락',
        data: {
            password: 'password123',
            name: '홍길동'
        }
    },
    {
        name: '잘못된 이메일',
        data: {
            email: 'wrong-email',
            password: 'password123',
            name: '홍길동'
        }
    },
    {
        name: '짧은 비밀번호',
        data: {
            email: 'test@example.com',
            password: '1234',
            name: '홍길동'
        }
    },
    {
        name: '이름 누락',
        data: {
            email: 'test@example.com',
            password: 'password123',
            name: ''
        }
    },
    {
        name: '이름 10자 초과',
        data: {
            email: 'test@example.com',
            password: 'password123',
            name: '홍길동홍길동홍길동홍길동'
        }
    },
    {
        name: '자기소개 40자 초과',
        data: {
            email: 'test@example.com',
            password: 'password123',
            name: '홍길동',
            bio: '가나다라마바사'.repeat(6)
        }
    }
];

// 테스트 실행
testCases.forEach((test) => {
    const result = validateSignup(test.data);

    console.log(`[${test.name}]`);

    if (result === null) {
        console.log('검증 통과');
    } else {
        console.log('검증 실패:', result);
    }

    console.log('----------------------');
});
