const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const requireMember = require('../middleware/requireMember');
const requireLeader = require('../middleware/requireLeader');

const {
    enterStudy,
    getJoinRequests,
    approveJoin,
    rejectJoin
} = require('../controllers/studyController');
const { createStudy } = require('../controllers/studyCreateController');

// 스터디 개설
router.post('/', authMiddleware, createStudy);

// 스터디 코드로 가입 신청
router.post('/enter', authMiddleware, enterStudy);

// 가입 대기 목록 조회 (스터디장만)
router.get(
    '/:sid/join-requests',
    authMiddleware,
    requireMember,
    requireLeader,
    getJoinRequests
);

// 가입 승인 (스터디장만)
router.post(
    '/:sid/join-requests/:uid/approve',
    authMiddleware,
    requireMember,
    requireLeader,
    approveJoin
);

// 가입 거절 (스터디장만)
router.post(
    '/:sid/join-requests/:uid/reject',
    authMiddleware,
    requireMember,
    requireLeader,
    rejectJoin
);

module.exports = router;
