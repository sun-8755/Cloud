
const express = require('express');
const errorMiddleware = require('./middleware/errorMiddleware');
const authRoutes = require('./routes/authRoutes');
const authMiddleware = require('./middleware/authMiddleware');
const requireMember = require('./middleware/requireMember');
const requireLeader = require('./middleware/requireLeader');
const db = require('./config/database');
const meRoutes = require('./routes/meRoutes');
const studyRoutes = require('./routes/studyRoutes');
const studyFeatureRoutes = require('./routes/studyFeatureRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();

// JSON 데이터 전달 설정
app.use(express.json());

// 인증 API 연결
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/me', meRoutes);
app.use('/api/v1/studies', studyRoutes);
app.use('/api/v1/studies', studyFeatureRoutes);
app.use('/api/v1/notifications', notificationRoutes);

// 기본 주소 접속
app.get('/', (req, res) => {
    res.send('Grove Backend Server');
});

// 테스트 API
app.get('/api/test', (req, res) => {
    res.json({
        message: 'Grove API 연결 성공!',
        status: 'success'
    });
});

// 서버 상태 확인 API
app.get('/api/v1/health', (req, res) => {
    res.status(200).json({
        status: 'success',
        message: 'GROVE 서버가 정상적으로 작동 중입니다.'
    });
});

// JWT 인증 테스트 API
app.get('/api/v1/test/protected', authMiddleware, (req, res) => {
    res.json({
        message: '인증에 성공했습니다!',
        user: {
            id: req.user.id,
            email: req.user.email
        }
    });
});

// 스터디 구성원 권한 테스트 API
app.get(
    '/api/v1/test/member',
    authMiddleware,
    (req, res, next) => {
        // DB 연결 전 임시 테스트
        req.isStudyMember = false;
        next();
    },
    requireMember,
    (req, res) => {
        res.json({
            message: '스터디 구성원 확인 성공!',
            user: req.user
        });
    }
);

// 스터디장 권한 테스트 API
app.get(
    '/api/v1/test/leader',
    authMiddleware,
    (req, res, next) => {
        // DB 연결 전이므로 임시 테스트
        req.isStudyMember = true;
        req.isStudyLeader = false;
        next();
    },
    requireMember,
    requireLeader,
    (req, res) => {
        res.json({
            message: '스터디장 권한 확인 성공!',
            user: req.user
        });
    }
);

// DB 연결 테스트
app.get('/api/v1/health/db', async (req, res) => {
    try {
        // DB 접속 정보가 없는 경우
        if (!process.env.DB_HOST || !process.env.DB_USER) {
            return res.status(503).json({
                status: 'not_configured',
                message: 'DB 접속 정보가 아직 설정되지 않았습니다.'
            });
        }

        // DB 연결 확인
        await db.execute('SELECT 1');

        return res.status(200).json({
            status: 'connected',
            message: 'GROVE 데이터베이스 연결 성공!'
        });

    } catch (error) {
        console.error('DB 연결 실패:', error.message);

        return res.status(503).json({
            status: 'disconnected',
            message: '데이터베이스 연결에 실패했습니다.'
        });
    }
});

// 공통 오류 처리
app.use(errorMiddleware);

// 서버 실행
app.listen(3000, () => {
    console.log('Grove 서버가 실행되었습니다!');
});
