const pool = require('../config/database');

// GET /api/v1/me/studies — 내가 속한 스터디 목록
exports.getMyStudies = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const [rows] = await pool.query(
      `SELECT s.id,
              s.code,
              s.name,
              s.description,
              s.max_members AS maxMembers,
              (SELECT COUNT(*) FROM study_members m2
                WHERE m2.study_id = s.id AND m2.status = 'active') AS memberCount,
              s.leader_id AS leaderId,
              u.name AS leaderName,
              sm.role
         FROM study_members sm
         JOIN studies s ON s.id = sm.study_id
         JOIN users u   ON u.id = s.leader_id
        WHERE sm.user_id = ?
          AND sm.status = 'active'
          AND s.status = 'active'
        ORDER BY sm.joined_at DESC`,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    next(err);
  }
};
