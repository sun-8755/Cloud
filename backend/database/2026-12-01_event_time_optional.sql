-- 일정 시간(시작·종료)을 선택 사항으로 바꾸는 변경 스크립트 (2026-12-01)
-- 실행: mysql -u root -p grove < backend/database/2026-12-01_event_time_optional.sql
-- 규칙: 둘 다 비움 / 시작만 / 시작+종료(종료가 더 늦어야 함) 허용, 종료만은 불가
ALTER TABLE events DROP CONSTRAINT ck_events_time;
ALTER TABLE events MODIFY start_time TIME NULL, MODIFY end_time TIME NULL;
ALTER TABLE events ADD CONSTRAINT ck_events_time
  CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time));
