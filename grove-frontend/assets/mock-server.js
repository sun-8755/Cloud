/* ============================================================
   그로브 mock 서버 (연습용 가짜 서버)
   - 진짜 서버(Express)가 없어도 화면이 똑같이 동작하도록, 브라우저 안에서
     API 명세(API_SPEC.md)와 같은 주소·요청·응답을 흉내 내요.
   - 데이터는 localStorage에, 업로드한 파일은 IndexedDB에 저장돼요.
   - 진짜 서버가 생기면 config.js 의 USE_MOCK 을 false 로 바꾸면 이 파일은 쓰이지 않아요.
   - 주의: 비밀번호를 그대로 저장해요(연습용). 진짜 서버는 반드시 bcrypt 등으로 해시해야 해요.
   ============================================================ */
(function () {
  'use strict';
  const KEY = 'grove-mock-v1';
  const MAX_MEMBERS = 10, MAX_LEAD = 3, MAX_FILE = 50 * 1024 * 1024;

  /* ---------- 날짜 도우미 ---------- */
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
  const dow = s => new Date(s + 'T00:00:00').getDay();
  const monday = s => addDays(s, -((dow(s) + 6) % 7));
  const nowISO = () => new Date().toISOString();
  const kst = (d, t) => `${d}T${t}:00+09:00`;
  const E = (status, code, message) => Object.assign(new Error(message), { status, code });
  const out = (data, status = 200) => ({ __r: 1, status, data });

  /* ---------- 저장소 ---------- */
  let db = null;
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* 저장 실패는 무시 */ } }
  function load() {
    if (db) return;
    try { const s = localStorage.getItem(KEY); if (s) { const x = JSON.parse(s); if (x && x.v === 1) { db = x; return; } } } catch (e) { /* 새로 시작 */ }
    db = seed(); save();
  }

  /* ---------- 데모 데이터 (오늘 날짜 기준으로 만들어져요) ---------- */
  function seed() {
    const d = { v: 1, seq: 1000, users: [], studies: [], members: [], requests: [], events: [], attendance: [], memos: [], notices: [], checklist: [], shared: [], sharedChecks: [], assignments: [], submissions: [], files: [], comments: [], logs: [], notifications: [] };
    const T = today(), ago = n => addDays(T, -n), at = (date, time) => new Date(date + 'T' + time + ':00').toISOString(), nid = () => ++d.seq;
    const names = ['김민서', '이지훈', '박도윤', '최수빈', '한예린', '이준호', '정하늘'];
    const mails = ['minseo.kim', 'jihun.lee', 'doyun.park', 'subin.choi', 'yerin.han', 'junho.lee', 'haneul.jung'].map(x => x + '@campus.ac.kr');
    const bios = ['컴퓨터공학과 3학년 · 꾸준히 배우는 중', '서버리스에 푹 빠졌어요', '실습은 직접 해봐야 제맛', '오류 해결 노트 담당', '문서 정리하는 걸 좋아해요', '천천히, 끝까지', '새로 합류하고 싶어요'];
    names.forEach((n, i) => d.users.push({ id: i + 1, email: mails[i], name: n, bio: bios[i], pw: 'grove1234', createdAt: at(ago(90), '09:00') }));
    d.studies.push({ id: 1, code: 'CLOUD7', name: '구름 위 새싹들', description: 'AWS 클라우드 응용', maxMembers: MAX_MEMBERS, leaderId: 1, createdBy: 1, createdAt: at(ago(84), '09:00') });
    for (let i = 1; i <= 6; i++) d.members.push({ studyId: 1, userId: i, role: i === 1 ? 'leader' : 'member', joinedAt: at(ago(84), '09:00') });
    d.requests.push({ studyId: 1, userId: 7, requestedAt: at(ago(1), '21:10') });

    // 일정: 월·수·금 정기 스터디 + 오늘 모임
    const topics = ['AWS 기초와 클라우드 이해', 'IAM · 권한 설계', 'EC2 서버 배포', 'S3 정적 웹 호스팅', 'VPC 네트워크', 'RDS 연결 실습'];
    let k = 0; const past = [];
    for (let n = 84; n >= 1; n--) { const s = ago(n); if ([1, 3, 5].includes(dow(s))) { const e = { id: nid(), studyId: 1, title: topics[k++ % topics.length], date: s, startTime: '19:00', endTime: '20:30', place: '온라인 · 화상 회의실', description: '' }; d.events.push(e); past.push(e); } }
    d.events.push({ id: nid(), studyId: 1, title: 'Lambda와 API Gateway 실습', date: T, startTime: '19:00', endTime: '20:30', place: '온라인 · 화상 회의실', description: 'Lambda 함수를 만들고 API Gateway와 연결해요. 실습 전 비용 알림을 확인해 주세요.' });
    const fut = ['DynamoDB 데이터 모델링', '프로젝트 중간 공유', '팀 프로젝트 배포와 공유']; let f = 0;
    for (let n = 1; n <= 21; n++) { const s = addDays(T, n); if ([1, 3, 5].includes(dow(s)) && f < fut.length) d.events.push({ id: nid(), studyId: 1, title: fut[f++], date: s, startTime: '19:00', endTime: '20:30', place: '온라인 · 화상 회의실', description: '' }); }
    // 출석: 멤버마다 출석 확률이 달라요 (준호·수빈은 최근 결석이 있어 '참여 저하 알림' 예시가 돼요)
    const prob = { 1: .95, 2: .85, 3: .7, 4: .75, 5: .9, 6: .4 };
    past.forEach((e, j) => { for (let u = 1; u <= 6; u++) { let ok = ((j * 37 + u * 101) % 100) / 100 < prob[u]; if (u === 6 && j >= past.length - 3) ok = false; if (u === 4 && j >= past.length - 2) ok = false; if (ok) d.attendance.push({ eventId: e.id, userId: u, at: at(e.date, '19:05') }); } });

    // 공지
    d.notices.push({ id: nid(), studyId: 1, title: '오늘 실습 전, AWS 비용 알림을 설정해 주세요', content: '예산은 5달러로 설정하고, 실습 후에는 사용한 리소스를 꼭 정리해요.\n1. AWS Budgets에서 월별 예산을 5달러로 만들어요.\n2. 실습에 사용할 리전과 실행 역할을 확인해요.\n3. 실습이 끝나면 사용한 리소스를 정리해요.', category: '중요', pinned: true, authorId: 1, createdAt: at(T, '09:30'), updatedAt: at(T, '09:30') });
    d.notices.push({ id: nid(), studyId: 1, title: '중간 프로젝트 팀별 주제를 공유해 주세요', content: '팀별로 만들고 싶은 서비스와 사용할 AWS 서비스를 정리해 함께 나눠요.', category: '안내', pinned: false, authorId: 1, createdAt: at(ago(3), '10:00'), updatedAt: at(ago(3), '10:00') });

    // 과제 (1: 마감됨 / 2: 진행 중 / 3: 진행 중)
    const A1 = nid(), A2 = nid(), A3 = nid();
    d.assignments.push({ id: A1, studyId: 1, title: 'RDS 연결 실습 정리', description: 'EC2와 RDS를 연결하고 보안 그룹 설정을 정리해요.', cautions: '비밀번호나 접속 주소가 그대로 보이지 않게 가려서 올려 주세요.', dueAt: kst(ago(9), '23:59'), createdAt: at(ago(16), '10:00'), authorId: 1 });
    d.assignments.push({ id: A2, studyId: 1, title: 'Lambda 함수 배포하기', description: '입력한 이름으로 인사하는 API를 만들고 실행 결과를 공유해요.\n① 이름을 받아 인사 메시지를 반환하는 Lambda 함수를 만들어요.\n② 실행 역할을 설정하고, 테스트 이벤트로 실행 결과를 확인해요.\n③ 소스 코드와 실행 화면을 하나의 압축 파일로 제출해 주세요.', cautions: '실행 역할에는 필요한 최소 권한만 부여하고, 실습이 끝나면 리소스를 정리해 주세요.', dueAt: kst(addDays(T, 1), '23:59'), createdAt: at(ago(2), '10:00'), authorId: 1 });
    d.assignments.push({ id: A3, studyId: 1, title: 'API 응답 테스트 결과 올리기', description: '정상 요청과 오류 요청을 각각 테스트하고 응답을 비교해요.', cautions: '', dueAt: kst(addDays(T, 3), '23:59'), createdAt: at(ago(1), '10:00'), authorId: 1 });
    const sub = (a, u, v, kind, name, note, when) => { const id = nid(); d.submissions.push({ id, assignmentId: a, userId: u, version: v, kind, late: false, fileKey: 'seed/' + name, fileName: name, fileSize: 240000 + u * 31000, note, createdAt: when }); return id; };
    const s1 = [1, 2, 3, 4, 5, 6].map(u => sub(A1, u, 1, 'draft', names[u - 1] + '_RDS_정리.pdf', '', at(ago(10), '2' + (u % 4) + ':1' + u)));
    sub(A1, 2, 2, 'revision', '이지훈_RDS_정리_수정본.pdf', '피드백 반영해서 보안 그룹 그림을 추가했어요.', at(ago(8), '12:30'));
    sub(A1, 3, 2, 'revision', '박도윤_RDS_정리_수정본.pdf', '', at(ago(7), '09:10'));
    sub(A2, 1, 1, 'draft', '김민서_Lambda_실습.zip', '', at(T, '11:20'));
    sub(A2, 2, 1, 'draft', '이지훈_Lambda_실습.zip', '', at(ago(1), '22:10'));
    sub(A2, 3, 1, 'draft', '박도윤_Lambda_실습.zip', '', at(ago(1), '20:40'));
    sub(A2, 5, 1, 'draft', '한예린_Lambda_실습.zip', '', at(T, '08:50'));
    sub(A3, 2, 1, 'draft', '이지훈_API_테스트.pdf', '', at(T, '10:05'));
    const cm = (type, tid, u, text, when) => d.comments.push({ id: nid(), studyId: 1, targetType: type, targetId: tid, userId: u, content: text, createdAt: when, updatedAt: when });
    cm('submission', s1[1], 1, '보안 그룹의 인바운드 규칙 설명이 좋아요. 아웃바운드도 한 줄만 더 적어 볼까요?', at(ago(9), '10:00'));
    cm('submission', s1[1], 4, '@이지훈 그림 정리가 깔끔해서 참고했어요!', at(ago(9), '14:20'));
    cm('submission', s1[2], 2, '@박도윤 접속 주소를 가린 방식이 좋았어요.', at(ago(9), '16:00'));
    cm('assignment', A2, 2, '@김민서 실행 역할에 권한을 추가하니 정상 작동해요! 테스트 결과도 올렸습니다.', at(T, '10:15'));

    // 자료
    const fl = (type, title, u, when, key, size, url, desc) => d.files.push({ id: nid(), studyId: 1, userId: u, type, title, fileKey: key ? 'seed/' + key : null, fileName: key || null, size: size || 0, url: url || null, description: desc || '', createdAt: when });
    fl('file', 'Lambda 실습 가이드.pdf', 2, at(T, '10:05'), 'Lambda 실습 가이드.pdf', 1800000, null, '오늘 스터디용 실습 가이드예요. 함수 생성부터 실행 역할 설정까지 순서대로 정리했어요. 궁금한 점은 댓글로 남겨 주세요!');
    fl('file', 'API Gateway 테스트 예제.zip', 3, at(ago(2), '10:21'), 'API Gateway 테스트 예제.zip', 820000);
    fl('file', 'AWS 비용 관리 체크리스트.pdf', 1, at(ago(3), '10:20'), 'AWS 비용 관리 체크리스트.pdf', 640000);
    fl('file', 'RDS 연결 오류 해결 노트.pdf', 4, at(ago(3), '09:20'), 'RDS 연결 오류 해결 노트.pdf', 2100000);
    fl('link', '서버리스 공식 문서 모음', 5, at(ago(4), '19:19'), null, 0, 'https://docs.aws.amazon.com/lambda/latest/dg/welcome.html', 'Lambda 공식 문서 입구예요.');
    cm('file', d.files[0].id, 2, '@김민서 8쪽에 실행 역할 설정도 정리했어요. 실습 전에 같이 확인해 주세요!', at(T, '10:15'));

    // 체크리스트: 개인(민서) + 공용
    ['Lambda 함수와 실행 역할 복습', 'API Gateway 연결 및 테스트', 'DynamoDB 데이터 모델링 예습'].forEach((t, i) => d.checklist.push({ id: nid(), studyId: 1, userId: 1, title: t, memo: '', done: false, doneAt: null, order: i + 1, createdAt: at(ago(2), '10:00') }));
    d.checklist.push({ id: nid(), studyId: 1, userId: 1, title: 'AWS 비용 알림 설정', memo: '예산 5달러', done: true, doneAt: T, order: 4, createdAt: at(ago(2), '10:00') });
    ['AWS 기초와 클라우드 이해', 'IAM · 권한 설계', 'EC2 서버 배포', 'S3 정적 웹 호스팅', 'VPC 네트워크', 'RDS 연결 실습', 'Lambda 함수와 실행 역할', 'API Gateway 연결 및 테스트', 'DynamoDB 데이터 모델링', '팀 프로젝트 배포와 공유'].forEach((t, i) => {
      const id = nid(); d.shared.push({ id, studyId: 1, title: t, memo: '', due: i < 6 ? ago(40 - i * 6) : addDays(T, (i - 6) * 7 + 1), createdAt: at(ago(60), '10:00'), order: i + 1 });
      for (let u = 1; u <= 6; u++) { const doneRate = i < 6 ? (u === 6 ? 4 : 6) : i === 6 ? (u % 2 ? 1 : 0) : 0; if (i < 6 ? (u <= doneRate || (i < 4)) : u <= doneRate && i === 6) d.sharedChecks.push({ itemId: id, userId: u, doneAt: ago(10) }); }
    });

    // 공부 기록
    for (let n = 0; n < 7; n++) for (let u = 1; u <= 6; u++) { if (u === 6 && n < 5) continue; if ((n + u) % 3 === 0 && n > 0) continue; d.logs.push({ id: nid(), studyId: 1, userId: u, date: ago(n), seconds: 1800 + ((n * 7 + u * 13) % 5) * 900, startedAt: at(ago(n), '20:00') }); }

    d.notifications.push({ id: nid(), userId: 1, studyId: 1, type: 'join_request', message: '정하늘님이 스터디 가입을 요청했어요.', link: '', read: false, createdAt: at(ago(1), '21:10') });
    return d;
  }

  /* ---------- 업로드한 파일(IndexedDB) ---------- */
  let idb = null; const memBlobs = {};
  function openDB() { return new Promise(res => { try { const r = indexedDB.open('grove-blobs', 1); r.onupgradeneeded = () => r.result.createObjectStore('b'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }); }
  async function putBlob(url, blob) {
    const key = String(url).replace(/^mock:\/\/upload\//, ''); memBlobs[key] = blob;
    idb = idb || await openDB(); if (!idb) return;
    return new Promise(r => { const tx = idb.transaction('b', 'readwrite'); tx.objectStore('b').put(blob, key); tx.oncomplete = () => r(); tx.onerror = () => r(); });
  }
  async function getBlob(url) {
    const key = String(url).replace(/^mock:\/\/(upload|blob)\//, '');
    if (key.startsWith('seed/')) return new Blob(['그로브 샘플 파일이에요.\n' + key.slice(5) + '\n(실제 파일은 직접 올린 것만 내려받을 수 있어요.)'], { type: 'text/plain' });
    if (memBlobs[key]) return memBlobs[key];
    idb = idb || await openDB(); if (!idb) return null;
    return new Promise(r => { const q = idb.transaction('b').objectStore('b').get(key); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); });
  }

  /* ---------- 라우터 ---------- */
  const R = [];
  function route(m, p, h) { R.push({ m, h, names: [...p.matchAll(/:([a-zA-Z]+)/g)].map(x => x[1]), re: new RegExp('^' + p.replace(/:([a-zA-Z]+)/g, '([^/]+)') + '$') }); }

  /* ---------- 권한 도우미 (진짜 서버에서는 미들웨어로 만들어요) ---------- */
  const need = c => { if (!c.user) throw E(401, 'UNAUTHENTICATED', '로그인이 필요해요.'); return c.user; };
  const byId = (arr, id) => arr.find(x => x.id == id);
  const getStudy = sid => byId(db.studies, sid) || (() => { throw E(404, 'NOT_FOUND', '스터디를 찾을 수 없어요.'); })();
  function member(c, sid) { need(c); getStudy(sid); const m = db.members.find(x => x.studyId == sid && x.userId == c.user.id); if (!m) throw E(403, 'NOT_MEMBER', '이 스터디의 승인된 구성원만 이용할 수 있어요.'); return m; }
  function leader(c, sid) { const m = member(c, sid); if (m.role !== 'leader') throw E(403, 'NOT_LEADER', '스터디장만 할 수 있어요.'); return m; }
  const own = u => ({ id: u.id, email: u.email, name: u.name, bio: u.bio });
  const uname = id => (byId(db.users, id) || { name: '(탈퇴한 사용자)' }).name;
  const members = sid => db.members.filter(m => m.studyId == sid);
  const leadCount = uid => db.studies.filter(s => s.leaderId == uid).length;
  const str = (v, max, label, req = true) => { v = (v == null ? '' : String(v)).trim(); if (req && !v) throw E(422, 'VALIDATION', label + '을(를) 입력해 주세요.'); if (v.length > max) throw E(422, 'VALIDATION', `${label}은(는) ${max}자 이하로 입력해 주세요.`); return v; };
  const dateStr = (v, label) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) throw E(422, 'VALIDATION', label + ' 형식이 올바르지 않아요.'); return v; };
  const timeStr = (v, label) => { if (!/^\d{2}:\d{2}$/.test(v || '')) throw E(422, 'VALIDATION', label + ' 형식이 올바르지 않아요.'); return v; };
  const notify = (userId, studyId, type, message, link) => db.notifications.push({ id: ++db.seq, userId, studyId, type, message, link: link || '', read: false, createdAt: nowISO() });
  const isClosed = a => new Date(a.dueAt) <= new Date();
  function studyView(s, uid) {
    const m = db.members.find(x => x.studyId == s.id && x.userId == uid);
    return { id: s.id, code: s.code, name: s.name, description: s.description, maxMembers: s.maxMembers, memberCount: members(s.id).length, leaderId: s.leaderId, leaderName: uname(s.leaderId), role: m ? m.role : null };
  }

  /* ---------- 출석·배지 계산 ---------- */
  const STAGES = [[0, '씨앗'], [5, '새싹'], [20, '자라는 새싹'], [30, '피어나는 꽃'], [60, '만개한 꽃'], [70, '빛나는 꽃']];
  function badgeOf(p) {
    let i = 0; STAGES.forEach((s, k) => { if (p >= s[0]) i = k; });
    const nx = STAGES[i + 1];
    return { points: p, stage: i, stageName: STAGES[i][1], nextName: nx ? nx[1] : '더 환한 빛', remaining: nx ? nx[0] - p : 10 - ((p - 70) % 10) };
  }
  const evSort = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.startTime || '') < (b.startTime || '') ? -1 : (a.startTime || '') > (b.startTime || '') ? 1 : 0;
  const reqEv = e => e.attendanceRequired !== false; // 출석 체크하는 일정만 출석률·배지에 들어가요
  function stats(sid, uid) {
    const m = db.members.find(x => x.studyId == sid && x.userId == uid), T = today(), joined = ymd(new Date(m.joinedAt));
    let pts = 0, att = 0, total = 0, streak = 0, missRun = 0;
    db.events.filter(e => e.studyId == sid && reqEv(e) && e.date >= joined && e.date <= T).sort(evSort).forEach(e => {
      const a = db.attendance.some(x => x.eventId == e.id && x.userId == uid);
      if (e.date === T && !a) return; // 오늘 모임은 끝나기 전까지 결석으로 세지 않아요
      total++; if (a) { att++; pts++; streak++; missRun = 0; } else { pts = Math.max(0, pts - 1); streak = 0; missRun++; }
    });
    return { points: pts, attended: att, meetings: total, rate: total ? Math.round(att / total * 100) : null, streak, missRun, badge: badgeOf(pts) };
  }
  const sec = (sid, uid, from, to) => db.logs.filter(l => l.studyId == sid && l.userId == uid && l.date >= from && l.date <= to).reduce((a, l) => a + l.seconds, 0);

  /* ---------- 인증 ---------- */
  route('POST', '/auth/signup', c => {
    const b = c.b || {}; const email = str(b.email, 100, '이메일').toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) throw E(422, 'VALIDATION', '이메일 형식을 확인해 주세요.');
    if (!b.password || String(b.password).length < 8) throw E(422, 'VALIDATION', '비밀번호는 8자 이상이에요.');
    const name = str(b.name, 10, '이름'), bio = str(b.bio, 40, '한 줄 소개', false);
    if (db.users.some(u => u.email === email)) throw E(409, 'EMAIL_TAKEN', '이미 가입된 이메일이에요.');
    const u = { id: ++db.seq, email, name, bio, pw: String(b.password), createdAt: nowISO() }; db.users.push(u);
    return out({ token: 'mock.' + u.id, user: own(u) }, 201);
  });
  route('POST', '/auth/login', c => {
    const b = c.b || {}, u = db.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
    if (!u || u.pw !== String(b.password || '').trim()) throw E(401, 'INVALID_CREDENTIALS', '이메일 또는 비밀번호가 맞지 않아요.');
    return { token: 'mock.' + u.id, user: own(u) };
  });
  route('GET', '/me', c => own(need(c)));
  route('PATCH', '/me', c => { const u = need(c), b = c.b || {}; if (b.name !== undefined) u.name = str(b.name, 10, '이름'); if (b.bio !== undefined) u.bio = str(b.bio, 40, '한 줄 소개', false); return own(u); });
  route('GET', '/me/studies', c => { const u = need(c); return db.members.filter(m => m.userId == u.id).map(m => studyView(byId(db.studies, m.studyId), u.id)); });

  /* ---------- 스터디 ---------- */
  route('POST', '/studies', c => {
    const u = need(c), b = c.b || {};
    const name = str(b.name, 20, '스터디 이름'), description = str(b.description, 200, '소개글', false), max = Math.floor(Number(b.maxMembers || MAX_MEMBERS));
    if (!(max >= 2 && max <= MAX_MEMBERS)) throw E(422, 'VALIDATION', `최대 인원은 2~${MAX_MEMBERS}명으로 입력해 주세요.`);
    if (leadCount(u.id) >= MAX_LEAD) throw E(403, 'STUDY_LIMIT', `스터디는 한 계정당 최대 ${MAX_LEAD}개까지 개설할 수 있어요.`);
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let code; do { code = Array.from({ length: 6 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (db.studies.some(s => s.code === code));
    const s = { id: ++db.seq, code, name, description, maxMembers: max, leaderId: u.id, createdBy: u.id, createdAt: nowISO() };
    db.studies.push(s); db.members.push({ studyId: s.id, userId: u.id, role: 'leader', joinedAt: nowISO() });
    return out(studyView(s, u.id), 201);
  });
  route('POST', '/studies/enter', c => {
    const u = need(c), code = String((c.b || {}).code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) throw E(422, 'VALIDATION', '스터디 코드는 6자리예요.');
    const s = db.studies.find(x => x.code === code); if (!s) throw E(404, 'STUDY_NOT_FOUND', '스터디 코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.');
    const m = db.members.find(x => x.studyId == s.id && x.userId == u.id);
    if (m) return { status: 'member', role: m.role, study: studyView(s, u.id) };
    if (db.requests.some(r => r.studyId == s.id && r.userId == u.id)) return { status: 'pending', study: { id: s.id, name: s.name } };
    if (members(s.id).length >= s.maxMembers) throw E(409, 'STUDY_FULL', '스터디 정원이 가득 찼어요.');
    db.requests.push({ studyId: s.id, userId: u.id, requestedAt: nowISO() });
    notify(s.leaderId, s.id, 'join_request', `${u.name}님이 스터디 가입을 요청했어요.`, '');
    return { status: 'requested', study: { id: s.id, name: s.name } };
  });
  route('GET', '/studies/:sid', c => { member(c, c.p.sid); return studyView(getStudy(c.p.sid), c.user.id); });
  route('GET', '/studies/:sid/members', c => {
    member(c, c.p.sid);
    return members(c.p.sid).map(m => { const u = byId(db.users, m.userId), st = stats(c.p.sid, u.id); return { userId: u.id, name: u.name, bio: u.bio, role: m.role, joinedAt: m.joinedAt, attendanceRate: st.rate, attended: st.attended, meetings: st.meetings, streak: st.streak, badge: st.badge }; })
      .sort((a, b) => (a.role === 'leader' ? -1 : 0) - (b.role === 'leader' ? -1 : 0));
  });
  route('GET', '/studies/:sid/join-requests', c => { leader(c, c.p.sid); return db.requests.filter(r => r.studyId == c.p.sid).map(r => { const u = byId(db.users, r.userId); return { userId: u.id, name: u.name, email: u.email, bio: u.bio, requestedAt: r.requestedAt }; }); });
  route('POST', '/studies/:sid/join-requests/:uid/approve', c => {
    leader(c, c.p.sid); const s = getStudy(c.p.sid), i = db.requests.findIndex(r => r.studyId == s.id && r.userId == c.p.uid);
    if (i < 0) throw E(404, 'NOT_FOUND', '가입 요청을 찾을 수 없어요.');
    if (members(s.id).length >= s.maxMembers) throw E(409, 'STUDY_FULL', '정원이 가득 차서 승인할 수 없어요.');
    const uid = db.requests[i].userId; db.requests.splice(i, 1); db.members.push({ studyId: s.id, userId: uid, role: 'member', joinedAt: nowISO() });
    notify(uid, s.id, 'approved', `'${s.name}' 스터디 가입이 승인됐어요. 이제 코드로 입장할 수 있어요.`, '');
    return { ok: true };
  });
  route('POST', '/studies/:sid/join-requests/:uid/reject', c => {
    leader(c, c.p.sid); const s = getStudy(c.p.sid), i = db.requests.findIndex(r => r.studyId == s.id && r.userId == c.p.uid);
    if (i < 0) throw E(404, 'NOT_FOUND', '가입 요청을 찾을 수 없어요.');
    const uid = db.requests[i].userId; db.requests.splice(i, 1); notify(uid, s.id, 'rejected', `'${s.name}' 스터디 가입 요청이 거절됐어요.`, ''); return { ok: true };
  });
  route('POST', '/studies/:sid/transfer-leader', c => {
    leader(c, c.p.sid); const s = getStudy(c.p.sid), uid = Number((c.b || {}).userId);
    const m = db.members.find(x => x.studyId == s.id && x.userId == uid); if (!m || uid == c.user.id) throw E(422, 'VALIDATION', '양도할 스터디원을 다시 선택해 주세요.');
    if (leadCount(uid) >= MAX_LEAD) throw E(403, 'STUDY_LIMIT', '이 스터디원은 이미 스터디장인 스터디가 3개라 양도할 수 없어요.');
    db.members.find(x => x.studyId == s.id && x.userId == c.user.id).role = 'member'; m.role = 'leader'; s.leaderId = uid;
    notify(uid, s.id, 'transfer', `'${s.name}' 스터디의 스터디장이 되었어요.`, ''); return { ok: true };
  });

  /* ---------- 퇴출 · 탈퇴 · 스터디 삭제 ---------- */
  function removeMember(sid, uid) {
    db.members = db.members.filter(x => !(x.studyId == sid && x.userId == uid));
    const items = db.shared.filter(i => i.studyId == sid).map(i => i.id);
    db.sharedChecks = db.sharedChecks.filter(x => !(x.userId == uid && items.includes(x.itemId)));
    db.checklist = db.checklist.filter(i => !(i.studyId == sid && i.userId == uid)); // 개인 체크리스트는 본인 것이라 함께 삭제
    db.requests = db.requests.filter(r => !(r.studyId == sid && r.userId == uid));
  }
  route('DELETE', '/studies/:sid/members/:uid', c => {
    leader(c, c.p.sid); const s = getStudy(c.p.sid), uid = Number(c.p.uid);
    if (uid === c.user.id) throw E(422, 'VALIDATION', '나 자신은 퇴출할 수 없어요. 스터디장을 양도하거나 스터디를 삭제해 주세요.');
    if (!db.members.some(x => x.studyId == s.id && x.userId == uid)) throw E(404, 'NOT_FOUND', '스터디원을 찾을 수 없어요.');
    removeMember(s.id, uid); notify(uid, null, 'kicked', `'${s.name}' 스터디에서 퇴출되었어요.`, ''); return { ok: true };
  });
  route('POST', '/studies/:sid/leave', c => {
    const me = member(c, c.p.sid), s = getStudy(c.p.sid);
    if (me.role === 'leader') throw E(409, 'LEADER_CANNOT_LEAVE', '스터디장은 탈퇴할 수 없어요. 먼저 스터디장을 양도하거나 스터디를 삭제해 주세요.');
    removeMember(s.id, c.user.id); notify(s.leaderId, s.id, 'left', `${c.user.name}님이 스터디를 탈퇴했어요.`, ''); return { ok: true };
  });
  route('DELETE', '/studies/:sid', c => {
    leader(c, c.p.sid); const s = getStudy(c.p.sid), sid = s.id, ids = members(sid).map(m => m.userId).filter(u => u !== c.user.id);
    const evs = db.events.filter(e => e.studyId == sid).map(e => e.id), asg = db.assignments.filter(a => a.studyId == sid).map(a => a.id), shr = db.shared.filter(i => i.studyId == sid).map(i => i.id);
    db.attendance = db.attendance.filter(a => !evs.includes(a.eventId)); db.submissions = db.submissions.filter(x => !asg.includes(x.assignmentId)); db.sharedChecks = db.sharedChecks.filter(x => !shr.includes(x.itemId));
    ['events', 'memos', 'notices', 'checklist', 'shared', 'assignments', 'files', 'comments', 'logs', 'requests', 'members', 'notifications'].forEach(k => { db[k] = db[k].filter(x => x.studyId != sid); });
    db.studies = db.studies.filter(x => x.id != sid);
    ids.forEach(u => notify(u, null, 'study_deleted', `'${s.name}' 스터디가 삭제되었어요.`, ''));
    return { ok: true };
  });

  /* ---------- 일정·출석·메모 ---------- */
  const evView = (e, uid) => { const mc = members(e.studyId).length, ac = db.attendance.filter(a => a.eventId == e.id).length; return { id: e.id, title: e.title, date: e.date, startTime: e.startTime, endTime: e.endTime, place: e.place, description: e.description, attendanceRequired: reqEv(e), myAttended: db.attendance.some(a => a.eventId == e.id && a.userId == uid), attendedCount: ac, memberCount: mc }; };
  const evBody = b => ({ title: str(b.title, 40, '일정 제목'), date: dateStr(b.date, '날짜'), startTime: b.startTime ? timeStr(b.startTime, '시작 시간') : null, endTime: b.endTime ? timeStr(b.endTime, '종료 시간') : null, place: str(b.place, 80, '장소', false), description: str(b.description, 300, '설명', false), attendanceRequired: b.attendanceRequired == null || b.attendanceRequired === '' ? true : b.attendanceRequired === true || b.attendanceRequired === 'true' || b.attendanceRequired === 1 });
  route('GET', '/studies/:sid/events', c => { member(c, c.p.sid); const mo = c.q.month || today().slice(0, 7); return db.events.filter(e => e.studyId == c.p.sid && e.date.startsWith(mo)).sort(evSort).map(e => evView(e, c.user.id)); });
  route('POST', '/studies/:sid/events', c => { leader(c, c.p.sid); const e = Object.assign({ id: ++db.seq, studyId: Number(c.p.sid) }, evBody(c.b || {})); db.events.push(e); return out(evView(e, c.user.id), 201); });
  route('PATCH', '/studies/:sid/events/:eid', c => { leader(c, c.p.sid); const e = byId(db.events, c.p.eid); if (!e || e.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '일정을 찾을 수 없어요.'); Object.assign(e, evBody(Object.assign({}, e, c.b || {}))); return evView(e, c.user.id); });
  route('DELETE', '/studies/:sid/events/:eid', c => { leader(c, c.p.sid); const i = db.events.findIndex(e => e.id == c.p.eid && e.studyId == c.p.sid); if (i < 0) throw E(404, 'NOT_FOUND', '일정을 찾을 수 없어요.'); db.events.splice(i, 1); db.attendance = db.attendance.filter(a => a.eventId != c.p.eid); return { ok: true }; });
  route('POST', '/studies/:sid/events/:eid/attendance', c => {
    member(c, c.p.sid); const e = byId(db.events, c.p.eid); if (!e || e.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '일정을 찾을 수 없어요.');
    if (!reqEv(e)) throw E(409, 'NO_ATTENDANCE', '출석 체크가 없는 일정이에요.');
    if (e.date !== today()) throw E(409, 'NOT_EVENT_DAY', '출석은 모임이 있는 날에만 할 수 있어요.');
    if (e.startTime && !db.attendance.some(a => a.eventId == e.id && a.userId == c.user.id)) { const n = new Date(), m = n.getHours() * 60 + n.getMinutes(), st = +e.startTime.slice(0, 2) * 60 + +e.startTime.slice(3, 5); if (Math.abs(m - st) > 5) throw E(409, 'NOT_CHECKIN_TIME', '출석은 모임 시작 시간 전후 5분에만 할 수 있어요.'); }
    if (!db.attendance.some(a => a.eventId == e.id && a.userId == c.user.id)) db.attendance.push({ eventId: e.id, userId: c.user.id, at: nowISO() });
    return stats(c.p.sid, c.user.id);
  });
  route('GET', '/studies/:sid/events/:eid/attendance', c => {
    leader(c, c.p.sid); const e = byId(db.events, c.p.eid); if (!e || e.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '일정을 찾을 수 없어요.');
    return members(c.p.sid).map(m => { const a = db.attendance.find(x => x.eventId == e.id && x.userId == m.userId); return { userId: m.userId, name: uname(m.userId), attended: !!a, at: a ? a.at : null }; });
  });
  const memoView = m => ({ id: m.id, date: m.date, userId: m.userId, userName: uname(m.userId), content: m.content, createdAt: m.createdAt, edited: m.updatedAt !== m.createdAt });
  route('GET', '/studies/:sid/memos', c => { member(c, c.p.sid); const mo = c.q.month || today().slice(0, 7); return db.memos.filter(m => m.studyId == c.p.sid && m.userId == c.user.id && m.date.startsWith(mo)).sort((a, b) => a.createdAt < b.createdAt ? -1 : 1).map(memoView); });
  route('POST', '/studies/:sid/memos', c => { member(c, c.p.sid); const b = c.b || {}; const m = { id: ++db.seq, studyId: Number(c.p.sid), date: dateStr(b.date, '날짜'), userId: c.user.id, content: str(b.content, 500, '메모'), createdAt: nowISO(), updatedAt: '' }; m.updatedAt = m.createdAt; db.memos.push(m); return out(memoView(m), 201); });
  route('PATCH', '/studies/:sid/memos/:mid', c => { member(c, c.p.sid); const m = byId(db.memos, c.p.mid); if (!m || m.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '메모를 찾을 수 없어요.'); if (m.userId != c.user.id) throw E(403, 'FORBIDDEN', '내가 쓴 메모만 수정할 수 있어요.'); m.content = str((c.b || {}).content, 500, '메모'); m.updatedAt = nowISO() + 'e'; return memoView(m); });
  route('DELETE', '/studies/:sid/memos/:mid', c => { const me = member(c, c.p.sid); const i = db.memos.findIndex(m => m.id == c.p.mid && m.studyId == c.p.sid); if (i < 0) throw E(404, 'NOT_FOUND', '메모를 찾을 수 없어요.'); if (db.memos[i].userId != c.user.id) throw E(403, 'FORBIDDEN', '내가 쓴 메모만 삭제할 수 있어요.'); db.memos.splice(i, 1); return { ok: true }; });

  /* ---------- 공지 ---------- */
  const noticeView = n => ({ id: n.id, title: n.title, content: n.content, category: n.category, pinned: n.pinned, authorName: uname(n.authorId), createdAt: n.createdAt, edited: n.updatedAt !== n.createdAt });
  const noticeBody = b => { const cat = b.category || '안내'; if (!['중요', '안내'].includes(cat)) throw E(422, 'VALIDATION', '공지 종류는 중요 또는 안내예요.'); return { title: str(b.title, 60, '공지 제목'), content: str(b.content, 3000, '공지 내용', false), category: cat }; };
  route('GET', '/studies/:sid/notices', c => { member(c, c.p.sid); return db.notices.filter(n => n.studyId == c.p.sid).sort((a, b) => (b.pinned - a.pinned) || (a.createdAt < b.createdAt ? 1 : -1)).map(noticeView); });
  route('POST', '/studies/:sid/notices', c => { leader(c, c.p.sid); const n = Object.assign({ id: ++db.seq, studyId: Number(c.p.sid), pinned: !!(c.b || {}).pinned, authorId: c.user.id, createdAt: nowISO(), updatedAt: '' }, noticeBody(c.b || {})); n.updatedAt = n.createdAt; db.notices.push(n); return out(noticeView(n), 201); });
  route('PATCH', '/studies/:sid/notices/:nid', c => { leader(c, c.p.sid); const n = byId(db.notices, c.p.nid); if (!n || n.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '공지를 찾을 수 없어요.'); const b = c.b || {}; if (b.pinned !== undefined && Object.keys(b).length === 1) { n.pinned = !!b.pinned; return noticeView(n); } Object.assign(n, noticeBody(Object.assign({}, n, b))); if (b.pinned !== undefined) n.pinned = !!b.pinned; n.updatedAt = nowISO() + 'e'; return noticeView(n); });
  route('DELETE', '/studies/:sid/notices/:nid', c => { leader(c, c.p.sid); const i = db.notices.findIndex(n => n.id == c.p.nid && n.studyId == c.p.sid); if (i < 0) throw E(404, 'NOT_FOUND', '공지를 찾을 수 없어요.'); db.notices.splice(i, 1); return { ok: true }; });

  /* ---------- 체크리스트 (개인 + 공용) ---------- */
  route('GET', '/studies/:sid/checklist', c => {
    const me = member(c, c.p.sid), T = today(), total = members(c.p.sid).length;
    const personal = db.checklist.filter(i => i.studyId == c.p.sid && i.userId == c.user.id && (!i.done || i.doneAt === T)).sort((a, b) => a.order - b.order).map(i => ({ id: i.id, title: i.title, memo: i.memo, done: i.done, doneAt: i.doneAt, order: i.order }));
    const shared = db.shared.filter(i => i.studyId == c.p.sid).sort((a, b) => a.order - b.order).map(i => { const ch = db.sharedChecks.filter(x => x.itemId == i.id); const r = { id: i.id, title: i.title, memo: i.memo, due: i.due, done: ch.some(x => x.userId == c.user.id), doneCount: ch.length, total }; if (me.role === 'leader') r.doneBy = ch.map(x => uname(x.userId)); return r; });
    return { personal, shared };
  });
  const cl = (c, id) => { member(c, c.p.sid); const i = byId(db.checklist, id); if (!i || i.studyId != c.p.sid || i.userId != c.user.id) throw E(404, 'NOT_FOUND', '항목을 찾을 수 없어요.'); return i; };
  route('POST', '/studies/:sid/checklist/personal', c => { member(c, c.p.sid); const b = c.b || {}; const mx = Math.max(0, ...db.checklist.filter(i => i.studyId == c.p.sid && i.userId == c.user.id).map(i => i.order)); const i = { id: ++db.seq, studyId: Number(c.p.sid), userId: c.user.id, title: str(b.title, 60, '학습 주제'), memo: str(b.memo, 300, '메모', false), done: false, doneAt: null, order: mx + 1, createdAt: nowISO() }; db.checklist.push(i); return out({ id: i.id, title: i.title, memo: i.memo, done: false, doneAt: null, order: i.order }, 201); });
  route('PUT', '/studies/:sid/checklist/personal/order', c => { member(c, c.p.sid); const ids = (c.b || {}).ids; if (!Array.isArray(ids)) throw E(422, 'VALIDATION', 'ids 배열이 필요해요.'); ids.forEach((id, k) => { const i = byId(db.checklist, id); if (i && i.studyId == c.p.sid && i.userId == c.user.id) i.order = k + 1; }); return { ok: true }; });
  route('PATCH', '/studies/:sid/checklist/personal/:id', c => { const i = cl(c, c.p.id), b = c.b || {}; if (b.title !== undefined) i.title = str(b.title, 60, '학습 주제'); if (b.memo !== undefined) i.memo = str(b.memo, 300, '메모', false); if (b.done !== undefined) { i.done = !!b.done; i.doneAt = i.done ? today() : null; } return { id: i.id, title: i.title, memo: i.memo, done: i.done, doneAt: i.doneAt, order: i.order }; });
  route('DELETE', '/studies/:sid/checklist/personal/:id', c => { const i = cl(c, c.p.id); db.checklist.splice(db.checklist.indexOf(i), 1); return { ok: true }; });
  route('POST', '/studies/:sid/checklist/shared', c => { leader(c, c.p.sid); const b = c.b || {}; const mx = Math.max(0, ...db.shared.filter(i => i.studyId == c.p.sid).map(i => i.order)); const i = { id: ++db.seq, studyId: Number(c.p.sid), title: str(b.title, 60, '학습 주제'), memo: str(b.memo, 300, '메모', false), due: b.due ? dateStr(b.due, '목표일') : null, createdAt: nowISO(), order: mx + 1 }; db.shared.push(i); return out({ id: i.id, title: i.title }, 201); });
  route('PATCH', '/studies/:sid/checklist/shared/:id', c => { leader(c, c.p.sid); const i = byId(db.shared, c.p.id); if (!i || i.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '항목을 찾을 수 없어요.'); const b = c.b || {}; if (b.title !== undefined) i.title = str(b.title, 60, '학습 주제'); if (b.memo !== undefined) i.memo = str(b.memo, 300, '메모', false); if (b.due !== undefined) i.due = b.due ? dateStr(b.due, '목표일') : null; return { id: i.id, title: i.title }; });
  route('DELETE', '/studies/:sid/checklist/shared/:id', c => { leader(c, c.p.sid); const i = byId(db.shared, c.p.id); if (!i || i.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '항목을 찾을 수 없어요.'); db.shared.splice(db.shared.indexOf(i), 1); db.sharedChecks = db.sharedChecks.filter(x => x.itemId != i.id); return { ok: true }; });
  route('PUT', '/studies/:sid/checklist/shared/:id/check', c => { member(c, c.p.sid); const i = byId(db.shared, c.p.id); if (!i || i.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '항목을 찾을 수 없어요.'); const on = !!(c.b || {}).done; db.sharedChecks = db.sharedChecks.filter(x => !(x.itemId == i.id && x.userId == c.user.id)); if (on) db.sharedChecks.push({ itemId: i.id, userId: c.user.id, doneAt: today() }); return { done: on }; });

  /* ---------- 과제 (블라인드 제출 · 수정본 이력) ---------- */
  const subView = s => ({ id: s.id, version: s.version, kind: s.kind, late: s.late, fileName: s.fileName, fileSize: s.fileSize, note: s.note, createdAt: s.createdAt });
  const asgView = (a, uid) => { const subs = db.submissions.filter(s => s.assignmentId == a.id); return { id: a.id, title: a.title, description: a.description, cautions: a.cautions, dueAt: a.dueAt, closed: isClosed(a), createdAt: a.createdAt, mySubmitted: subs.some(s => s.userId == uid), myVersions: subs.filter(s => s.userId == uid).length, submittedCount: new Set(subs.map(s => s.userId)).size, total: members(a.studyId).length }; };
  const asgBody = b => { const due = (b.dueAt || '').trim(); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(due) || isNaN(new Date(due))) throw E(422, 'VALIDATION', '마감 일시 형식이 올바르지 않아요. 예: 2026-12-01T23:59:00+09:00'); return { title: str(b.title, 60, '과제 제목'), description: str(b.description, 3000, '설명', false), cautions: str(b.cautions, 1000, '주의사항', false), dueAt: due }; };
  const getAsg = c => { const a = byId(db.assignments, c.p.aid); if (!a || a.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '과제를 찾을 수 없어요.'); return a; };
  route('GET', '/studies/:sid/assignments', c => { member(c, c.p.sid); return db.assignments.filter(a => a.studyId == c.p.sid).sort((a, b) => a.dueAt < b.dueAt ? 1 : -1).map(a => asgView(a, c.user.id)); });
  route('POST', '/studies/:sid/assignments', c => { leader(c, c.p.sid); const s = getStudy(c.p.sid); const a = Object.assign({ id: ++db.seq, studyId: s.id, createdAt: nowISO(), authorId: c.user.id }, asgBody(c.b || {})); db.assignments.push(a); members(s.id).forEach(m => { if (m.userId != c.user.id) notify(m.userId, s.id, 'assignment', `새 과제가 등록됐어요: ${a.title}`, '#tasks'); }); return out(asgView(a, c.user.id), 201); });
  route('PATCH', '/studies/:sid/assignments/:aid', c => { leader(c, c.p.sid); const a = getAsg(c); Object.assign(a, asgBody(Object.assign({}, a, c.b || {}))); return asgView(a, c.user.id); });
  route('DELETE', '/studies/:sid/assignments/:aid', c => { leader(c, c.p.sid); const a = getAsg(c); db.assignments.splice(db.assignments.indexOf(a), 1); const ids = db.submissions.filter(s => s.assignmentId == a.id).map(s => s.id); db.submissions = db.submissions.filter(s => s.assignmentId != a.id); db.comments = db.comments.filter(x => !(x.targetType === 'assignment' && x.targetId == a.id) && !(x.targetType === 'submission' && ids.includes(x.targetId))); return { ok: true }; });
  route('GET', '/studies/:sid/assignments/:aid', c => {
    const me = member(c, c.p.sid), a = getAsg(c), closed = isClosed(a), subs = db.submissions.filter(s => s.assignmentId == a.id);
    const mine = subs.filter(s => s.userId == c.user.id).sort((x, y) => y.version - x.version).map(subView);
    const status = members(a.studyId).map(m => { const ms = subs.filter(s => s.userId == m.userId).sort((x, y) => y.version - x.version); return { userId: m.userId, name: uname(m.userId), submitted: ms.length > 0, versions: ms.length, latestAt: ms[0] ? ms[0].createdAt : null }; });
    const res = { assignment: asgView(a, c.user.id), mine, submittedCount: status.filter(x => x.submitted).length, total: status.length, submissions: [] };
    if (me.role === 'leader') res.status = status; // 스터디장은 '누가 냈는지'만 볼 수 있어요 (내용은 마감 후)
    if (closed) res.submissions = status.filter(x => x.submitted).map(x => { const ms = subs.filter(s => s.userId == x.userId).sort((p, q) => q.version - p.version); return { userId: x.userId, name: x.name, latest: Object.assign(subView(ms[0]), { id: ms[0].id }), versions: ms.map(subView), commentCount: db.comments.filter(cm => cm.targetType === 'submission' && ms.some(s => s.id == cm.targetId)).length }; });
    return res;
  });
  route('POST', '/studies/:sid/assignments/:aid/submissions', c => {
    member(c, c.p.sid); const a = getAsg(c), b = c.b || {}, note = str(b.note, 500, '메모', false);
    if (!b.fileKey && !note) throw E(422, 'VALIDATION', '파일이나 메모 중 하나는 있어야 해요.');
    const prev = db.submissions.filter(s => s.assignmentId == a.id && s.userId == c.user.id), closed = isClosed(a);
    const s = { id: ++db.seq, assignmentId: a.id, userId: c.user.id, version: prev.length ? Math.max(...prev.map(x => x.version)) + 1 : 1, kind: !closed ? 'draft' : prev.length ? 'revision' : 'late', late: closed && !prev.length, fileKey: b.fileKey || null, fileName: b.fileName || null, fileSize: Number(b.fileSize) || 0, note, createdAt: nowISO() };
    db.submissions.push(s); return out(subView(s), 201);
  });
  const getSub = c => { const s = byId(db.submissions, c.p.id); if (!s) throw E(404, 'NOT_FOUND', '제출물을 찾을 수 없어요.'); const a = byId(db.assignments, s.assignmentId); if (!a || a.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '제출물을 찾을 수 없어요.'); return [s, a]; };
  route('DELETE', '/studies/:sid/submissions/:id', c => { member(c, c.p.sid); const [s, a] = getSub(c); if (s.userId != c.user.id) throw E(403, 'FORBIDDEN', '내 제출물만 삭제할 수 있어요.'); if (isClosed(a)) throw E(409, 'CLOSED', '마감 후에는 제출물을 삭제할 수 없어요.'); db.submissions.splice(db.submissions.indexOf(s), 1); return { ok: true }; });
  route('GET', '/studies/:sid/submissions/:id/download-url', c => { member(c, c.p.sid); const [s, a] = getSub(c); if (s.userId != c.user.id && !isClosed(a)) throw E(403, 'BLIND_PERIOD', '마감 전에는 다른 사람의 제출물을 볼 수 없어요.'); if (!s.fileKey) throw E(404, 'NOT_FOUND', '파일이 없는 제출물이에요.'); return { url: 'mock://blob/' + s.fileKey, fileName: s.fileName, expiresIn: 300 }; });

  /* ---------- 자료실 ---------- */
  const fileLabel = f => f.type === 'link' ? '링크' : ((f.fileName || '').match(/\.([a-z0-9]{1,4})$/i) || [0, '파일'])[1].toUpperCase();
  const fileView = f => ({ id: f.id, type: f.type, label: fileLabel(f), title: f.title, fileName: f.fileName, size: f.size, url: f.url, description: f.description, userId: f.userId, userName: uname(f.userId), createdAt: f.createdAt, commentCount: db.comments.filter(x => x.targetType === 'file' && x.targetId == f.id).length });
  route('GET', '/studies/:sid/files', c => { member(c, c.p.sid); const q = (c.q.q || '').toLowerCase(), t = c.q.type || ''; return db.files.filter(f => f.studyId == c.p.sid && (!q || f.title.toLowerCase().includes(q)) && (!t || (t === 'link' ? f.type === 'link' : fileLabel(f).toLowerCase() === t.toLowerCase()))).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1).map(fileView); });
  route('POST', '/studies/:sid/files', c => {
    member(c, c.p.sid); const b = c.b || {}, type = b.type === 'link' ? 'link' : 'file';
    const f = { id: ++db.seq, studyId: Number(c.p.sid), userId: c.user.id, type, title: str(b.title, 80, '자료 이름'), fileKey: null, fileName: null, size: 0, url: null, description: str(b.description, 500, '설명', false), createdAt: nowISO() };
    if (type === 'link') { if (!/^https?:\/\/\S+$/.test(b.url || '')) throw E(422, 'VALIDATION', '링크는 http:// 또는 https:// 로 시작해야 해요.'); f.url = b.url; } else { if (!b.fileKey) throw E(422, 'VALIDATION', '업로드한 파일이 필요해요.'); f.fileKey = b.fileKey; f.fileName = str(b.fileName, 200, '파일 이름'); f.size = Number(b.size) || 0; }
    db.files.push(f); return out(fileView(f), 201);
  });
  const getFile = c => { const f = byId(db.files, c.p.fid); if (!f || f.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '자료를 찾을 수 없어요.'); return f; };
  route('PATCH', '/studies/:sid/files/:fid', c => { member(c, c.p.sid); const f = getFile(c), b = c.b || {}; if (f.userId != c.user.id) throw E(403, 'FORBIDDEN', '내가 올린 자료만 수정할 수 있어요.'); if (b.title !== undefined) f.title = str(b.title, 80, '자료 이름'); if (b.description !== undefined) f.description = str(b.description, 500, '설명', false); if (b.fileKey) { f.fileKey = b.fileKey; f.fileName = str(b.fileName, 200, '파일 이름'); f.size = Number(b.size) || 0; } if (b.url !== undefined && f.type === 'link') { if (!/^https?:\/\/\S+$/.test(b.url)) throw E(422, 'VALIDATION', '링크 형식을 확인해 주세요.'); f.url = b.url; } return fileView(f); });
  route('DELETE', '/studies/:sid/files/:fid', c => { const me = member(c, c.p.sid), f = getFile(c); if (f.userId != c.user.id && me.role !== 'leader') throw E(403, 'FORBIDDEN', '내가 올린 자료만 삭제할 수 있어요.'); db.files.splice(db.files.indexOf(f), 1); db.comments = db.comments.filter(x => !(x.targetType === 'file' && x.targetId == f.id)); return { ok: true }; });
  route('GET', '/studies/:sid/files/:fid/download-url', c => { member(c, c.p.sid); const f = getFile(c); if (f.type === 'link') return { url: f.url, fileName: null, expiresIn: 0 }; return { url: 'mock://blob/' + f.fileKey, fileName: f.fileName, expiresIn: 300 }; });

  /* ---------- 파일 업로드 준비 (진짜 서버: S3 presigned URL) ---------- */
  route('POST', '/studies/:sid/uploads/presign', c => {
    member(c, c.p.sid); const b = c.b || {}, size = Number(b.size) || 0, name = str(b.fileName, 200, '파일 이름');
    if (size > MAX_FILE) throw E(413, 'TOO_LARGE', '파일은 50MB 이하만 올릴 수 있어요.');
    const key = `studies/${c.p.sid}/${b.purpose === 'submission' ? 'submissions' : 'files'}/${c.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${name.replace(/[^\w.\-가-힣]/g, '_')}`;
    return { uploadUrl: 'mock://upload/' + key, fileKey: key, expiresIn: 300 };
  });

  /* ---------- 댓글 (자료·과제·제출물 피드백) ---------- */
  const cmView = (x, me) => ({ id: x.id, userId: x.userId, userName: uname(x.userId), content: x.content, createdAt: x.createdAt, edited: x.updatedAt !== x.createdAt, mine: x.userId == me });
  function cmTarget(c, type, id) {
    const sid = c.p.sid;
    if (type === 'file') { const f = byId(db.files, id); if (!f || f.studyId != sid) throw E(404, 'NOT_FOUND', '자료를 찾을 수 없어요.'); }
    else if (type === 'assignment') { const a = byId(db.assignments, id); if (!a || a.studyId != sid) throw E(404, 'NOT_FOUND', '과제를 찾을 수 없어요.'); }
    else if (type === 'submission') { const s = byId(db.submissions, id); const a = s && byId(db.assignments, s.assignmentId); if (!s || !a || a.studyId != sid) throw E(404, 'NOT_FOUND', '제출물을 찾을 수 없어요.'); if (!isClosed(a)) throw E(403, 'BLIND_PERIOD', '피드백 댓글은 마감 후에 남기고 볼 수 있어요.'); }
    else throw E(422, 'VALIDATION', 'targetType 은 file, assignment, submission 중 하나예요.');
  }
  // 댓글 @이름 언급 알림 (백엔드 utils/grove.js 의 notifyMentions 와 같은 규칙)
  // 알림을 누르면 그 댓글로 이동하는 주소 (백엔드 fileController 의 cmLink 와 같은 모양)
  const cmLink = x => { const aid = x.targetType === 'assignment' ? x.targetId : x.targetType === 'submission' ? (byId(db.submissions, x.targetId) || {}).assignmentId : 0; return `#${x.targetType === 'file' ? 'files' : 'tasks'}:${aid || 0}:${x.targetType}:${x.targetId}:${x.id}`; };
  function mentionNotify(c, content, prev, type, skip, link) {
    const ms = members(c.p.sid).map(m => ({ userId: m.userId, name: uname(m.userId) })), names = [...new Set(ms.map(m => m.name))].sort((a, b) => b.length - a.length);
    const find = t => { const hit = new Set(); for (let i = t.indexOf('@'); i !== -1; i = t.indexOf('@', i + 1)) { const n = names.find(x => t.slice(i + 1).startsWith(x)); if (n) hit.add(n); } return ms.filter(m => hit.has(m.name)).map(m => m.userId); };
    const before = find(prev || ''), flat = content.replace(/\s+/g, ' ').trim(), snip = flat.length > 40 ? flat.slice(0, 40) + '…' : flat;
    find(content).filter(u => u != c.user.id && !before.includes(u) && !(skip || []).includes(u)).forEach(u => notify(u, Number(c.p.sid), 'mention', `${c.user.name}님이 댓글에서 회원님을 언급했어요: "${snip}"`, link));
  }
  route('GET', '/studies/:sid/comments', c => { member(c, c.p.sid); cmTarget(c, c.q.targetType, c.q.targetId); return db.comments.filter(x => x.studyId == c.p.sid && x.targetType === c.q.targetType && x.targetId == c.q.targetId).sort((a, b) => a.createdAt < b.createdAt ? -1 : 1).map(x => cmView(x, c.user.id)); });
  route('POST', '/studies/:sid/comments', c => { member(c, c.p.sid); const b = c.b || {}; cmTarget(c, b.targetType, b.targetId); const x = { id: ++db.seq, studyId: Number(c.p.sid), targetType: b.targetType, targetId: Number(b.targetId), userId: c.user.id, content: str(b.content, 1000, '댓글'), createdAt: nowISO(), updatedAt: '' }; x.updatedAt = x.createdAt; db.comments.push(x);
    let fed = null; if (x.targetType === 'submission') { const s = byId(db.submissions, x.targetId); if (s.userId != c.user.id) { fed = s.userId; notify(s.userId, x.studyId, 'feedback', `${c.user.name}님이 내 제출물에 피드백을 남겼어요.`, cmLink(x)); } }
    mentionNotify(c, x.content, '', x.targetType, fed ? [fed] : [], cmLink(x));
    return out(cmView(x, c.user.id), 201); });
  route('PATCH', '/studies/:sid/comments/:id', c => { member(c, c.p.sid); const x = byId(db.comments, c.p.id); if (!x || x.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '댓글을 찾을 수 없어요.'); if (x.userId != c.user.id) throw E(403, 'FORBIDDEN', '내가 쓴 댓글만 수정할 수 있어요.'); const prev = x.content; x.content = str((c.b || {}).content, 1000, '댓글'); x.updatedAt = nowISO() + 'e'; mentionNotify(c, x.content, prev, x.targetType, [], cmLink(x)); return cmView(x, c.user.id); });
  route('DELETE', '/studies/:sid/comments/:id', c => { const me = member(c, c.p.sid); const x = byId(db.comments, c.p.id); if (!x || x.studyId != c.p.sid) throw E(404, 'NOT_FOUND', '댓글을 찾을 수 없어요.'); if (x.userId != c.user.id && me.role !== 'leader') throw E(403, 'FORBIDDEN', '내가 쓴 댓글만 삭제할 수 있어요.'); db.comments.splice(db.comments.indexOf(x), 1); return { ok: true }; });

  /* ---------- 학습 타이머 기록 ---------- */
  route('POST', '/studies/:sid/study-logs', c => { member(c, c.p.sid); const b = c.b || {}, s = Math.floor(Number(b.seconds)); if (!(s >= 1 && s <= 86400)) throw E(422, 'VALIDATION', '기록 시간은 1초~24시간이에요.'); db.logs.push({ id: ++db.seq, studyId: Number(c.p.sid), userId: c.user.id, date: today(), seconds: s, startedAt: b.startedAt || nowISO() }); return out({ ok: true }, 201); });
  route('GET', '/studies/:sid/study-logs/summary', c => { member(c, c.p.sid); const T = today(); return { todaySeconds: sec(c.p.sid, c.user.id, T, T), weekSeconds: sec(c.p.sid, c.user.id, monday(T), T), totalSeconds: sec(c.p.sid, c.user.id, '0000-01-01', '9999-12-31') }; });

  /* ---------- 대시보드 ---------- */
  function alertsOf(sid) {
    const T = today(), from = addDays(T, -13), res = [];
    members(sid).filter(m => m.role !== 'leader').forEach(m => {
      const reasons = [], st = stats(sid, m.userId);
      const evs = db.events.filter(e => e.studyId == sid && reqEv(e) && e.date >= from && e.date < T && e.date >= ymd(new Date(m.joinedAt)));
      if (evs.length >= 2) { const a = evs.filter(e => db.attendance.some(x => x.eventId == e.id && x.userId == m.userId)).length, r = Math.round(a / evs.length * 100); if (r < 50) reasons.push(`최근 2주 출석률 ${r}%`); }
      if (st.missRun >= 2) reasons.push(`연속 ${st.missRun}회 결석`);
      const miss = db.assignments.filter(a => a.studyId == sid && isClosed(a) && a.dueAt.slice(0, 10) >= from && !db.submissions.some(s => s.assignmentId == a.id && s.userId == m.userId)).length;
      if (miss) reasons.push(`과제 미제출 ${miss}건`);
      if (!sec(sid, m.userId, addDays(T, -6), T)) reasons.push('7일간 학습 기록 없음');
      if (reasons.length) res.push({ userId: m.userId, name: uname(m.userId), reasons, severity: reasons.length >= 2 ? 'high' : 'mid' });
    });
    return res.sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1));
  }
  const sharedProgress = sid => { const items = db.shared.filter(i => i.studyId == sid), n = members(sid).length; if (!items.length || !n) return { percent: 0, done: 0, total: items.length }; const d = db.sharedChecks.filter(x => items.some(i => i.id == x.itemId)).length; return { percent: Math.round(d / (items.length * n) * 100), done: d, total: items.length * n }; };
  route('GET', '/studies/:sid/dashboard', c => {
    const me = member(c, c.p.sid), sid = c.p.sid, T = today(), mon = monday(T);
    const week = db.events.filter(e => e.studyId == sid && e.date >= mon && e.date <= addDays(mon, 6)).sort(evSort).map(e => evView(e, c.user.id));
    const next = db.events.filter(e => e.studyId == sid && e.date >= T).sort(evSort).map(e => evView(e, c.user.id)).find(e => !(e.date === T && (e.myAttended || !e.attendanceRequired))) || null;
    const todayEvs = week.filter(e => e.date === T), todayEvent = todayEvs.find(e => e.attendanceRequired && !e.myAttended) || todayEvs[0] || null;
    const asg = db.assignments.filter(a => a.studyId == sid).sort((a, b) => a.dueAt < b.dueAt ? 1 : -1).map(a => asgView(a, c.user.id));
    const notices = db.notices.filter(n => n.studyId == sid).sort((a, b) => (b.pinned - a.pinned) || (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 3).map(noticeView);
    const st = stats(sid, c.user.id), sp = sharedProgress(sid);
    const res = { week: { start: mon, events: week }, nextEvent: next, todayEvent, me: { badge: st.badge, attendanceRate: st.rate, attended: st.attended, meetings: st.meetings, streak: st.streak }, group: sp, notices, assignments: asg.filter(a => !a.closed).concat(asg.filter(a => a.closed).slice(0, 1)).slice(0, 4), timer: { todaySeconds: sec(sid, c.user.id, T, T), totalSeconds: sec(sid, c.user.id, '0000-01-01', '9999-12-31') } };
    if (me.role === 'leader') res.leader = { pendingRequests: db.requests.filter(r => r.studyId == sid).length, alerts: alertsOf(sid).length };
    return res;
  });

  /* ---------- 주간 리포트 · 참여 저하 알림 · 알림함 ---------- */
  function weekOf(sid, uid, start) {
    const end = addDays(start, 6), T = today(), m = db.members.find(x => x.studyId == sid && x.userId == uid), joined = ymd(new Date(m.joinedAt));
    const evs = db.events.filter(e => e.studyId == sid && reqEv(e) && e.date >= start && e.date <= end && e.date <= T && e.date >= joined);
    const att = evs.filter(e => db.attendance.some(a => a.eventId == e.id && a.userId == uid)).length;
    const asg = db.assignments.filter(a => a.studyId == sid && a.dueAt.slice(0, 10) >= start && a.dueAt.slice(0, 10) <= end);
    const sub = asg.filter(a => db.submissions.some(s => s.assignmentId == a.id && s.userId == uid)).length;
    const daily = Array.from({ length: 7 }, (_, i) => sec(sid, uid, addDays(start, i), addDays(start, i)));
    const mine = db.checklist.filter(i => i.studyId == sid && i.userId == uid);
    const items = db.shared.filter(i => i.studyId == sid), sd = db.sharedChecks.filter(x => x.userId == uid && items.some(i => i.id == x.itemId)).length;
    return { userId: uid, name: uname(uid), attendance: { attended: att, meetings: evs.length, rate: evs.length ? Math.round(att / evs.length * 100) : null }, assignments: { submitted: sub, total: asg.length }, studySeconds: daily.reduce((a, b) => a + b, 0), dailySeconds: daily, checklist: { personalDone: mine.filter(i => i.done && i.doneAt >= start && i.doneAt <= end).length, personalOpen: mine.filter(i => !i.done).length, sharedDone: sd, sharedTotal: items.length } };
  }
  route('GET', '/studies/:sid/reports/weekly', c => {
    const me = member(c, c.p.sid), start = monday(c.q.weekStart ? dateStr(c.q.weekStart, '주 시작일') : today()), ids = members(c.p.sid).map(m => m.userId), all = ids.map(u => weekOf(c.p.sid, u, start));
    const rates = all.map(x => x.attendance.rate).filter(x => x != null), avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
    const res = { weekStart: start, weekEnd: addDays(start, 6), me: all.find(x => x.userId == c.user.id), group: { avgAttendanceRate: avg(rates), totalStudySeconds: all.reduce((a, x) => a + x.studySeconds, 0), submissionRate: (t => t.total ? Math.round(t.sub / t.total * 100) : null)(all.reduce((a, x) => ({ sub: a.sub + x.assignments.submitted, total: a.total + x.assignments.total }), { sub: 0, total: 0 })), sharedProgress: sharedProgress(c.p.sid).percent } };
    if (me.role === 'leader') res.members = all;
    return res;
  });
  route('GET', '/studies/:sid/alerts', c => { leader(c, c.p.sid); return alertsOf(c.p.sid); });
  route('POST', '/studies/:sid/members/:uid/nudge', c => { leader(c, c.p.sid); const m = db.members.find(x => x.studyId == c.p.sid && x.userId == c.p.uid); if (!m) throw E(404, 'NOT_FOUND', '스터디원을 찾을 수 없어요.'); const s = getStudy(c.p.sid), msg = str((c.b || {}).message, 100, '메시지', false) || `스터디장이 응원을 보냈어요. 이번 모임에서 만나요!`; notify(m.userId, s.id, 'nudge', `[${s.name}] ${msg}`, ''); return { ok: true }; });
  route('GET', '/notifications', c => { const u = need(c); return db.notifications.filter(n => n.userId == u.id).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1).slice(0, 30).map(n => ({ id: n.id, studyId: n.studyId, type: n.type, message: n.message, link: n.link, read: n.read, createdAt: n.createdAt })); });
  route('POST', '/notifications/read-all', c => { const u = need(c); db.notifications.forEach(n => { if (n.userId == u.id) n.read = true; }); return { ok: true }; });
  route('POST', '/notifications/:id/read', c => { const u = need(c), n = byId(db.notifications, c.p.id); if (n && n.userId == u.id) n.read = true; return { ok: true }; });

  /* ---------- 요청 처리 ---------- */
  async function handle(method, path, body, token) {
    load();
    const [p, qs] = String(path).split('?'), q = Object.fromEntries(new URLSearchParams(qs || '')), segs = p.replace(/\/+$/, '');
    let user = null; const m = /^mock\.(\d+)$/.exec(token || ''); if (m) user = byId(db.users, m[1]) || null;
    try {
      for (const r of R) {
        if (r.m !== method) continue; const mm = r.re.exec(segs); if (!mm) continue;
        const params = {}; r.names.forEach((n, i) => { params[n] = decodeURIComponent(mm[i + 1]); });
        const res = r.h({ user, p: params, q, b: body });
        const o = res && res.__r ? res : { status: 200, data: res };
        if (method !== 'GET') save();
        return JSON.parse(JSON.stringify(o));
      }
      throw E(404, 'NOT_FOUND', '없는 주소예요: ' + method + ' ' + p);
    } catch (e) {
      if (!e.status) { console.error(e); return { status: 500, data: { error: { code: 'SERVER_ERROR', message: '서버에서 문제가 생겼어요.' } } }; }
      return { status: e.status, data: { error: { code: e.code, message: e.message } } };
    }
  }

  window.GroveMock = { handle, putBlob, getBlob, reset() { try { localStorage.removeItem(KEY); } catch (e) { /* 무시 */ } db = null; } };
})();
