const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const { getMe } = require('../controllers/authController');

// 로그인한 사용자 정보 조회
router.get('/', authMiddleware, getMe);

module.exports = router;