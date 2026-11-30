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

// PATCH /api/v1/me — 내 정보 수정 {name?, bio?}
exports.updateMe = async (req, res, next) => {
  try {
    const b = req.body || {};
    const [rows] = await pool.query('SELECT id, email, name, bio FROM users WHERE id = ?', [req.user.id]);
    const me = rows[0];
    let name = me.name, bio = me.bio;
    if (b.name !== undefined) {
      name = String(b.name).trim();
      if (!name || name.length > 10) {
        return res.status(422).json({ error: { code: 'VALIDATION', message: '이름은 1~10자로 입력해 주세요.' } });
      }
    }
    if (b.bio !== undefined) {
      bio = String(b.bio || '').trim();
      if (bio.length > 40) {
        return res.status(422).json({ error: { code: 'VALIDATION', message: '한 줄 소개는 40자 이하로 입력해 주세요.' } });
      }
    }
    await pool.query('UPDATE users SET name = ?, bio = ? WHERE id = ?', [name, bio, req.user.id]);
    res.json({ id: me.id, email: me.email, name, bio });
  } catch (err) {
    next(err);
  }
};
