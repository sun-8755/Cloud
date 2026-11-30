/* ============================================================
   스터디 안의 기능 API (/api/v1/studies/:sid/...)
   - 모든 요청: 로그인(authMiddleware) → 구성원 확인(requireMember)
   - 스터디장 전용: + requireLeader
   ============================================================ */
const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const requireMember = require('../middleware/requireMember');
const requireLeader = require('../middleware/requireLeader');

const study = require('../controllers/studyInfoController');
const ev = require('../controllers/eventController');
const notice = require('../controllers/noticeController');
const asg = require('../controllers/assignmentController');
const file = require('../controllers/fileController');
const check = require('../controllers/checklistController');
const act = require('../controllers/activityController');

const M = [authMiddleware, requireMember];                 // 구성원
const L = [authMiddleware, requireMember, requireLeader];  // 스터디장

// 스터디 · 구성원
router.get('/:sid', M, study.getStudy);
router.delete('/:sid', L, study.deleteStudy);
router.get('/:sid/members', M, study.getMembers);
router.delete('/:sid/members/:uid', L, study.kickMember);
router.post('/:sid/members/:uid/nudge', L, act.nudge);
router.post('/:sid/transfer-leader', L, study.transferLeader);
router.post('/:sid/leave', M, study.leaveStudy);

// 일정 · 출석 · 메모
router.get('/:sid/events', M, ev.getEvents);
router.post('/:sid/events', L, ev.createEvent);
router.patch('/:sid/events/:eid', L, ev.updateEvent);
router.delete('/:sid/events/:eid', L, ev.deleteEvent);
router.post('/:sid/events/:eid/attendance', M, ev.checkIn);
router.get('/:sid/events/:eid/attendance', L, ev.getAttendance);
router.get('/:sid/memos', M, ev.getMemos);
router.post('/:sid/memos', M, ev.createMemo);
router.patch('/:sid/memos/:mid', M, ev.updateMemo);
router.delete('/:sid/memos/:mid', M, ev.deleteMemo);

// 공지
router.get('/:sid/notices', M, notice.getNotices);
router.post('/:sid/notices', L, notice.createNotice);
router.patch('/:sid/notices/:nid', L, notice.updateNotice);
router.delete('/:sid/notices/:nid', L, notice.deleteNotice);

// 과제 · 제출
router.get('/:sid/assignments', M, asg.getAssignments);
router.post('/:sid/assignments', L, asg.createAssignment);
router.get('/:sid/assignments/:aid', M, asg.getAssignmentDetail);
router.patch('/:sid/assignments/:aid', L, asg.updateAssignment);
router.delete('/:sid/assignments/:aid', L, asg.deleteAssignment);
router.post('/:sid/assignments/:aid/submissions', M, asg.submit);
router.delete('/:sid/submissions/:id', M, asg.deleteSubmission);
router.get('/:sid/submissions/:id/download-url', M, asg.submissionDownloadUrl);

// 자료실 · 업로드 · 댓글
router.get('/:sid/files', M, file.getFiles);
router.post('/:sid/files', M, file.createFile);
router.patch('/:sid/files/:fid', M, file.updateFile);
router.delete('/:sid/files/:fid', M, file.deleteFile);
router.get('/:sid/files/:fid/download-url', M, file.fileDownloadUrl);
router.post('/:sid/uploads/presign', M, file.presign);
router.get('/:sid/comments', M, file.getComments);
router.post('/:sid/comments', M, file.createComment);
router.patch('/:sid/comments/:id', M, file.updateComment);
router.delete('/:sid/comments/:id', M, file.deleteComment);

// 체크리스트
router.get('/:sid/checklist', M, check.getChecklist);
router.post('/:sid/checklist/personal', M, check.createPersonal);
router.put('/:sid/checklist/personal/order', M, check.orderPersonal);
router.patch('/:sid/checklist/personal/:id', M, check.updatePersonal);
router.delete('/:sid/checklist/personal/:id', M, check.deletePersonal);
router.post('/:sid/checklist/shared', L, check.createShared);
router.patch('/:sid/checklist/shared/:id', L, check.updateShared);
router.delete('/:sid/checklist/shared/:id', L, check.deleteShared);
router.put('/:sid/checklist/shared/:id/check', M, check.checkShared);

// 타이머 · 대시보드 · 리포트 · 참여 저하 알림
router.post('/:sid/study-logs', M, act.createStudyLog);
router.get('/:sid/study-logs/summary', M, act.getStudyLogSummary);
router.get('/:sid/dashboard', M, act.getDashboard);
router.get('/:sid/reports/weekly', M, act.getWeeklyReport);
router.get('/:sid/alerts', L, act.getAlerts);

module.exports = router;
