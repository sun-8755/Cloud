
require('dotenv').config();

const { hashPassword, comparePassword } = require('../utils/password');
const generateToken = require('../utils/jwt');

// 임시 사용자 정보
const testUser = {
    id: 1,
    email: 'test@example.com',
    password: 'password123'
};

const testLogin = async () => {
    // 1. 회원가입 시 저장된 비밀번호라고 가정
    const hashedPassword = await hashPassword(testUser.password);

    console.log('암호화된 비밀번호 생성 완료!');

    // 2. 올바른 비밀번호 입력
    const correctPassword = await comparePassword(
        'password123',
        hashedPassword
    );

    console.log('\n[올바른 비밀번호 입력]');
    console.log('비밀번호 일치:', correctPassword);

    // 3. 잘못된 비밀번호 입력
    const wrongPassword = await comparePassword(
        'wrongpassword',
        hashedPassword
    );

    console.log('\n[잘못된 비밀번호 입력]');
    console.log('비밀번호 일치:', wrongPassword);

    // 4. 비밀번호가 일치하면 JWT 발급
    if (correctPassword) {
        const token = generateToken(testUser);

        console.log('\n[JWT 발급]');
        console.log('로그인 성공!');
        console.log('JWT 발급 완료!');
        console.log('토큰:', token);
    }

    // 5. 잘못된 비밀번호로 로그인 시도
    if (!wrongPassword) {
        console.log('\n[로그인 실패]');
        console.log('이메일 또는 비밀번호가 올바르지 않습니다.');
    }
};

testLogin().catch((error) => {
    console.error('로그인 테스트 오류:', error);
});
