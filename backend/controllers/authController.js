
const db = require('../config/database');
const { validateSignup } = require('../utils/validation');
const { hashPassword, comparePassword } = require('../utils/password');
const generateToken = require('../utils/jwt');

// 회원가입
const signup = async (req, res, next) => {
    try {
        const errorMessage = validateSignup(req.body);

        if (errorMessage) {
            return res.status(422).json({
                error: {
                    code: 'VALIDATION',
                    message: errorMessage
                }
            });
        }

        const email = req.body.email.trim().toLowerCase();
        const password = req.body.password;
        const name = req.body.name.trim();
        const bio = (req.body.bio || '').trim();

        // 비밀번호 암호화
        const passwordHash = await hashPassword(password);

        // DB에 회원 정보 저장
        const [result] = await db.execute(
            `INSERT INTO users (email, password_hash, name, bio)
             VALUES (?, ?, ?, ?)`,
            [email, passwordHash, name, bio]
        );

        const user = {
            id: result.insertId,
            email,
            name,
            bio
        };

        const token = generateToken(user);

        return res.status(201).json({
            token,
            user
        });

    } catch (error) {
        // 이메일 중복
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                error: {
                    code: 'EMAIL_TAKEN',
                    message: '이미 가입된 이메일입니다.'
                }
            });
        }

        next(error);
    }
};


// 로그인
const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (
            typeof email !== 'string' ||
            !email.trim() ||
            typeof password !== 'string' ||
            !password
        ) {
            return res.status(422).json({
                error: {
                    code: 'VALIDATION',
                    message: '이메일과 비밀번호를 입력해 주세요.'
                }
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // 이메일로 회원 조회
        const [rows] = await db.execute(
            `SELECT id, email, password_hash, name, bio, status
             FROM users
             WHERE email = ?`,
            [normalizedEmail]
        );

        // 회원이 없거나 탈퇴한 계정이면 로그인 거부
        if (rows.length === 0 || rows[0].status !== 'active') {
            return res.status(401).json({
                error: {
                    code: 'INVALID_CREDENTIALS',
                    message: '이메일 또는 비밀번호가 올바르지 않습니다.'
                }
            });
        }

        const foundUser = rows[0];

        // 비밀번호 비교
        const isPasswordCorrect = await comparePassword(
            password,
            foundUser.password_hash
        );

        if (!isPasswordCorrect) {
            return res.status(401).json({
                error: {
                    code: 'INVALID_CREDENTIALS',
                    message: '이메일 또는 비밀번호가 올바르지 않습니다.'
                }
            });
        }

        const user = {
            id: foundUser.id,
            email: foundUser.email,
            name: foundUser.name,
            bio: foundUser.bio
        };

        const token = generateToken(user);

        return res.status(200).json({
            token,
            user
        });

    } catch (error) {
        next(error);
    }
};

// 내 정보 조회
const getMe = async (req, res, next) => {
    try {
        const [rows] = await db.execute(
            `SELECT id, email, name, bio
             FROM users
             WHERE id = ? AND status = 'active'`,
            [req.user.id]
        );

        if (rows.length === 0) {
            return res.status(401).json({
                error: {
                    code: 'UNAUTHENTICATED',
                    message: '로그인 정보를 확인할 수 없습니다.'
                }
            });
        }

        return res.status(200).json(rows[0]);

    } catch (error) {
        next(error);
    }
};

module.exports = { signup, login, getMe };