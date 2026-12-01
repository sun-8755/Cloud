/* ============================================================================
   그로브(GROVE) 데이터베이스 스키마 v1.0   — 데이터베이스 담당
   대상: AWS RDS MySQL 8.x  (MariaDB 10.6+ 에서도 동작 확인)
   기준: API_SPEC.md 11번 테이블 제안 + mock-server.js 동작 + 2026-11-26 회의(탈퇴·퇴출·해산)

   사용법:  mysql -h <RDS 주소> -u <계정> -p < schema.sql
   ※ 이 파일은 CREATE 문만 있어요. 이미 만들어진 DB를 지우거나 덮어쓰지 않아요.
     (처음부터 다시 만들려면 DB를 직접 삭제한 뒤 실행하세요.)

   [RDS 필수 설정] 함수·트리거를 만들려면 RDS 파라미터 그룹에서
     log_bin_trust_function_creators = 1  로 바꿔야 해요. (안 하면 1419 오류)

   [시간 규칙] DATETIME 컬럼은 모두 UTC 로 저장해요. '오늘' 판단(출석·배지)은
     한국 시간(KST)으로 하기 위해 fn_today_kst() 를 써요.

   [오류 규칙] 프로시저는 규칙 위반 시 SQLSTATE '45000' 과 MESSAGE_TEXT 에
     API 오류 코드(NOT_LEADER, STUDY_FULL …)를 담아 던져요.
     백엔드는 이 코드를 그대로 { error: { code } } 로 바꿔 응답하면 돼요.
   ========================================================================== */

CREATE DATABASE IF NOT EXISTS grove DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE grove;
SET NAMES utf8mb4;

/* ---------------------------------------------------------------------------
   1. 회원 · 스터디 · 구성원
   ------------------------------------------------------------------------- */

CREATE TABLE users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email         VARCHAR(100) NOT NULL,
  password_hash VARCHAR(100) NOT NULL COMMENT 'bcrypt 해시 (평문 저장 금지)',
  name          VARCHAR(10)  NOT NULL,
  bio           VARCHAR(40)  NOT NULL DEFAULT '',
  status        ENUM('active','withdrawn') NOT NULL DEFAULT 'active' COMMENT 'withdrawn=회원 탈퇴(행은 남기고 표시만 바뀜)',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  withdrawn_at  DATETIME NULL COMMENT '회원 탈퇴를 신청한 시각 (UTC)',
  purge_at      DATETIME NULL COMMENT '개인정보 폐기 예정 시각 (UTC). 이 시각이 지나면 sp_purge_withdrawn_users 가 정보를 지워요',
  purged_at     DATETIME NULL COMMENT '개인정보를 실제로 폐기한 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_purge (status, purge_at)
) ENGINE=InnoDB;

CREATE TABLE studies (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         CHAR(6)      NOT NULL COMMENT '영문 대문자+숫자 6자리, 영구, 중복 없음',
  name         VARCHAR(20)  NOT NULL,
  description  VARCHAR(200) NOT NULL DEFAULT '',
  max_members  TINYINT UNSIGNED NOT NULL DEFAULT 10,
  leader_id    BIGINT UNSIGNED NOT NULL,
  created_by   BIGINT UNSIGNED NOT NULL,
  status       ENUM('active','disbanded') NOT NULL DEFAULT 'active' COMMENT 'disbanded=스터디 해산(데이터는 보존, API는 404 처리)',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  disbanded_at DATETIME NULL,
  disbanded_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_studies_code (code),
  KEY ix_studies_leader (leader_id, status),
  CONSTRAINT ck_studies_max CHECK (max_members BETWEEN 2 AND 10),
  CONSTRAINT fk_studies_leader  FOREIGN KEY (leader_id)    REFERENCES users(id),
  CONSTRAINT fk_studies_creator FOREIGN KEY (created_by)   REFERENCES users(id),
  CONSTRAINT fk_studies_disband FOREIGN KEY (disbanded_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE study_members (
  study_id   BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  role       ENUM('leader','member') NOT NULL DEFAULT 'member',
  status     ENUM('active','left','kicked') NOT NULL DEFAULT 'active'
             COMMENT 'active=참여 중, left=스스로 탈퇴, kicked=스터디장이 퇴출',
  joined_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '출석·배지 계산의 시작점 (재가입하면 갱신)',
  left_at    DATETIME NULL,
  removed_by BIGINT UNSIGNED NULL COMMENT '퇴출한 스터디장',
  leader_slot TINYINT GENERATED ALWAYS AS (CASE WHEN role='leader' AND status='active' THEN 1 ELSE NULL END) VIRTUAL
             COMMENT '스터디당 활동 중인 스터디장은 1명만 (아래 UNIQUE 로 보장)',
  PRIMARY KEY (study_id, user_id),
  UNIQUE KEY uq_one_leader (study_id, leader_slot),
  KEY ix_members_user (user_id, status),
  CONSTRAINT fk_sm_study FOREIGN KEY (study_id)   REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_sm_user  FOREIGN KEY (user_id)    REFERENCES users(id),
  CONSTRAINT fk_sm_by    FOREIGN KEY (removed_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE join_requests (
  study_id     BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (study_id, user_id),
  CONSTRAINT fk_jr_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_jr_user  FOREIGN KEY (user_id)  REFERENCES users(id)
) ENGINE=InnoDB;

/* 구성원 변동 이력 (가입·탈퇴·퇴출·양도·해산) — 분쟁이 생겼을 때 근거로 써요 */
CREATE TABLE member_history (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id   BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL COMMENT '대상자 (해산이면 해산한 스터디장)',
  action     ENUM('create','join','leave','kick','transfer_out','transfer_in','disband') NOT NULL,
  actor_id   BIGINT UNSIGNED NULL COMMENT '그 일을 한 사람',
  reason     VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_mh_study (study_id, created_at),
  CONSTRAINT fk_mh_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_mh_user  FOREIGN KEY (user_id)  REFERENCES users(id),
  CONSTRAINT fk_mh_actor FOREIGN KEY (actor_id) REFERENCES users(id)
) ENGINE=InnoDB;

/* ---------------------------------------------------------------------------
   2. 일정 · 출석 · 날짜 메모
   ------------------------------------------------------------------------- */

CREATE TABLE events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id    BIGINT UNSIGNED NOT NULL,
  title       VARCHAR(40) NOT NULL,
  event_date  DATE NOT NULL COMMENT '모임 날짜 (KST 기준 날짜)',
  start_time  TIME NULL COMMENT '선택 사항 (12/01 변경)',
  end_time    TIME NULL COMMENT '선택 사항. 시작 시간 없이 종료만은 불가',
  place       VARCHAR(80)  NOT NULL DEFAULT '',
  description VARCHAR(300) NOT NULL DEFAULT '',
  attendance_required TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1=출석 체크하는 일정, 0=출석 없는 일정(출석률·배지 계산에서 빠짐) (12/01 추가)',
  PRIMARY KEY (id),
  KEY ix_events_study_date (study_id, event_date),
  CONSTRAINT fk_events_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT ck_events_time CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time))   -- 끝 시각이 시작보다 빠르면 저장 불가 (보완점 #9)
) ENGINE=InnoDB;

CREATE TABLE attendance (
  event_id   BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, user_id)  COMMENT '같은 모임에 두 번 출석 불가',
  KEY ix_att_user (user_id),
  CONSTRAINT fk_att_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_user  FOREIGN KEY (user_id)  REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE memos (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id   BIGINT UNSIGNED NOT NULL,
  memo_date  DATE NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  content    VARCHAR(500) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL COMMENT '수정하면 채워져요 (edited 표시용)',
  PRIMARY KEY (id),
  KEY ix_memos_study_date (study_id, memo_date),
  CONSTRAINT fk_memos_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_memos_user  FOREIGN KEY (user_id)  REFERENCES users(id)
) ENGINE=InnoDB;

/* ---------------------------------------------------------------------------
   3. 공지
   ------------------------------------------------------------------------- */

CREATE TABLE notices (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id   BIGINT UNSIGNED NOT NULL,
  title      VARCHAR(60)   NOT NULL,
  content    VARCHAR(3000) NOT NULL DEFAULT '',
  category   ENUM('중요','안내') NOT NULL DEFAULT '안내',
  pinned     TINYINT(1) NOT NULL DEFAULT 0,
  author_id  BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_notices_list (study_id, pinned, created_at),
  CONSTRAINT fk_notices_study  FOREIGN KEY (study_id)  REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_notices_author FOREIGN KEY (author_id) REFERENCES users(id)
) ENGINE=InnoDB;

/* ---------------------------------------------------------------------------
   4. 과제 · 제출(버전 이력) · 자료실 · 댓글(피드백)
   ------------------------------------------------------------------------- */

CREATE TABLE assignments (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id    BIGINT UNSIGNED NOT NULL,
  title       VARCHAR(60)   NOT NULL,
  description VARCHAR(3000) NOT NULL DEFAULT '',
  cautions    VARCHAR(1000) NOT NULL DEFAULT '' COMMENT '주의사항',
  due_at      DATETIME NOT NULL COMMENT '마감 일시 (UTC). 이 시각 이후가 "마감 후"',
  author_id   BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_asg_study_due (study_id, due_at),
  CONSTRAINT fk_asg_study  FOREIGN KEY (study_id)  REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_asg_author FOREIGN KEY (author_id) REFERENCES users(id)
) ENGINE=InnoDB;

/* 한 사람이 같은 과제를 여러 번 내면 version 이 1,2,3… 으로 쌓여요 (이전 버전도 보존) */
CREATE TABLE submissions (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assignment_id BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  version       INT UNSIGNED NOT NULL,
  kind          ENUM('draft','revision','late') NOT NULL COMMENT 'draft=마감 전 제출, late=마감 후 첫 제출(지각), revision=마감 후 수정본',
  is_late       TINYINT(1) NOT NULL DEFAULT 0,
  file_key      VARCHAR(500) NULL COMMENT 'S3 객체 키',
  file_name     VARCHAR(200) NULL,
  file_size     BIGINT UNSIGNED NOT NULL DEFAULT 0,
  note          VARCHAR(500) NOT NULL DEFAULT '',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sub_version (assignment_id, user_id, version),
  KEY ix_sub_user (user_id),
  CONSTRAINT fk_sub_asg  FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_user FOREIGN KEY (user_id)       REFERENCES users(id),
  CONSTRAINT ck_sub_content CHECK (file_key IS NOT NULL OR CHAR_LENGTH(note) > 0)
) ENGINE=InnoDB;

CREATE TABLE files (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id    BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  type        ENUM('file','link') NOT NULL,
  title       VARCHAR(80)  NOT NULL,
  file_key    VARCHAR(500) NULL,
  file_name   VARCHAR(200) NULL,
  size        BIGINT UNSIGNED NOT NULL DEFAULT 0,
  url         VARCHAR(500) NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_files_study (study_id, created_at),
  CONSTRAINT fk_files_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_files_user  FOREIGN KEY (user_id)  REFERENCES users(id),
  CONSTRAINT ck_files_kind CHECK ((type='file' AND file_key IS NOT NULL) OR (type='link' AND url IS NOT NULL))
) ENGINE=InnoDB;

/* 자료·과제·제출물 공통 댓글. target_id 는 대상 테이블이 달라 FK 를 걸 수 없어서,
   대상이 지워질 때 함께 지워지도록 아래 트리거(6번)를 둬요. */
CREATE TABLE comments (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id    BIGINT UNSIGNED NOT NULL,
  target_type ENUM('file','assignment','submission') NOT NULL,
  target_id   BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  content     VARCHAR(1000) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_comments_target (study_id, target_type, target_id),
  CONSTRAINT fk_cm_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_cm_user  FOREIGN KEY (user_id)  REFERENCES users(id)
) ENGINE=InnoDB;

/* ---------------------------------------------------------------------------
   5. 체크리스트 · 학습 기록 · 알림
   ------------------------------------------------------------------------- */

CREATE TABLE checklist_personal (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id   BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  title      VARCHAR(60)  NOT NULL,
  memo       VARCHAR(300) NOT NULL DEFAULT '',
  done       TINYINT(1) NOT NULL DEFAULT 0,
  done_at    DATE NULL,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY ix_cp_user (study_id, user_id, sort_order),
  CONSTRAINT fk_cp_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_cp_user  FOREIGN KEY (user_id)  REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE checklist_shared (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id   BIGINT UNSIGNED NOT NULL,
  title      VARCHAR(60)  NOT NULL,
  memo       VARCHAR(300) NOT NULL DEFAULT '',
  due        DATE NULL,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY ix_cs_study (study_id, sort_order),
  CONSTRAINT fk_cs_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE checklist_shared_checks (
  item_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  done_at DATE NOT NULL,
  PRIMARY KEY (item_id, user_id),
  CONSTRAINT fk_csc_item FOREIGN KEY (item_id) REFERENCES checklist_shared(id) ON DELETE CASCADE,
  CONSTRAINT fk_csc_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE study_logs (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_id   BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  log_date   DATE NOT NULL,
  seconds    INT UNSIGNED NOT NULL,
  started_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_logs (study_id, user_id, log_date),
  CONSTRAINT fk_logs_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_logs_user  FOREIGN KEY (user_id)  REFERENCES users(id),
  CONSTRAINT ck_logs_sec CHECK (seconds BETWEEN 1 AND 86400)
) ENGINE=InnoDB;

/* 알림. 스터디가 사라져도 알림은 남아야 해서 study_id 는 NULL 허용 + 스터디 이름을 함께 저장해요 */
CREATE TABLE notifications (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    BIGINT UNSIGNED NOT NULL,
  study_id   BIGINT UNSIGNED NULL,
  study_name VARCHAR(20) NOT NULL DEFAULT '' COMMENT '알림을 만든 시점의 스터디 이름',
  type       ENUM('join_request','approved','rejected','transfer','assignment','feedback','nudge',
                  'left','kicked','disbanded','mention') NOT NULL
             COMMENT '앞 7개는 API 명세, left·kicked·disbanded 는 11/26 회의로 추가, mention(댓글 @언급)은 12/01 추가',
  message    VARCHAR(200) NOT NULL,
  link       VARCHAR(100) NOT NULL DEFAULT '',
  is_read    TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_noti_user (user_id, created_at),
  KEY ix_noti_unread (user_id, is_read),                    -- 안 읽은 알림 개수 조회용 (보완점 #15)
  CONSTRAINT fk_noti_user  FOREIGN KEY (user_id)  REFERENCES users(id),
  CONSTRAINT fk_noti_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE SET NULL
) ENGINE=InnoDB;

/* ---------------------------------------------------------------------------
   6. 배지 단계표 (규칙을 코드가 아니라 데이터로 두어 숫자만 바꾸면 규칙이 바뀌어요)
   ------------------------------------------------------------------------- */

CREATE TABLE badge_stages (
  stage      TINYINT UNSIGNED NOT NULL,
  name       VARCHAR(20) NOT NULL,
  min_points INT UNSIGNED NOT NULL,
  PRIMARY KEY (stage),
  UNIQUE KEY uq_badge_points (min_points)
) ENGINE=InnoDB;

INSERT INTO badge_stages (stage, name, min_points) VALUES
  (0,'씨앗',0),(1,'새싹',5),(2,'자라는 새싹',20),(3,'피어나는 꽃',30),(4,'만개한 꽃',60),(5,'빛나는 꽃',70);

DELIMITER $$

/* 댓글 정리 트리거: FK 로 연쇄 삭제되는 제출물은 트리거가 안 돌기 때문에
   과제 삭제 시 제출물 댓글까지 여기서 직접 지워요 */
CREATE TRIGGER trg_files_del BEFORE DELETE ON files FOR EACH ROW
BEGIN
  DELETE FROM comments WHERE target_type='file' AND target_id=OLD.id;
END$$

CREATE TRIGGER trg_sub_del BEFORE DELETE ON submissions FOR EACH ROW
BEGIN
  DELETE FROM comments WHERE target_type='submission' AND target_id=OLD.id;
END$$

CREATE TRIGGER trg_asg_del BEFORE DELETE ON assignments FOR EACH ROW
BEGIN
  DELETE FROM comments WHERE target_type='assignment' AND target_id=OLD.id;
  DELETE FROM comments WHERE target_type='submission'
    AND target_id IN (SELECT id FROM submissions WHERE assignment_id=OLD.id);
END$$

/* ---------------------------------------------------------------------------
   7. 출석 · 배지 지급 규칙
      - 가입일 이후의 지난 모임을 날짜순으로 훑어요.
      - 출석 +1 / 결석 -1 (0 아래로는 안 내려감). 오늘 모임은 출석 전까지 결석으로 세지 않아요.
   ------------------------------------------------------------------------- */

CREATE FUNCTION fn_today_kst() RETURNS DATE READS SQL DATA
BEGIN
  RETURN DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+09:00'));
END$$

/* 배지 점수 */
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

/* 현재 연속 출석 횟수 */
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

/* 구성원별 출석 통계 (활동 중인 구성원만). 오늘 미출석 모임은 meetings 에 안 세요 */
CREATE VIEW v_member_stats AS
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

/* GET /studies/:sid/members 응답에 그대로 쓰는 뷰 (API_SPEC 2번의 badge 모양) */
CREATE VIEW v_member_badges AS
SELECT v.study_id, v.user_id, u.name, u.bio, v.role, v.joined_at,
       v.attended, v.meetings,
       CASE WHEN v.meetings = 0 THEN NULL ELSE ROUND(v.attended / v.meetings * 100) END AS attendance_rate,
       v.streak, v.points,
       cur.stage                                   AS stage,
       cur.name                                    AS stage_name,
       COALESCE(nx.name, '더 환한 빛')              AS next_name,
       CASE WHEN nx.stage IS NOT NULL THEN nx.min_points - v.points
            ELSE 10 - ((v.points - 70) % 10) END   AS remaining
FROM v_member_stats v
JOIN users u ON u.id = v.user_id
JOIN badge_stages cur ON cur.stage = (SELECT MAX(b.stage) FROM badge_stages b WHERE b.min_points <= v.points)
LEFT JOIN badge_stages nx ON nx.stage = cur.stage + 1;

/* 화면에 보여줄 작성자 이름. 공지·자료·댓글·메모·과제를 불러올 때 users 대신 이 뷰를 JOIN 하세요.
     JOIN v_member_names n ON n.study_id = <글의 study_id> AND n.user_id = <작성자 id>  →  n.display_name
   활동 중인 구성원은 실명, 탈퇴·퇴출(또는 회원 탈퇴)한 사람은 '(탈퇴한 회원)'.
   다시 가입하면 실명으로 돌아와요. 소개글(bio) 등 다른 개인정보는 이 뷰에 넣지 않았어요. */
CREATE VIEW v_member_names AS
SELECT sm.study_id, sm.user_id,
       CASE WHEN sm.status = 'active' AND u.status = 'active' THEN u.name ELSE '(탈퇴한 회원)' END AS display_name,
       (sm.status = 'active' AND u.status = 'active') AS is_active
FROM study_members sm
JOIN users u ON u.id = sm.user_id;

/* ---------------------------------------------------------------------------
   8. 규칙을 지키는 프로시저 (백엔드는 이걸 CALL 하고, 오류 코드만 응답으로 바꾸면 돼요)
   ------------------------------------------------------------------------- */

DELIMITER $$

/* 공통 권한 검사: 스터디 없음/해산 → STUDY_NOT_FOUND, 활동 중 구성원 아님(탈퇴·퇴출 포함) → NOT_MEMBER,
   스터디장 전용인데 아님 → NOT_LEADER */
CREATE PROCEDURE sp_assert_member(IN p_study BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED, IN p_need_leader TINYINT)
BEGIN
  DECLARE v_role VARCHAR(10) DEFAULT NULL;
  IF NOT EXISTS (SELECT 1 FROM studies WHERE id = p_study AND status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'STUDY_NOT_FOUND';
  END IF;
  SELECT role INTO v_role FROM study_members WHERE study_id = p_study AND user_id = p_user AND status = 'active';
  IF v_role IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_MEMBER';
  END IF;
  IF p_need_leader = 1 AND v_role <> 'leader' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_LEADER';
  END IF;
END$$

/* 스터디 개설: 스터디장 3개 제한, 코드 6자리(0·O·1·I 제외) 생성 */
CREATE PROCEDURE sp_create_study(IN p_user BIGINT UNSIGNED, IN p_name VARCHAR(20), IN p_max INT, IN p_desc VARCHAR(200))
BEGIN
  DECLARE v_code CHAR(6);
  DECLARE v_alpha CHAR(32) DEFAULT 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  DECLARE v_id BIGINT UNSIGNED;
  DECLARE v_i INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  IF p_name IS NULL OR CHAR_LENGTH(TRIM(p_name)) = 0 OR p_max NOT BETWEEN 2 AND 10 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION';
  END IF;
  START TRANSACTION;
  SELECT id INTO v_id FROM users WHERE id = p_user FOR UPDATE;  -- 같은 사람이 동시에 만드는 경우 대비
  IF (SELECT COUNT(*) FROM studies WHERE leader_id = p_user AND status = 'active') >= 3 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'STUDY_LIMIT';
  END IF;
  gen: LOOP
    SET v_code = '', v_i = 0;
    WHILE v_i < 6 DO
      SET v_code = CONCAT(v_code, SUBSTRING(v_alpha, FLOOR(1 + RAND() * 32), 1)), v_i = v_i + 1;
    END WHILE;
    IF NOT EXISTS (SELECT 1 FROM studies WHERE code = v_code) THEN LEAVE gen; END IF;
  END LOOP;
  INSERT INTO studies (code, name, description, max_members, leader_id, created_by)
    VALUES (v_code, TRIM(p_name), COALESCE(p_desc,''), p_max, p_user, p_user);
  SET v_id = LAST_INSERT_ID();
  INSERT INTO study_members (study_id, user_id, role) VALUES (v_id, p_user, 'leader');
  INSERT INTO member_history (study_id, user_id, action, actor_id) VALUES (v_id, p_user, 'create', p_user);
  COMMIT;
  SELECT v_id AS id, v_code AS code;
END$$

/* 가입 승인: 정원 확인, 탈퇴·퇴출했던 사람도 다시 승인받으면 재가입(가입일 갱신) */
CREATE PROCEDURE sp_approve_join(IN p_study BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_name VARCHAR(20);
  DECLARE v_max INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL sp_assert_member(p_study, p_actor, 1);
  START TRANSACTION;
  SELECT name, max_members INTO v_name, v_max FROM studies WHERE id = p_study FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM join_requests WHERE study_id = p_study AND user_id = p_user) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_FOUND';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user AND status = 'active') THEN
    DELETE FROM join_requests WHERE study_id = p_study AND user_id = p_user;   -- 탈퇴한 계정의 요청은 정리해요
    COMMIT;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_FOUND';
  END IF;
  IF (SELECT COUNT(*) FROM study_members WHERE study_id = p_study AND status = 'active') >= v_max THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'STUDY_FULL';
  END IF;
  INSERT INTO study_members (study_id, user_id, role, status, joined_at)
    VALUES (p_study, p_user, 'member', 'active', UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE status = 'active', role = 'member', joined_at = UTC_TIMESTAMP(), left_at = NULL, removed_by = NULL;
  DELETE FROM join_requests WHERE study_id = p_study AND user_id = p_user;
  INSERT INTO member_history (study_id, user_id, action, actor_id) VALUES (p_study, p_user, 'join', p_actor);
  INSERT INTO notifications (user_id, study_id, study_name, type, message)
    VALUES (p_user, p_study, v_name, 'approved', CONCAT('''', v_name, ''' 스터디 가입이 승인됐어요. 이제 코드로 입장할 수 있어요.'));
  COMMIT;
END$$

/* 스터디장 양도: 받는 사람이 이미 스터디장 3개면 STUDY_LIMIT */
CREATE PROCEDURE sp_transfer_leader(IN p_study BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED, IN p_to BIGINT UNSIGNED)
BEGIN
  DECLARE v_name VARCHAR(20);
  DECLARE v_lock BIGINT UNSIGNED;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL sp_assert_member(p_study, p_actor, 1);
  IF p_to = p_actor OR NOT EXISTS (SELECT 1 FROM study_members WHERE study_id = p_study AND user_id = p_to AND status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION';
  END IF;
  START TRANSACTION;
  SELECT id INTO v_lock FROM users WHERE id = p_to FOR UPDATE;   -- 받는 사람 행을 잠가요: 동시에 두 곳에서 양도받아도 3개를 넘지 않아요 (보완점 #11)
  IF (SELECT COUNT(*) FROM studies WHERE leader_id = p_to AND status = 'active') >= 3 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'STUDY_LIMIT';
  END IF;
  SELECT name INTO v_name FROM studies WHERE id = p_study FOR UPDATE;
  UPDATE study_members SET role = 'member' WHERE study_id = p_study AND user_id = p_actor;  -- 먼저 내려놓고
  UPDATE study_members SET role = 'leader' WHERE study_id = p_study AND user_id = p_to;     -- 넘겨요 (스터디장 1명 규칙 유지)
  UPDATE studies SET leader_id = p_to WHERE id = p_study;
  INSERT INTO member_history (study_id, user_id, action, actor_id) VALUES (p_study, p_actor, 'transfer_out', p_actor), (p_study, p_to, 'transfer_in', p_actor);
  INSERT INTO notifications (user_id, study_id, study_name, type, message)
    VALUES (p_to, p_study, v_name, 'transfer', CONCAT('''', v_name, ''' 스터디의 스터디장이 되었어요.'));
  COMMIT;
END$$

/* [신규] 탈퇴·퇴출한 사람의 '개인 기록'을 이 스터디에서 모두 지워요 (팀 결정 11/26).
     지우는 것: 출석 · 과제 제출물(모든 버전, 달린 피드백 댓글은 trg_sub_del 이 함께 삭제)
               · 개인 체크리스트 · 공용 체크리스트에 한 내 체크 · 학습 타이머 기록 · 이 스터디에서 받은 알림
     남기는 것: 모두에게 공유된 글 — 공지 · 자료 · 댓글 · 날짜 메모 · 내가 만든 과제.
               글은 그대로 두고 작성자 이름만 v_member_names 에서 '(탈퇴한 회원)'으로 보여요.
   ※ 제출한 파일 자체는 S3에 남아요 → 백엔드가 지우기 전에 file_key 목록을 읽어 S3에서도 삭제해야 해요 */
CREATE PROCEDURE sp_erase_records(IN p_study BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED)
BEGIN
  DELETE a FROM attendance a JOIN events e ON e.id = a.event_id
   WHERE e.study_id = p_study AND a.user_id = p_user;
  DELETE FROM submissions
   WHERE user_id = p_user AND assignment_id IN (SELECT id FROM assignments WHERE study_id = p_study);
  DELETE FROM checklist_personal WHERE study_id = p_study AND user_id = p_user;
  DELETE c FROM checklist_shared_checks c JOIN checklist_shared i ON i.id = c.item_id
   WHERE i.study_id = p_study AND c.user_id = p_user;
  DELETE FROM study_logs WHERE study_id = p_study AND user_id = p_user;
  DELETE FROM notifications WHERE study_id = p_study AND user_id = p_user;   -- 퇴출 알림은 이 뒤에 새로 만들어져요
END$$

/* [신규] 스터디 탈퇴: 스터디원이 스스로 나가요. 스터디장은 먼저 양도하거나 해산해야 해요 */
CREATE PROCEDURE sp_leave_study(IN p_study BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_name VARCHAR(20);
  DECLARE v_leader BIGINT UNSIGNED;
  DECLARE v_uname VARCHAR(10);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL sp_assert_member(p_study, p_user, 0);
  IF EXISTS (SELECT 1 FROM study_members WHERE study_id = p_study AND user_id = p_user AND role = 'leader') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEADER_CANNOT_LEAVE';
  END IF;
  START TRANSACTION;
  SELECT name, leader_id INTO v_name, v_leader FROM studies WHERE id = p_study;
  SELECT name INTO v_uname FROM users WHERE id = p_user;
  CALL sp_erase_records(p_study, p_user);   -- 탈퇴하면 개인 기록 삭제, 공유 글은 (탈퇴한 회원)으로 남김 (팀 결정 11/26)
  UPDATE study_members SET status = 'left', left_at = UTC_TIMESTAMP() WHERE study_id = p_study AND user_id = p_user;
  INSERT INTO member_history (study_id, user_id, action, actor_id) VALUES (p_study, p_user, 'leave', p_user);
  INSERT INTO notifications (user_id, study_id, study_name, type, message)
    VALUES (v_leader, p_study, v_name, 'left', CONCAT(v_uname, '님이 ''', v_name, ''' 스터디를 탈퇴했어요.'));
  COMMIT;
END$$

/* [신규] 퇴출: 스터디장만. 퇴출된 사람의 다음 요청은 NOT_MEMBER → 화면이 index.html?removed=1 로 보내요 */
CREATE PROCEDURE sp_kick_member(IN p_study BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED, IN p_target BIGINT UNSIGNED, IN p_reason VARCHAR(100))
BEGIN
  DECLARE v_name VARCHAR(20);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL sp_assert_member(p_study, p_actor, 1);
  IF p_target = p_actor OR NOT EXISTS (SELECT 1 FROM study_members WHERE study_id = p_study AND user_id = p_target AND status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION';
  END IF;
  START TRANSACTION;
  SELECT name INTO v_name FROM studies WHERE id = p_study;
  CALL sp_erase_records(p_study, p_target);   -- 퇴출되면 개인 기록 삭제, 공유 글은 (탈퇴한 회원)으로 남김 (팀 결정 11/26)
  UPDATE study_members SET status = 'kicked', left_at = UTC_TIMESTAMP(), removed_by = p_actor WHERE study_id = p_study AND user_id = p_target;
  INSERT INTO member_history (study_id, user_id, action, actor_id, reason) VALUES (p_study, p_target, 'kick', p_actor, p_reason);
  INSERT INTO notifications (user_id, study_id, study_name, type, message)
    VALUES (p_target, p_study, v_name, 'kicked', CONCAT('''', v_name, ''' 스터디에서 퇴출되었어요.'));
  COMMIT;
END$$

/* [신규] 스터디 해산: 스터디장만. 데이터는 지우지 않고 status='disbanded' 로 바꿔요(되돌릴 수 있어요).
   이후 모든 /studies/:sid API 는 STUDY_NOT_FOUND(404) 가 되고, 구성원에게 알림이 가요 */
CREATE PROCEDURE sp_disband_study(IN p_study BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED)
BEGIN
  DECLARE v_name VARCHAR(20);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL sp_assert_member(p_study, p_actor, 1);
  START TRANSACTION;
  SELECT name INTO v_name FROM studies WHERE id = p_study FOR UPDATE;
  INSERT INTO notifications (user_id, study_id, study_name, type, message)
    SELECT user_id, p_study, v_name, 'disbanded', CONCAT('''', v_name, ''' 스터디가 해산되었어요.')
      FROM study_members WHERE study_id = p_study AND status = 'active' AND user_id <> p_actor;
  UPDATE studies SET status = 'disbanded', disbanded_at = UTC_TIMESTAMP(), disbanded_by = p_actor WHERE id = p_study;
  DELETE FROM join_requests WHERE study_id = p_study;
  INSERT INTO member_history (study_id, user_id, action, actor_id) VALUES (p_study, p_actor, 'disband', p_actor);
  COMMIT;
END$$

/* 출석 체크: 모임 당일(KST)만, 두 번 눌러도 한 번만 저장 */
CREATE PROCEDURE sp_check_in(IN p_study BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED, IN p_event BIGINT UNSIGNED)
BEGIN
  DECLARE v_date DATE DEFAULT NULL;
  CALL sp_assert_member(p_study, p_user, 0);
  SELECT event_date INTO v_date FROM events WHERE id = p_event AND study_id = p_study;
  IF v_date IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_FOUND'; END IF;
  IF v_date <> fn_today_kst() THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_EVENT_DAY'; END IF;
  INSERT IGNORE INTO attendance (event_id, user_id) VALUES (p_event, p_user);
  SELECT * FROM v_member_badges WHERE study_id = p_study AND user_id = p_user;   -- 내 출석 통계 응답
END$$

/* 과제 제출: 버전 자동 증가, 마감 전=draft / 마감 후 첫 제출=late / 마감 후 재제출=revision */
CREATE PROCEDURE sp_submit_assignment(IN p_study BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED, IN p_assignment BIGINT UNSIGNED,
    IN p_file_key VARCHAR(500), IN p_file_name VARCHAR(200), IN p_file_size BIGINT UNSIGNED, IN p_note VARCHAR(500))
BEGIN
  DECLARE v_due DATETIME DEFAULT NULL;
  DECLARE v_prev INT;
  DECLARE v_closed TINYINT;
  DECLARE v_kind VARCHAR(10);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL sp_assert_member(p_study, p_user, 0);
  SELECT due_at INTO v_due FROM assignments WHERE id = p_assignment AND study_id = p_study;
  IF v_due IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_FOUND'; END IF;
  IF p_file_key IS NULL AND (p_note IS NULL OR CHAR_LENGTH(TRIM(p_note)) = 0) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION';
  END IF;
  START TRANSACTION;
  SELECT COALESCE(MAX(version), 0) INTO v_prev FROM submissions WHERE assignment_id = p_assignment AND user_id = p_user FOR UPDATE;
  SET v_closed = (v_due <= UTC_TIMESTAMP());
  SET v_kind = CASE WHEN v_closed = 0 THEN 'draft' WHEN v_prev > 0 THEN 'revision' ELSE 'late' END;
  INSERT INTO submissions (assignment_id, user_id, version, kind, is_late, file_key, file_name, file_size, note)
    VALUES (p_assignment, p_user, v_prev + 1, v_kind, (v_closed = 1 AND v_prev = 0), p_file_key, p_file_name, COALESCE(p_file_size,0), COALESCE(p_note,''));
  COMMIT;
  SELECT * FROM submissions WHERE id = LAST_INSERT_ID();
END$$

/* [신규] 회원 탈퇴 (계정 자체): 스터디장인 스터디가 있으면 거절(먼저 양도·해산).
   활동 중인 스터디는 모두 '탈퇴'로 처리(개인 기록 삭제, 공유 글은 '(탈퇴한 회원)'), 가입 요청은 삭제.
   로그인은 바로 막히고, 이메일·이름 등 개인정보는 p_retention_days 일 뒤 sp_purge_withdrawn_users 가 폐기해요.
   ※ 보관 기간 30일은 팀 확정(11/26). 일 수는 p_retention_days 로 바꿀 수 있어요 */
CREATE PROCEDURE sp_withdraw_user(IN p_user BIGINT UNSIGNED, IN p_retention_days INT)
BEGIN
  DECLARE v_study BIGINT UNSIGNED;
  DECLARE v_days INT DEFAULT COALESCE(p_retention_days, 30);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user AND status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_FOUND';
  END IF;
  IF v_days < 0 OR v_days > 3650 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION'; END IF;
  IF EXISTS (SELECT 1 FROM studies WHERE leader_id = p_user AND status = 'active') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LEADER_CANNOT_LEAVE';
  END IF;
  leave_loop: LOOP
    SET v_study = NULL;
    SELECT sm.study_id INTO v_study FROM study_members sm JOIN studies s ON s.id = sm.study_id AND s.status = 'active'
     WHERE sm.user_id = p_user AND sm.status = 'active' ORDER BY sm.study_id LIMIT 1;
    IF v_study IS NULL THEN LEAVE leave_loop; END IF;
    CALL sp_leave_study(v_study, p_user);
  END LOOP;
  START TRANSACTION;
  DELETE FROM join_requests WHERE user_id = p_user;
  UPDATE users SET status = 'withdrawn', withdrawn_at = UTC_TIMESTAMP(), purge_at = UTC_TIMESTAMP() + INTERVAL v_days DAY WHERE id = p_user;
  COMMIT;
END$$

/* [신규] 폐기 기한이 지난 탈퇴 계정의 개인정보를 지워요 (주기적으로 실행: 하루 1번 정도).
   users 행은 공지·댓글 등이 가리키고 있어서 지우지 않고, 이메일·이름·소개·비밀번호를 지워서 익명화해요.
   → 같은 이메일로 새로 가입해도 충돌하지 않고, 옛 정보는 남지 않아요. 폐기한 계정 수를 돌려줘요 */
CREATE PROCEDURE sp_purge_withdrawn_users()
BEGIN
  UPDATE users
     SET email = CONCAT('purged-', id, '@deleted.invalid'), name = '(탈퇴한 회원)', bio = '',
         password_hash = '!', purged_at = UTC_TIMESTAMP()
   WHERE status = 'withdrawn' AND purged_at IS NULL AND purge_at IS NOT NULL AND purge_at <= UTC_TIMESTAMP();
  SELECT ROW_COUNT() AS purged;
END$$

DELIMITER ;

/* ---------------------------------------------------------------------------
   9. 자주 쓰는 조회 (백엔드 참고용 — 실행되지 않는 주석)
   ---------------------------------------------------------------------------
   -- 내 스터디 목록 (탈퇴·퇴출·해산된 스터디는 안 보여요)
   SELECT s.id, s.code, s.name, s.description, s.max_members, s.leader_id, lu.name AS leader_name, sm.role,
          (SELECT COUNT(*) FROM study_members x WHERE x.study_id=s.id AND x.status='active') AS member_count
     FROM study_members sm JOIN studies s ON s.id=sm.study_id AND s.status='active'
     JOIN users lu ON lu.id=s.leader_id
    WHERE sm.user_id = ? AND sm.status='active';

   -- 구성원 목록 + 배지 (스터디장 먼저)
   SELECT * FROM v_member_badges WHERE study_id = ? ORDER BY role='leader' DESC, joined_at;

   -- 마감 전 블라인드: 남의 제출물은 마감(due_at <= UTC_TIMESTAMP()) 전에는 조회하지 않기
   -- 코드로 입장: SELECT ... FROM studies WHERE code = ? AND status='active'
   ------------------------------------------------------------------------- */
