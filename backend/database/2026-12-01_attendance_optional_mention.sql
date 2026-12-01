-- 일정별 출석 체크 여부 + 댓글 @언급 알림 변경 스크립트 (2026-12-01)
-- 실행: mysql -u root -p grove < backend/database/2026-12-01_attendance_optional_mention.sql
-- 먼저 2026-12-01_event_time_optional.sql 이 적용돼 있어야 해요. 기존 일정·알림 데이터는 그대로 유지돼요.

-- 1) 일정마다 '출석 체크가 필요한지' 저장. 기존 일정은 모두 출석 필요(1)로 채워져요.
ALTER TABLE events
  ADD COLUMN attendance_required TINYINT(1) NOT NULL DEFAULT 1
  COMMENT '1=출석 체크하는 일정, 0=출석 없는 일정(출석률·배지 계산에서 빠짐)' AFTER description;

-- 2) 알림 종류에 'mention'(댓글에서 @이름 언급) 추가
ALTER TABLE notifications MODIFY type
  ENUM('join_request','approved','rejected','transfer','assignment','feedback','nudge',
       'left','kicked','disbanded','mention') NOT NULL;

-- 3) DB 안의 출석 통계 함수·뷰도 '출석 없는 일정'을 빼고 세도록 다시 만들어요
--    (백엔드는 utils/grove.js 에서 직접 계산하지만, DB에서 조회할 때도 같은 값이 나오게 맞춰요)
DELIMITER $$
DROP FUNCTION IF EXISTS fn_badge_points$$
CREATE FUNCTION fn_badge_points(p_study BIGINT UNSIGNED, p_user BIGINT UNSIGNED, p_today DATE)
RETURNS INT READS SQL DATA
BEGIN
  DECLARE v_pts INT DEFAULT 0;
  DECLARE v_joined DATE;
  DECLARE v_date DATE;
  DECLARE v_att TINYINT;
  DECLARE v_done TINYINT DEFAULT 0;
  DECLARE cur CURSOR FOR
    SELECT e.event_date,
           EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = e.id AND a.user_id = p_user)
    FROM events e
    WHERE e.study_id = p_study AND e.attendance_required = 1 AND e.event_date >= v_joined AND e.event_date <= p_today
    ORDER BY e.event_date, e.start_time, e.id;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  SELECT DATE(CONVERT_TZ(joined_at, '+00:00', '+09:00')) INTO v_joined
    FROM study_members WHERE study_id = p_study AND user_id = p_user;
  IF v_joined IS NULL THEN RETURN 0; END IF;

  OPEN cur;
  lp: LOOP
    FETCH cur INTO v_date, v_att;
    IF v_done = 1 THEN LEAVE lp; END IF;
    IF v_att = 1 THEN
      SET v_pts = v_pts + 1;
    ELSEIF v_date < p_today THEN
      SET v_pts = GREATEST(0, v_pts - 1);
    END IF;
  END LOOP;
  CLOSE cur;
  RETURN v_pts;
END$$

DROP FUNCTION IF EXISTS fn_streak$$
CREATE FUNCTION fn_streak(p_study BIGINT UNSIGNED, p_user BIGINT UNSIGNED, p_today DATE)
RETURNS INT READS SQL DATA
BEGIN
  DECLARE v_streak INT DEFAULT 0;
  DECLARE v_joined DATE;
  DECLARE v_date DATE;
  DECLARE v_att TINYINT;
  DECLARE v_done TINYINT DEFAULT 0;
  DECLARE cur CURSOR FOR
    SELECT e.event_date,
           EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = e.id AND a.user_id = p_user)
    FROM events e
    WHERE e.study_id = p_study AND e.attendance_required = 1 AND e.event_date >= v_joined AND e.event_date <= p_today
    ORDER BY e.event_date, e.start_time, e.id;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  SELECT DATE(CONVERT_TZ(joined_at, '+00:00', '+09:00')) INTO v_joined
    FROM study_members WHERE study_id = p_study AND user_id = p_user;
  IF v_joined IS NULL THEN RETURN 0; END IF;

  OPEN cur;
  lp: LOOP
    FETCH cur INTO v_date, v_att;
    IF v_done = 1 THEN LEAVE lp; END IF;
    IF v_att = 1 THEN SET v_streak = v_streak + 1;
    ELSEIF v_date < p_today THEN SET v_streak = 0;
    END IF;
  END LOOP;
  CLOSE cur;
  RETURN v_streak;
END$$
DELIMITER ;

CREATE OR REPLACE VIEW v_member_stats AS
SELECT sm.study_id, sm.user_id, sm.role, sm.joined_at,
       (SELECT COUNT(*) FROM events e JOIN attendance a ON a.event_id = e.id AND a.user_id = sm.user_id
         WHERE e.study_id = sm.study_id AND e.attendance_required = 1
           AND e.event_date >= DATE(CONVERT_TZ(sm.joined_at,'+00:00','+09:00'))
           AND e.event_date <= fn_today_kst())                              AS attended,
       (SELECT COUNT(*) FROM events e
         WHERE e.study_id = sm.study_id AND e.attendance_required = 1
           AND e.event_date >= DATE(CONVERT_TZ(sm.joined_at,'+00:00','+09:00'))
           AND e.event_date <= fn_today_kst()
           AND (e.event_date < fn_today_kst()
                OR EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = e.id AND a.user_id = sm.user_id))) AS meetings,
       fn_badge_points(sm.study_id, sm.user_id, fn_today_kst())             AS points,
       fn_streak(sm.study_id, sm.user_id, fn_today_kst())                   AS streak
FROM study_members sm
JOIN studies s ON s.id = sm.study_id AND s.status = 'active'
WHERE sm.status = 'active';
