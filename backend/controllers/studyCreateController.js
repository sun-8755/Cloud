const pool = require('../config/database');

// 프로시저 오류 코드 → HTTP 상태 코드
const ERROR_STATUS = { STUDY_LIMIT: 403 };

// POST /api/v1/studies — 스터디 개설 (만든 사람이 스터디장)
exports.createStudy = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const name = String(req.body.name || '').trim();
    const maxMembers = Number(req.body.maxMembers);
    const description = String(req.body.description || '');

    if (!name || name.length > 20 ||
        !Number.isInteger(maxMembers) || maxMembers < 2 || maxMembers > 10 ||
        description.length > 200) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: '입력값을 확인해 주세요.' }
      });
    }

    await pool.query('CALL sp_create_study(?, ?, ?, ?)', [userId, name, maxMembers, description]);

    // 방금 만든 스터디를 /me/studies와 같은 형태로 응답
    const [rows] = await pool.query(
      `SELECT s.id, s.code, s.name, s.description,
              s.max_members AS maxMembers,
              (SELECT COUNT(*) FROM study_members m2
                WHERE m2.study_id = s.id AND m2.status = 'active') AS memberCount,
              s.leader_id AS leaderId,
              u.name AS leaderName,
              'leader' AS role
         FROM studies s
         JOIN users u ON u.id = s.leader_id
        WHERE s.leader_id = ? AND s.status = 'active'
        ORDER BY s.id DESC
        LIMIT 1`,
      [userId]
    );

    return res.status(201).json(rows[0]);
  } catch (err) {
    // 프로시저가 규칙 위반 시 SQLSTATE 45000 + 오류 코드(예: STUDY_LIMIT)를 던짐
    if (err.sqlState === '45000') {
      const code = err.sqlMessage;
      return res.status(ERROR_STATUS[code] || 400).json({ error: { code, message: code } });
    }
    next(err);
  }
};
