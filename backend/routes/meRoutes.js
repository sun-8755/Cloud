const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const { getMe } = require('../controllers/authController');
const { getMyStudies } = require('../controllers/meController');

// 로그인한 사용자 정보 조회
router.get('/', authMiddleware, getMe);

// 내가 속한 스터디 목록 조회
router.get('/studies', authMiddleware, getMyStudies);

module.exports = router;
