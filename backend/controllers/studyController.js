
const db = require('../config/database');

// DB 프로시저에서 발생한 오류를 API 오류 응답으로 변환
const handleStudyError = (error, res, next) => {
    const message = error.sqlMessage || error.message || '';

    const errorMap = {
        STUDY_NOT_FOUND: [404, 'STUDY_NOT_FOUND', '스터디를 찾을 수 없습니다.'],
        NOT_FOUND: [404, 'NOT_FOUND', '요청한 정보를 찾을 수 없습니다.'],
        NOT_MEMBER: [403, 'NOT_MEMBER', '해당 스터디의 구성원이 아닙니다.'],
        NOT_LEADER: [403, 'NOT_LEADER', '스터디장만 이용할 수 있습니다.'],
        STUDY_FULL: [409, 'STUDY_FULL', '스터디 정원이 초과되었습니다.'],
        VALIDATION: [422, 'VALIDATION', '입력 정보를 확인해 주세요.']
    };

    for (const [code, details] of Object.entries(errorMap)) {
        if (message.includes(code)) {
            return res.status(details[0]).json({
                error: {
                    code: details[1],
                    message: details[2]
                }
            });
        }
    }

    next(error);
};

// 스터디 코드로 가입 신청
const enterStudy = async (req, res, next) => {
    let connection;

    try {
        const code = req.body?.code;

        if (typeof code !== 'string' || !/^[A-HJ-NP-Z2-9]{6}$/i.test(code.trim())) {
            return res.status(422).json({
                error: {
                    code: 'VALIDATION',
                    message: '스터디 코드는 영문 대문자와 숫자 6자리여야 합니다.'
                }
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        // 스터디 조회 및 동시 신청 방지를 위한 잠금
        const [studies] = await connection.execute(
            `SELECT id, code, name, description, max_members, leader_id
             FROM studies
             WHERE code = ? AND status = 'active'
             FOR UPDATE`,
            [code.trim().toUpperCase()]
        );

        if (studies.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                error: {
                    code: 'STUDY_NOT_FOUND',
                    message: '스터디 코드를 찾을 수 없습니다.'
                }
            });
        }

        const study = studies[0];
        const studyInfo = {
            id: study.id,
            name: study.name
        };

        // 이미 승인된 구성원인지 확인
        const [members] = await connection.execute(
            `SELECT role
             FROM study_members
             WHERE study_id = ? AND user_id = ? AND status = 'active'`,
            [study.id, req.user.id]
        );

        if (members.length > 0) {
            await connection.commit();

            return res.status(200).json({
                status: 'member',
                role: members[0].role,
                study: studyInfo
            });
        }

        // 이미 가입 신청한 상태인지 확인
        const [requests] = await connection.execute(
            `SELECT user_id
             FROM join_requests
             WHERE study_id = ? AND user_id = ?`,
            [study.id, req.user.id]
        );

        if (requests.length > 0) {
            await connection.commit();

            return res.status(200).json({
                status: 'pending',
                study: studyInfo
            });
        }

        // 현재 활성 구성원 수 확인
        const [counts] = await connection.execute(
            `SELECT COUNT(*) AS memberCount
             FROM study_members
             WHERE study_id = ? AND status = 'active'`,
            [study.id]
        );

        if (counts[0].memberCount >= study.max_members) {
            await connection.rollback();

            return res.status(409).json({
                error: {
                    code: 'STUDY_FULL',
                    message: '스터디 정원이 초과되었습니다.'
                }
            });
        }

        // 가입 신청 저장
        await connection.execute(
            `INSERT INTO join_requests (study_id, user_id)
             VALUES (?, ?)`,
            [study.id, req.user.id]
        );

        // 스터디장에게 가입 신청 알림
        const [users] = await connection.execute(
            `SELECT name FROM users WHERE id = ?`,
            [req.user.id]
        );

        await connection.execute(
            `INSERT INTO notifications
             (user_id, study_id, study_name, type, message)
             VALUES (?, ?, ?, 'join_request', ?)`,
            [
                study.leader_id,
                study.id,
                study.name,
                `${users[0].name}님이 스터디 가입을 요청했어요.`
            ]
        );

        await connection.commit();

        return res.status(201).json({
            status: 'requested',
            study: studyInfo
        });

    } catch (error) {
        if (connection) await connection.rollback();
        handleStudyError(error, res, next);
    } finally {
        if (connection) connection.release();
    }
};

// 스터디 가입 대기 목록 조회
const getJoinRequests = async (req, res, next) => {
    try {
        const studyId = req.params.sid;

        const [rows] = await db.execute(
            `SELECT
                u.id AS userId,
                u.name,
                u.email,
                u.bio,
                jr.requested_at AS requestedAt
             FROM join_requests jr
             JOIN users u ON u.id = jr.user_id
             WHERE jr.study_id = ?
               AND u.status = 'active'
             ORDER BY jr.requested_at ASC`,
            [studyId]
        );

        return res.status(200).json(rows);

    } catch (error) {
        next(error);
    }
};

// 스터디 가입 승인
const approveJoin = async (req, res, next) => {
    try {
        const studyId = req.params.sid;
        const userId = req.params.uid;

        if (!/^\d+$/.test(String(userId))) {
            return res.status(422).json({
                error: {
                    code: 'VALIDATION',
                    message: '올바른 회원 ID가 아닙니다.'
                }
            });
        }

        // DB 프로시저가 권한, 가입 요청, 정원 등을 확인하고 처리
        await db.execute(
            `CALL sp_approve_join(?, ?, ?)`,
            [studyId, req.user.id, userId]
        );

        return res.status(200).json({
            message: '스터디 가입을 승인했습니다.'
        });

    } catch (error) {
        handleStudyError(error, res, next);
    }
};

// 스터디 가입 거절
const rejectJoin = async (req, res, next) => {
    let connection;

    try {
        const studyId = req.params.sid;
        const userId = req.params.uid;

        if (!/^\d+$/.test(String(userId))) {
            return res.status(422).json({
                error: {
                    code: 'VALIDATION',
                    message: '올바른 회원 ID가 아닙니다.'
                }
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        // 가입 요청과 스터디, 신청자 정보 확인
        const [requests] = await connection.execute(
            `SELECT jr.user_id, s.name AS study_name
             FROM join_requests jr
             JOIN studies s ON s.id = jr.study_id
             JOIN users u ON u.id = jr.user_id
             WHERE jr.study_id = ?
               AND jr.user_id = ?
               AND u.status = 'active'
             FOR UPDATE`,
            [studyId, userId]
        );

        if (requests.length === 0) {
            await connection.rollback();

            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: '가입 요청을 찾을 수 없습니다.'
                }
            });
        }

        const studyName = requests[0].study_name;

        // 가입 요청 삭제
        await connection.execute(
            `DELETE FROM join_requests
             WHERE study_id = ? AND user_id = ?`,
            [studyId, userId]
        );

        // 신청자에게 거절 알림 저장
        await connection.execute(
            `INSERT INTO notifications
             (user_id, study_id, study_name, type, message)
             VALUES (?, ?, ?, 'rejected', ?)`,
            [
                userId,
                studyId,
                studyName,
                `${studyName} 스터디 가입 요청이 거절되었습니다.`
            ]
        );

        await connection.commit();

        return res.status(200).json({
            message: '스터디 가입 요청을 거절했습니다.'
        });

    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('트랜잭션 롤백 실패:', rollbackError.message);
            }
        }

        handleStudyError(error, res, next);

    } finally {
        if (connection) {
            connection.release();
        }
    }
};

module.exports = {
    enterStudy,
    getJoinRequests,
    approveJoin,
    rejectJoin
};
