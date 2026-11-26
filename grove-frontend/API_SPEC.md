# 그로브(GROVE) API 명세 v1.2 (백엔드 팀용)

> 프론트엔드(`assets/mock-server.js`)가 **이 명세와 똑같은 주소·요청·응답**으로 동작하도록 만들어 두었어요.
> 백엔드(Node.js/Express + RDS MySQL)가 이 명세대로 구현되면, `assets/config.js`에서 `USE_MOCK:false`, `API_BASE`만 바꾸면 화면이 그대로 연결돼요.
> 동작 기준이 헷갈리면 `mock-server.js`의 같은 이름 라우트를 읽어 보세요. 가장 정확한 "정답 예시"예요.

## 0. 공통 규칙

| 항목 | 내용 |
|---|---|
| 기본 주소 | `/api/v1` (예: `http://<EC2 IP>:3000/api/v1`) |
| 형식 | 요청·응답 모두 JSON (`Content-Type: application/json`) |
| 인증 | 로그인 후 받은 JWT를 `Authorization: Bearer <token>` 헤더로 보냄 |
| 비밀번호 | **bcrypt 해시로 저장** (평문 저장 금지). 응답에 비밀번호 관련 값 절대 포함 금지 |
| 시간 | 서버는 UTC ISO 8601(`2026-11-24T14:59:00.000Z`)로 주고받음. 날짜만은 `YYYY-MM-DD`, 시각만은 `HH:mm` |
| 오류 모양 | `{ "error": { "code": "NOT_LEADER", "message": "스터디장만 할 수 있어요." } }` — `message`는 화면에 그대로 보여줘요(한국어) |
| CORS | S3 정적 사이트 주소를 허용 (`Access-Control-Allow-Origin`, `Authorization`·`Content-Type` 헤더, 모든 메서드) |

### 권한 검사 (가장 중요) — 모든 요청마다 서버가 확인
화면에서 버튼을 숨기는 건 편의일 뿐, **보안은 서버가 책임**져요. `/studies/:sid/...` 요청은 항상 아래 순서로 검사해요.

1. 토큰이 없거나 만료 → `401 UNAUTHENTICATED`
2. 해당 스터디의 **승인된 구성원**이 아님 → `403 NOT_MEMBER`
3. 스터디장 전용 API인데 내 역할이 `leader`가 아님 → `403 NOT_LEADER`
4. 내 것이 아닌 자료/댓글/메모 수정·삭제 → `403 FORBIDDEN`

> 역할은 **계정이 아니라 스터디마다** 달라요. (한 사람이 A 스터디에서는 스터디장, B 스터디에서는 스터디원)

### 오류 코드 표
| HTTP | code | 언제 |
|---|---|---|
| 401 | `UNAUTHENTICATED` / `INVALID_CREDENTIALS` | 로그인 필요 / 이메일·비밀번호 불일치 |
| 403 | `NOT_MEMBER` `NOT_LEADER` `FORBIDDEN` `BLIND_PERIOD` `STUDY_LIMIT` | 위 권한 / 마감 전 타인 제출물 접근 / 스터디 개설·양도 한도(3개) 초과 |
| 404 | `NOT_FOUND` `STUDY_NOT_FOUND` | 없는 대상 / 없는 스터디 코드 |
| 409 | `EMAIL_TAKEN` `STUDY_FULL` `NOT_EVENT_DAY` `CLOSED` `LEADER_CANNOT_LEAVE` | 이메일 중복 / 정원 초과 / 모임 날이 아님 / 마감 후 불가 동작 / 스터디장은 탈퇴 불가 |
| 413 | `TOO_LARGE` | 파일 50MB 초과 |
| 422 | `VALIDATION` | 입력값 오류 (`message`에 어떤 값이 문제인지 한국어로) |

### 상수
스터디 최대 인원 **10명**(개설 시 2~10 입력), 한 계정당 **스터디장 3개까지**, 파일 **50MB** 이하, 스터디 코드 **영문 대문자+숫자 6자리**(헷갈리는 0,O,1,I 제외, 중복 없음, 영구).

---

## 1. 인증 · 내 정보

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `POST /auth/signup` | 회원가입 `{email, password(8자+), name(≤10), bio?(≤40)}` → `201 {token, user:{id,email,name,bio}}`. 이메일 중복 `409 EMAIL_TAKEN` | 누구나 |
| `POST /auth/login` | `{email, password}` → `{token, user}`. 실패 `401 INVALID_CREDENTIALS` | 누구나 |
| `GET /me` | 내 정보 `{id,email,name,bio}` | 로그인 |
| `PATCH /me` | `{name?, bio?}` | 로그인 |
| `GET /me/studies` | 내가 속한 스터디 목록 `[{id,code,name,description,maxMembers,memberCount,leaderId,leaderName,role}]` | 로그인 |

## 2. 스터디 · 가입 · 구성원

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `POST /studies` | 스터디 개설 `{name(≤20), maxMembers(2~10), description?(≤200)}` → `201` 스터디(내가 `role:"leader"`). 이미 스터디장인 스터디가 3개면 `403 STUDY_LIMIT` | 로그인 |
| `POST /studies/enter` | 코드로 입장 `{code}` → ① 이미 구성원: `{status:"member", role, study}` ② 처음: 가입 요청 생성 `{status:"requested", study:{id,name}}` + 스터디장에게 알림 ③ 이미 요청 중: `{status:"pending", study}`. 없는 코드 `404 STUDY_NOT_FOUND`, 정원 초과 `409 STUDY_FULL` | 로그인 |
| `GET /studies/:sid` | 스터디 정보 (내 `role` 포함) | 구성원 |
| `GET /studies/:sid/members` | `[{userId,name,bio,role,joinedAt,attendanceRate,attended,meetings,streak,badge:{points,stage,stageName,nextName,remaining}}]` — **모든 구성원이 서로의 출석률을 볼 수 있어요** | 구성원 |
| `GET /studies/:sid/join-requests` | 가입 대기 목록 `[{userId,name,email,bio,requestedAt}]` | 스터디장 |
| `POST /studies/:sid/join-requests/:uid/approve` | 승인 → 구성원 추가 + 신청자에게 알림. 정원 초과 시 `409 STUDY_FULL`. **최초 1회만 승인**, 이후 코드로 자유 입장 | 스터디장 |
| `POST /studies/:sid/join-requests/:uid/reject` | 거절 + 신청자에게 알림 | 스터디장 |
| `POST /studies/:sid/transfer-leader` | 스터디장 양도 `{userId}` (대상은 구성원이어야 하고, 이미 스터디장 3개면 `403 STUDY_LIMIT`). 나는 `member`가 됨 | 스터디장 |
| `DELETE /studies/:sid/members/:uid` | **스터디원 퇴출**. 본인(스터디장) 퇴출 시 `422 VALIDATION`, 구성원이 아니면 `404`. 해당 사용자의 구성원 정보, 가입 요청, **개인 체크리스트**, 공용 체크 기록을 삭제하고(작성한 제출물·댓글·메모·자료는 이름과 함께 그대로 둠) 본인에게 알림(`kicked`). 이후 다시 들어오려면 가입 요청과 승인이 다시 필요함 | 스터디장 |
| `POST /studies/:sid/leave` | **스터디 탈퇴**(본인). 스터디장은 `409 LEADER_CANNOT_LEAVE`(먼저 양도하거나 스터디 삭제). 퇴출과 같은 방식으로 정리하고 스터디장에게 알림(`left`) | 구성원(스터디원) |
| `DELETE /studies/:sid` | **스터디 삭제(폭파)**. 일정·출석·메모·공지·과제·제출물·자료·댓글·체크리스트·공부 기록·가입 요청·구성원·이 스터디 관련 알림을 모두 삭제(되돌릴 수 없음). 다른 구성원에게 알림(`study_deleted`, `studyId:null`). 화면에서는 스터디 이름을 직접 입력해야 버튼이 활성화됨 | 스터디장 |

## 3. 일정 · 출석 · 날짜 메모

출석은 **모임 일정 기준**이에요. 모임이 있는 **당일에만** 출석할 수 있어요.

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `GET /studies/:sid/events?month=YYYY-MM` | 그 달 일정 `[{id,title,date,startTime,endTime,place,description,myAttended,attendedCount,memberCount}]` | 구성원 |
| `POST /studies/:sid/events` | 일정 추가 `{title(≤40),date,startTime,endTime,place?,description?}` | 스터디장 |
| `PATCH /studies/:sid/events/:eid` · `DELETE …` | 수정 · 삭제(출석 기록도 함께 삭제) | 스터디장 |
| `POST /studies/:sid/events/:eid/attendance` | **내** 출석 체크. 일정 날짜가 오늘이 아니면 `409 NOT_EVENT_DAY`. 이미 했으면 그대로 성공(중복 저장 안 함). 응답: 내 출석 통계 `{points,attended,meetings,rate,streak,badge}` | 구성원 |
| `GET /studies/:sid/events/:eid/attendance` | 일정별 출석 현황 `[{userId,name,attended,at}]` | 스터디장 |
| `GET /studies/:sid/memos?month=YYYY-MM` | 날짜별 메모(모두 공유) `[{id,date,userId,userName,content,createdAt,edited}]` | 구성원 |
| `POST /studies/:sid/memos` | `{date,content(≤500)}` | 구성원 |
| `PATCH /studies/:sid/memos/:mid` | 내 메모만 수정 | 작성자 |
| `DELETE /studies/:sid/memos/:mid` | 내 메모 삭제 (스터디장은 모두 삭제 가능) | 작성자/스터디장 |

### 출석 점수·배지 계산 규칙 (서버가 계산해서 `badge`로 내려줘요)
- 가입일 이후의 **지난 모임**(오늘 모임은 출석 전까지 결석으로 세지 않음)을 날짜순으로 훑어요.
- 출석하면 점수 **+1**, 결석하면 **−1**(0 아래로는 내려가지 않음). 즉 결석이 쌓이면 단계가 다시 내려가요.
- 단계 기준 점수: `0 씨앗 · 5 새싹 · 20 자라는 새싹 · 30 피어나는 꽃 · 60 만개한 꽃 · 70 빛나는 꽃`
- `remaining` = 다음 단계까지 남은 점수, `rate` = 출석 횟수 ÷ 지난 모임 수 × 100(반올림, 모임이 없으면 `null`), `streak` = 현재 연속 출석 횟수.

## 4. 공지

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `GET /studies/:sid/notices` | **고정(pinned) 먼저**, 그 다음 최신순 `[{id,title,content,category("중요"\|"안내"),pinned,authorName,createdAt,edited}]` | 구성원 |
| `POST /studies/:sid/notices` | `{title(≤60),content?,category,pinned?}` | 스터디장 |
| `PATCH /studies/:sid/notices/:nid` | 수정, 또는 `{pinned:true/false}`만 보내면 고정/해제 | 스터디장 |
| `DELETE /studies/:sid/notices/:nid` | 삭제 | 스터디장 |

## 5. 과제 · 블라인드 제출 · 수정본 이력

**블라인드 규칙(서버가 지켜야 해요)**
- **마감 전**: 구성원은 *내가 낸 제출물*만 조회/다운로드 가능. 다른 사람의 제출물·파일 이름·피드백은 응답에 **아예 포함하지 않아요**. (스터디장도 마감 전에는 "누가 냈는지/몇 번 냈는지"만 볼 수 있고 내용은 못 봐요.)
- **마감 후**: 모든 구성원이 모든 제출물(최신본 + 버전 이력)과 피드백 댓글을 볼 수 있어요.
- 마감 전에 다시 제출하면 **새 버전**이 생기고 이전 버전은 이력으로 남아요 (`kind:"draft"`).
- 마감 후 제출: 처음이면 `kind:"late"`(지각 제출), 이미 낸 적 있으면 `kind:"revision"`(수정본). 둘 다 이력에 버전으로 쌓여요.

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `GET /studies/:sid/assignments` | `[{id,title,description,cautions,dueAt,closed,createdAt,mySubmitted,myVersions,submittedCount,total}]` 마감 늦은 순 | 구성원 |
| `POST /studies/:sid/assignments` | `{title(≤60),dueAt,description?,cautions?}` (cautions = 주의사항). 구성원에게 알림 | 스터디장 |
| `PATCH` / `DELETE /studies/:sid/assignments/:aid` | 수정 / 삭제(제출물·댓글 함께 삭제) | 스터디장 |
| `GET /studies/:sid/assignments/:aid` | 상세 `{assignment, mine:[버전…], submittedCount, total, status?, submissions:[]}` — `status`(전체 제출 현황)는 **스터디장에게만**, `submissions`(모두의 제출물)은 **마감 후에만** 채움. 항목: `{userId,name,latest:{id,version,kind,late,fileName,fileSize,note,createdAt},versions:[…],commentCount}` | 구성원 |
| `POST /studies/:sid/assignments/:aid/submissions` | 제출 `{fileKey?,fileName?,fileSize?,note?}` (파일이나 메모 중 하나는 필수) → `201` 새 버전 | 구성원 |
| `DELETE /studies/:sid/submissions/:id` | 내 제출 버전 삭제 (**마감 전만**, 마감 후 `409 CLOSED`) | 작성자 |
| `GET /studies/:sid/submissions/:id/download-url` | S3 임시 다운로드 주소 `{url,fileName,expiresIn}`. 내 것이 아니고 마감 전이면 `403 BLIND_PERIOD` | 구성원 |

## 6. 자료실

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `GET /studies/:sid/files?q=&type=` | `[{id,type("file"\|"link"),label,title,fileName,size,url,description,userId,userName,createdAt,commentCount}]`. `type`은 `pdf`,`zip`,`link` 등 확장자 라벨 | 구성원 |
| `POST /studies/:sid/files` | 파일: `{type:"file",title,fileKey,fileName,size,description?}` / 링크: `{type:"link",title,url,description?}` | 구성원 |
| `PATCH /studies/:sid/files/:fid` | 제목·설명 수정, **파일 교체**(`fileKey,fileName,size` 새 값 전달 시 교체), 링크 주소 수정 — **올린 사람만** | 작성자 |
| `DELETE /studies/:sid/files/:fid` | 올린 사람 또는 스터디장 | 작성자/스터디장 |
| `GET /studies/:sid/files/:fid/download-url` | S3 임시 다운로드 주소. 링크 자료는 `{url,fileName:null}` | 구성원 |

## 7. 파일 업로드 · 다운로드 (S3 presigned URL)

파일은 **서버를 거치지 않고 브라우저가 S3로 바로** 올려요. (서버 부담·용량 한도를 줄이기 위해)

```
1) POST /studies/:sid/uploads/presign  {fileName, size, contentType, purpose:"file"|"submission"}
   → { uploadUrl, fileKey, expiresIn:300 }          ← 서버: 50MB 초과면 413, S3 PutObject presigned URL 생성
2) 브라우저가 PUT uploadUrl (본문=파일, Content-Type 동일)   ← S3 버킷은 private, CORS에서 PUT 허용
3) POST 제출/자료 등록 API에 fileKey 전달 → DB에 fileKey 저장
4) 내려받을 때: GET …/download-url → 서버가 권한 확인 후 GetObject presigned URL(짧은 만료) 반환
```
- `fileKey` 권장 형식: `studies/{sid}/{submissions|files}/{userId}/{timestamp}-{랜덤}-{안전한파일명}`
- 서버는 **fileKey가 해당 스터디 경로로 시작하는지**, 올린 사람이 본인인지 등록 시 확인하세요.
- 버킷은 퍼블릭 차단. 다운로드 주소는 5분 정도로 짧게.

## 8. 댓글 (자료 · 과제 · 제출물 피드백 공통)

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `GET /studies/:sid/comments?targetType=file\|assignment\|submission&targetId=` | `[{id,userId,userName,content,createdAt,edited,mine}]`. `submission` 대상은 **마감 후에만**(`403 BLIND_PERIOD`) | 구성원 |
| `POST /studies/:sid/comments` | `{targetType,targetId,content(≤1000)}`. 제출물 피드백이면 제출자에게 알림 | 구성원 |
| `PATCH /studies/:sid/comments/:id` | 내 댓글만 수정 | 작성자 |
| `DELETE /studies/:sid/comments/:id` | 내 댓글 삭제 (스터디장은 모두 삭제 가능) | 작성자/스터디장 |

## 9. 체크리스트 (개인 + 공용)

- **개인**: 스터디장 포함 각자의 것. **본인에게만** 보임(남의 항목은 조회 불가). 완료한 항목은 **다음 날 목록에서 사라짐**(`doneAt`이 오늘이 아니면 응답에서 제외, 미완료는 계속 유지).
- **공용**: 스터디장이 등록, 구성원이 각자 체크. 모두의 완료 개수는 보이고, **누가 완료했는지 이름은 스터디장에게만** 보임(`doneBy`).

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `GET /studies/:sid/checklist` | `{personal:[{id,title,memo,done,doneAt,order}], shared:[{id,title,memo,due,done,doneCount,total,doneBy?}]}` | 구성원 |
| `POST /studies/:sid/checklist/personal` | `{title(≤60),memo?}` | 구성원 |
| `PATCH /studies/:sid/checklist/personal/:id` | `{title?,memo?,done?}` (done=true 이면 `doneAt`=오늘) — 내 항목만 | 본인 |
| `DELETE /studies/:sid/checklist/personal/:id` | 내 항목만 | 본인 |
| `PUT /studies/:sid/checklist/personal/order` | 순서 저장 `{ids:[…]}` (끌어서/▲▼ 이동 결과) | 본인 |
| `POST /studies/:sid/checklist/shared` | `{title,due?,memo?}` | 스터디장 |
| `PATCH` / `DELETE /studies/:sid/checklist/shared/:id` | 수정 / 삭제 | 스터디장 |
| `PUT /studies/:sid/checklist/shared/:id/check` | 내 체크 `{done:true/false}` | 구성원 |

## 10. 집중 타이머 · 대시보드 · 주간 리포트 · 참여 저하 알림 · 알림함

| 메서드 · 주소 | 설명 | 권한 |
|---|---|---|
| `POST /studies/:sid/study-logs` | 타이머 종료 시 기록 `{seconds(1~86400), startedAt?}` — 화면은 0부터 올라가는 시간을 보내요 | 구성원 |
| `GET /studies/:sid/study-logs/summary` | `{todaySeconds,weekSeconds,totalSeconds}` | 구성원 |
| `GET /studies/:sid/dashboard` | 대시보드 한 번에: `{week:{start,events}, nextEvent, todayEvent, me:{badge,attendanceRate,attended,meetings,streak}, group:{percent,done,total}, notices(3), assignments(최대 4), timer:{todaySeconds,totalSeconds}, leader?:{pendingRequests,alerts}}` (`leader`는 스터디장만) | 구성원 |
| `GET /studies/:sid/reports/weekly?weekStart=YYYY-MM-DD` | 주간 리포트(월~일). `{weekStart,weekEnd, me:{attendance,assignments,studySeconds,dailySeconds[7],checklist}, group:{avgAttendanceRate,totalStudySeconds,submissionRate,sharedProgress}, members?:[…]}` — `members`(개인별 표)는 **스터디장만** | 구성원 |
| `GET /studies/:sid/alerts` | **참여 저하 알림** `[{userId,name,reasons[],severity("high"\|"mid")}]` | 스터디장 |
| `POST /studies/:sid/members/:uid/nudge` | 응원 알림 전송 `{message?}` | 스터디장 |
| `GET /notifications` | 내 알림 최근 30개 `[{id,studyId,type,message,link,read,createdAt}]` | 로그인 |
| `POST /notifications/read-all` · `POST /notifications/:id/read` | 읽음 처리 | 본인 |

### 참여 저하 알림 기준 (스터디원 대상, 하나라도 해당되면 표시)
1. 최근 **14일** 지난 모임 출석률 **50% 미만** (모임 2회 이상일 때)
2. **연속 2회 이상 결석**
3. 최근 14일 안에 마감된 과제 **미제출**이 있음
4. 최근 **7일간 학습 기록 없음**

사유가 2개 이상이면 `severity:"high"`, 1개면 `"mid"`.
알림 종류(`type`): `join_request, approved, rejected, transfer, assignment, feedback, nudge, kicked, left, study_deleted`.

---

## 11. 데이터베이스(RDS MySQL) 테이블 제안

| 테이블 | 주요 컬럼 |
|---|---|
| `users` | id, email(UNIQUE), password_hash, name, bio, created_at |
| `studies` | id, code(UNIQUE), name, description, max_members, leader_id, created_by, created_at |
| `study_members` | study_id, user_id, role(`leader`/`member`), joined_at — PK(study_id,user_id) |
| `join_requests` | study_id, user_id, requested_at |
| `events` | id, study_id, title, date, start_time, end_time, place, description |
| `attendance` | event_id, user_id, checked_at — PK(event_id,user_id) |
| `memos` | id, study_id, date, user_id, content, created_at, updated_at |
| `notices` | id, study_id, title, content, category, pinned, author_id, created_at, updated_at |
| `assignments` | id, study_id, title, description, cautions, due_at, author_id, created_at |
| `submissions` | id, assignment_id, user_id, version, kind, late, file_key, file_name, file_size, note, created_at |
| `files` | id, study_id, user_id, type, title, file_key, file_name, size, url, description, created_at |
| `comments` | id, study_id, target_type, target_id, user_id, content, created_at, updated_at |
| `checklist_personal` | id, study_id, user_id, title, memo, done, done_at, sort_order |
| `checklist_shared` | id, study_id, title, memo, due, sort_order |
| `checklist_shared_checks` | item_id, user_id, done_at |
| `study_logs` | id, study_id, user_id, date, seconds, started_at |
| `notifications` | id, user_id, study_id, type, message, link, is_read, created_at |

모든 쿼리는 **파라미터 바인딩**(`?`)으로 작성해 SQL 인젝션을 막아 주세요. 모든 `/studies/:sid/...` 조회는 `study_id` 조건을 꼭 포함해야 다른 스터디 데이터가 섞이지 않아요.

## 12. 구현 순서 추천 (백엔드 팀)

1. `POST /auth/signup`, `/auth/login`, JWT 미들웨어, `GET /me`
2. 권한 미들웨어(`requireMember`, `requireLeader`) — **이게 모든 API의 기반**
3. 스터디 개설 · 코드 입장 · 가입 승인 · 구성원 목록
4. 일정 · 출석 · 메모 → 공지 → 과제/제출(블라인드) → 자료·S3 presign → 댓글 → 체크리스트
5. 대시보드 · 리포트 · 참여 저하 알림 · 알림함
6. 프론트 `config.js`의 `USE_MOCK:false` 로 바꿔 화면과 함께 점검

---

## 13. 연동 시 꼭 알아야 할 점 (v1.1 추가)

### 13-1. 이 문서가 다루는 범위
프론트엔드 코드(`app.js`, `leader.js`, `auth.js`)가 실제로 호출하는 API **전부**가 위 표에 들어 있어요(코드에서 호출 목록을 뽑아 대조함).
화면에서는 아직 쓰지 않지만 만들어 두면 좋은 API: `GET /me`, `PATCH /me`, `GET /studies/:sid/study-logs/summary`. 우선순위는 낮아요.

### 13-2. 시간대 (가장 흔한 버그)
- EC2 서버의 기본 시간대는 **UTC**예요. 그런데 "오늘", "이번 달", "출석 가능한 날", "주간 리포트의 월~일", "완료 항목 다음 날 사라짐"은 모두 **한국 시간(Asia/Seoul) 기준**이어야 해요.
- 서버에서 날짜를 계산할 때는 한국 시간으로 바꿔서 계산하세요. (예: 새벽 1시에 출석했는데 UTC 기준으로는 전날이라 "모임 날이 아님"이 되는 오류)
- 프론트는 마감 일시(`dueAt`)를 UTC ISO 문자열로 보내고(`2026-11-24T14:59:00.000Z`), 받은 값도 같은 형식으로 읽어요. 날짜만 필요한 값(`date`, `due`)은 `YYYY-MM-DD` 문자열 그대로 주고받아요.

### 13-3. 인증·오류 처리
- 로그인/회원가입(`/auth/...`)을 제외한 요청에서 **401이 오면 프론트는 로그인 정보를 지우고 로그인 화면으로 보내요.** 그러니 401은 "토큰 없음/만료/위조"에만 쓰고, 권한 부족은 반드시 **403**으로 주세요.
- JWT 만료 시간은 팀이 정하면 돼요(추천 7일). 갱신(refresh) 기능은 없어요. 만료되면 다시 로그인해요.
- 오류 응답은 항상 `{ "error": { "code", "message" } }`. `message`는 사용자에게 그대로 보이니 한국어 문장으로 써 주세요.
- 성공 응답: 생성(`POST`로 새로 만듦)은 **201**, 나머지는 200. 삭제 등 내용이 없을 때는 `{ "ok": true }`를 주세요(빈 본문 `204`는 프론트가 JSON을 읽다 실패해요).

### 13-4. 형식 규칙
- 모든 `id`, `userId`는 **숫자**예요. (문자열 UUID로 바꾸면 화면의 일부 비교가 깨져요.)
- 필드 이름은 **camelCase**(`dueAt`, `fileName`)로 응답하세요. MySQL 컬럼이 snake_case(`due_at`)여도 응답할 때 바꿔 주세요.
- 프론트는 모르는 추가 필드는 무시하니, 필드를 더 주는 건 괜찮아요. **이름을 바꾸거나 빼면** 화면이 깨져요.
- `done`, `pinned`, `closed`, `late`, `mine`, `edited` 등은 **true/false**로 주세요(MySQL의 0/1 그대로 주면 안 돼요).
- `GET /files?q=&type=`: `q`는 제목 부분 일치, `type`은 `pdf`·`zip`·`link`처럼 확장자(소문자) 또는 `link`.

### 13-5. 파일 업로드·다운로드 (S3)
- presign 요청에서 프론트가 `contentType`을 보내요. 서버는 `PutObjectCommand`에 **같은 ContentType**을 넣어 서명해야 하고(다르면 S3가 403), 프론트는 PUT할 때 같은 `Content-Type` 헤더를 붙여요.
- 파일용 S3 버킷 CORS에 `PUT`, `GET`과 `AllowedHeaders: ["*"]`가 필요해요(브라우저가 S3로 직접 올리기 때문).
- 다운로드: 서버는 `download-url`에서 GetObject 서명 주소를 줘요. 브라우저는 다른 도메인 주소의 파일 이름을 마음대로 못 바꿔서, 서명할 때 `ResponseContentDisposition: attachment; filename*=UTF-8''<인코딩한 원래 파일명>`을 넣어 주세요(한글 파일명이 깨지지 않아요).
- 프론트는 `download-url` 응답의 `url`로 이동해 내려받고, 링크 자료(`type:"link"`)는 `url`을 새 탭으로 열어요.

### 13-6. 서버가 계산해야 하는 값 (참고 코드는 mock-server.js)
아래는 DB에 저장된 값이 아니라 **계산해서 내려주는 값**이에요. 계산식은 `mock-server.js`의 같은 이름 함수를 그대로 옮기면 돼요.
- 출석 점수·배지·출석률·연속 출석: `stats()` / `badgeOf()`
- 참여 저하 알림: `alertsOf()` (본문 10번의 기준표와 동일)
- 주간 리포트: `weekOf()`
- 공용 체크리스트 진행률: `sharedProgress()`
- `closed`(마감 여부): 서버 현재 시각과 `dueAt` 비교로 **서버가** 결정해요(브라우저 시계를 믿지 않음).
> `mock-server.js`는 정답 "예시"예요. 단, 연습용이라 단순화한 부분이 있어요: 비밀번호를 그대로 저장, 토큰이 `mock.<id>` 형태, 데이터를 한 번에 메모리에서 처리. 이 세 가지는 따라 하지 마세요.

### 13-7. 서버가 반드시 지켜야 할 규칙 (화면은 믿지 않음)
1. 모든 `/studies/:sid/...`에서 로그인 → 구성원 → (스터디장 전용이면) 스터디장 순서로 검사.
2. 블라인드: 마감 전 타인의 제출물, 제출 파일명, 피드백 댓글은 **응답에 아예 넣지 않기**.
3. 내 것만 수정·삭제: 자료, 댓글, 메모, 개인 체크리스트(스터디장은 댓글·메모·자료 삭제만 추가로 가능).
4. 개인 체크리스트는 본인 것만 조회.
5. 파일 `fileKey`는 `studies/{sid}/` 경로로 시작하고, 올린 본인의 경로인지 확인한 뒤에만 등록.
6. 정원(최대 10명), 스터디장 3개 제한, 코드 중복 방지는 서버에서 검사.
7. 퇴출·탈퇴·스터디 삭제 후에는 그 스터디의 모든 API가 즉시 `403 NOT_MEMBER`(삭제된 스터디는 `404`)여야 해요. 화면은 이 응답을 받으면 로그인 화면으로 돌려보내요.
8. 스터디 삭제는 한 번의 **트랜잭션**으로 관련 테이블을 모두 지우세요(외래 키에 `ON DELETE CASCADE`를 쓰면 편해요). S3에 올라간 `studies/{sid}/` 경로의 파일 삭제는 선택 사항이에요(수업 범위에서는 생략 가능).

### 13-8. 프론트와 연결할 때 확인 순서
1. `GET /api/v1/health`가 브라우저에서 열리는지(보안 그룹·서버 실행 확인).
2. `config.js`에서 `USE_MOCK:false`, `API_BASE` 설정 → 로그인 시도.
3. 크롬 F12 → Network 탭에서 빨간 요청을 눌러 상태 코드와 응답을 확인.
   - CORS 오류 → 서버 CORS 허용 주소 (프론트 S3 주소, `Authorization` 헤더 허용)
   - `Failed to fetch` → 주소·포트·보안 그룹
   - 화면이 비어 있음 → 응답 필드 이름이 명세와 다름
4. 연결 우선순위: 로그인 → 스터디 입장 → 대시보드 → 일정/출석 → 과제 → 자료/파일 → 나머지.
