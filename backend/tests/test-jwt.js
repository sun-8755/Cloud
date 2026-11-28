
require('dotenv').config();

const jwt = require('jsonwebtoken');
const generateToken = require('../utils/jwt');
// 임시 사용자 정보
const testUser = {
    id: 1,
    email: 'test@example.com'
};

// JWT 테스트
const testJWT = () => {
    // 1. 토큰 발급
    const token = generateToken(testUser);

    console.log('발급된 JWT 토큰:');
    console.log(token);

    // 2. 토큰 검증
    try {
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        console.log('\n토큰 검증 성공!');
        console.log('사용자 ID:', decoded.id);
        console.log('이메일:', decoded.email);
    } catch (error) {
        console.log('토큰 검증 실패:', error.message);
    }
};

testJWT();
