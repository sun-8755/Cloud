const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const { getNotifications, readAll, readOne } = require('../controllers/notificationController');

router.get('/', authMiddleware, getNotifications);
router.post('/read-all', authMiddleware, readAll);
router.post('/:id/read', authMiddleware, readOne);

module.exports = router;
