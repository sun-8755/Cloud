
const bcrypt = require('bcrypt');

// 비밀번호 암호화
const hashPassword = async (password) => {
    const hashedPassword = await bcrypt.hash(password, 10);
    return hashedPassword;
};

// 입력한 비밀번호와 암호화된 비밀번호 비교
const comparePassword = async (password, hashedPassword) => {
    return await bcrypt.compare(password, hashedPassword);
};

module.exports = {
    hashPassword,
    comparePassword
};
