
// 회원가입 입력값 검증
const validateSignup = (data) => {

    // 입력 데이터가 객체인지 확인
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return '올바른 회원가입 정보가 필요합니다.';
    }

    const { email, password, name, bio } = data;

    // 필수 항목 확인
    if (!email || !password || !name) {
        return '이메일, 비밀번호, 이름은 필수 입력 항목입니다.';
    }

    // 이메일 형식 확인
    if (
        typeof email !== 'string' ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
        return '올바른 이메일 형식이 아닙니다.';
    }

    // 비밀번호 확인
    if (
        typeof password !== 'string' ||
        password.length < 8
    ) {
        return '비밀번호는 8자 이상이어야 합니다.';
    }

    // 이름 확인
    if (
        typeof name !== 'string' ||
        name.trim().length === 0 ||
        name.length > 10
    ) {
        return '이름은 공백만 입력할 수 없으며 10자 이하여야 합니다.';
    }

    // 자기소개 확인
    if (
        bio !== undefined &&
        (typeof bio !== 'string' || bio.length > 40)
    ) {
        return '자기소개는 40자 이하여야 합니다.';
    }

    return null;
};

module.exports = {
    validateSignup
};
