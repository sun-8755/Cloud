const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const { getMe } = require('../controllers/authController');
const { getMyStudies, updateMe } = require('../controllers/meController');

// 로그인한 사용자 정보 조회
router.get('/', authMiddleware, getMe);

// 내 정보 수정
router.patch('/', authMiddleware, updateMe);

// 내가 속한 스터디 목록 조회
router.get('/studies', authMiddleware, getMyStudies);

module.exports = router;
