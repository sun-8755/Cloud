# 그로브(GROVE) 프론트엔드 — 스터디장 / 스터디원 HTML + API 연동

구름팀 · 클라우드응용시스템 · 프론트엔드 담당 최우리

## 1. 지금 바로 해 보기 (서버 없이)

1. 이 폴더의 `index.html`을 더블클릭해서 브라우저(크롬 추천)로 열어요.
2. 연습용 계정으로 로그인해 보세요. (비밀번호는 모두 `grove1234`, 스터디 코드 `CLOUD7`)

| 역할 | 이메일 | 이동하는 화면 |
|---|---|---|
| 스터디장 | `minseo.kim@campus.ac.kr` | `leader.html` |
| 스터디원 | `jihun.lee@campus.ac.kr` | `member.html` |
| 승인 대기 체험 | `haneul.jung@campus.ac.kr` | 처음 입장 → 가입 요청 → 스터디장이 승인해야 입장 |

로그인 화면 아래 "연습 데이터 처음으로 되돌리기"를 누르면 데이터가 초기화돼요.
**이때는 가짜 서버(`mock-server.js`)가 브라우저 안에서 API를 흉내 내고 있어요.** 데이터는 이 브라우저에만 저장돼요.

## 2. 폴더 구조

```
grove-frontend/
├─ index.html          로그인 · 회원가입 · 스터디 개설 · 코드 입장 (모두 공용)
├─ leader.html         스터디장 화면
├─ member.html         스터디원 화면
├─ API_SPEC.md         백엔드 팀에게 줄 API 명세
└─ assets/
   ├─ config.js        ★ 서버 연결 설정 (여기만 바꾸면 돼요)
   ├─ core.js          API 호출 · 파일 업로드/다운로드 · 공통 도구
   ├─ app.js           스터디장·스터디원이 같이 쓰는 화면 코드
   ├─ leader.js        스터디장 전용 기능 (leader.html 에서만 불러옴)
   ├─ auth.js          로그인 화면 코드
   ├─ mock-server.js   연습용 가짜 서버 (진짜 서버가 생기면 불필요)
   └─ style.css        디자인
```

### 역할을 나눈 방법
- 로그인은 한 곳(`index.html`)이에요. 로그인하고 스터디 코드를 넣으면, **그 스터디에서의 내 역할**에 따라 `leader.html` 또는 `member.html`로 이동해요.
- 역할은 계정이 아니라 **스터디마다** 달라요. 어떤 스터디의 스터디장이 다른 스터디에서는 스터디원일 수 있어요.
- `member.html`에는 `leader.js`가 아예 들어 있지 않아서, 스터디원 화면에는 과제 등록·승인·양도·참여 현황 코드가 전달되지 않아요.
- 스터디원이 `leader.html` 주소를 직접 열어도, 서버가 알려 준 역할과 다르면 자동으로 `member.html`로 돌려보내요.
- ⚠ **화면 숨김은 보안이 아니에요.** 스터디원이 개발자 도구로 스터디장 API를 직접 호출해도 서버가 `403`으로 막아야 해요. 그래서 `API_SPEC.md`에 권한 검사를 가장 먼저 적어 두었어요. (가짜 서버도 똑같이 막아요.)

## 3. 진짜 서버(EC2)에 연결하기

백엔드가 `API_SPEC.md`대로 만들어졌다면, `assets/config.js`만 고치면 돼요.

```js
window.GROVE_CONFIG = {
  USE_MOCK: false,                              // ← true → false
  API_BASE: 'http://<EC2 퍼블릭 IP>:3000/api/v1', // ← 서버 주소 (끝에 / 붙이지 않기)
  MAX_UPLOAD_MB: 50
};
```

그리고 아래 두 가지를 꼭 확인하세요.

1. **서버 CORS** — 브라우저는 다른 주소의 서버에 요청할 때 서버가 허락해야만 통과시켜요. Express라면:
   ```js
   const cors = require('cors');
   app.use(cors({ origin: 'http://<S3 정적 사이트 주소>', allowedHeaders: ['Content-Type','Authorization'] }));
   ```
2. **EC2 보안 그룹** — 3000번(또는 사용하는 포트) 인바운드를 열어야 해요. 나중에 HTTPS를 쓰면 `API_BASE`도 `https://`로 바꿔요. (S3 사이트가 https인데 API가 http이면 브라우저가 막아요 = "혼합 콘텐츠")

배포할 때 `index.html`, `leader.html`, `member.html`에서 `<script src="assets/mock-server.js">` 줄은 지워도 돼요. (남겨 두어도 `USE_MOCK:false`면 쓰이지 않아요.)

## 4. S3에 올려 공개하기 (정적 웹 호스팅)

1. S3 버킷 만들기 → 속성 탭에서 **정적 웹 사이트 호스팅** 켜기 (인덱스 문서: `index.html`)
2. 이 폴더의 파일을 **폴더 구조 그대로**(assets 폴더 포함) 업로드
3. 퍼블릭 읽기를 허용하는 버킷 정책 추가 (프론트 파일 버킷만! **파일 업로드용 버킷과는 다른 버킷**으로 분리하세요)
4. 웹사이트 엔드포인트 주소로 접속해 확인

> 스터디 자료·과제 파일을 저장하는 버킷은 **퍼블릭 차단**을 유지해요. 다운로드는 서버가 만들어 주는 짧은 임시 주소로만 가능해요. 이 버킷에도 브라우저가 파일을 PUT 할 수 있도록 **CORS 설정**이 필요해요:
> ```json
> [{ "AllowedHeaders": ["*"], "AllowedMethods": ["PUT","GET"], "AllowedOrigins": ["http://<S3 정적 사이트 주소>"], "ExposeHeaders": [] }]
> ```

## 5. 화면 ↔ API 연결표

| 화면 | 주로 쓰는 API |
|---|---|
| 로그인 / 회원가입 | `POST /auth/login`, `/auth/signup`, `POST /studies/enter`, `POST /studies`, `GET /me/studies` |
| 대시보드 | `GET /studies/:sid/dashboard`, `POST …/events/:eid/attendance`, `POST …/study-logs` |
| 일정 · 출석 · 메모 | `…/events`, `…/events/:eid/attendance`, `…/memos` |
| 과제방 | `…/assignments`, `…/assignments/:aid/submissions`, `…/submissions/:id/download-url`, `…/comments` |
| 자료실 | `…/files`, `…/uploads/presign`, `…/files/:fid/download-url`, `…/comments` |
| 공지 | `…/notices` |
| 체크리스트 | `…/checklist`, `…/checklist/personal`, `…/checklist/shared/:id/check` |
| 주간 리포트 | `…/reports/weekly` |
| 참여 현황 (스터디장) | `…/alerts`, `…/members/:uid/nudge` |
| 톱니바퀴(스터디원 · 설정) | `…/members`, `…/join-requests`, `…/transfer-leader` |
| 알림(종) | `GET /notifications`, `POST /notifications/read-all` |

## 6. 이 연습 서버로 확인한 것 (자동 테스트 72개 통과)

PPT의 성공 시나리오와 권한 항목을 기준으로 확인했어요.
- 스터디장/스터디원이 각자 맞는 HTML로 이동, 잘못된 HTML 접근은 되돌림
- 스터디원의 과제 등록·참여 현황·가입 요청 조회 API 호출은 `403 NOT_LEADER`
- 마감 전에는 내 제출물만 보이고, 마감 후에는 모두의 제출물·수정본 이력·피드백이 열림
- 마감 전 재제출 시 v2 생성 + v1 이력 유지, 파일 업로드·다운로드·교체
- 출석은 모임 당일만 가능 (다른 날은 `409`)
- 개인 체크리스트는 본인만 보임, 완료 항목은 아래로, 순서 이동
- 회원가입 → 스터디 개설(계정당 3개 제한) → QR 링크로 코드 자동 입력 → 가입 요청 → 승인
- 스터디장의 스터디원 퇴출 · 스터디 삭제(이름 입력 확인), 스터디원의 탈퇴 (스터디장은 탈퇴 불가), 권한 없는 호출은 403

## 7. 알아 두면 좋은 점

- **QR 코드**는 인터넷에서 라이브러리(`qrcode-generator`)를 불러와서 만들어요. 오프라인이면 QR 자리에 안내만 나와요. QR을 찍으면 `index.html?code=코드`로 열려서 스터디 코드가 미리 입력돼요 → S3에 올린 뒤의 실제 주소로 만들어져요.
- 연습 서버는 비밀번호를 **그대로** 저장해요. 진짜 서버는 반드시 bcrypt로 해시하세요.
- 연습 서버의 샘플 파일(시드 데이터)은 내려받으면 안내 문구가 든 텍스트 파일이 받아져요. **직접 올린 파일**은 실제로 내려받을 수 있어요.
- 브라우저 저장소가 막힌 환경(시크릿 모드 등)에서는 새로고침하면 로그인이 풀리거나 연습 데이터가 초기화될 수 있어요.
- 로그인 화면 문구는 기존 시안 그대로 두고, 사이트 이름만 그로브로 바꿨어요.
