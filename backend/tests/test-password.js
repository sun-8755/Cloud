
const {
    hashPassword,
    comparePassword
} = require('../utils/password');

const testPassword = async () => {
    const password = '12345678';

    // 1. 비밀번호 암호화
    const hashedPassword = await hashPassword(password);

    console.log('원래 비밀번호:', password);
    console.log('암호화된 비밀번호:', hashedPassword);

    // 2. 올바른 비밀번호 비교
    const isMatch = await comparePassword(
        password,
        hashedPassword
    );

    console.log('올바른 비밀번호 확인:', isMatch);

    // 3. 잘못된 비밀번호 비교
    const isWrongMatch = await comparePassword(
        '87654321',
        hashedPassword
    );

    console.log('잘못된 비밀번호 확인:', isWrongMatch);
};

testPassword();
