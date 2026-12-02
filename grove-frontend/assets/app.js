/* ============================================================
   그로브 화면 본체 (app.js) — 스터디장/스터디원 HTML이 함께 쓰는 코드
   - 스터디원이 볼 수 있는 화면과 기능만 들어 있어요.
   - 스터디장 전용 기능(과제·공지·일정 관리, 승인, 양도, 참여 현황)은 leader.js 에 있고,
     leader.html 에서만 불러와요. leader.js 는 G.ext(끼워 넣는 자리)와 G.ACT(버튼 동작)에 등록돼요.
   - ※ 화면에서 버튼을 숨기는 것은 편의일 뿐이에요. 진짜 권한 검사는 서버가 모든 요청에서 해요.
   ============================================================ */
(function () {
  'use strict';
  const esc = G.esc, S = G.state, ext = () => G.ext;
  const P = p => `/studies/${S.sid}${p}`;
  const $ = (s, el) => (el || document).querySelector(s);
  const hook = (name, ...a) => (G.ext[name] ? G.ext[name](...a) : '');
  const isLead = () => S.role === 'leader';
  const nl = s => esc(s).replace(/\n/g, '<br>');
  const mention = s => nl(s).replace(/@([^\s<]+)/g, '<b style="color:var(--pri)">@$1</b>');
  const empty = t => `<div class="empty">${t}</div>`;
  const KIND = { draft: '제출', late: '지각 제출', revision: '수정본' };
  S.cal = { month: G.today().slice(0, 7), sel: G.today() }; S.week = G.monday(G.today()); S.files = { q: '', type: '' }; S.aid = null;
  G.timers = [];

  const NAV = [['home', '🏠', '대시보드'], ['cal', '📅', '일정·출석'], ['tasks', '📝', '과제방'], ['files', '📁', '자료실'], ['notices', '📢', '공지'], ['todo', '✅', '체크리스트'], ['report', '📊', '주간 리포트']];

  /* ---------- 시작 ---------- */
  async function boot() {
    const s = G.session(), st = G.study();
    if (!s || !st) { location.href = 'index.html'; return; }
    try { S.study = await G.get('/studies/' + st.id); } catch (e) { G.setStudy(null); location.href = 'index.html'; return; }
    // 이 스터디에서 내 역할과 이 HTML이 다르면, 맞는 HTML로 보내요 (역할은 스터디마다 달라요)
    if (S.study.role !== document.body.dataset.role) { G.setStudy({ id: S.study.id, role: S.study.role, name: S.study.name }); location.href = G.pageFor(S.study.role); return; }
    S.me = s.user; S.sid = S.study.id; S.role = S.study.role;
    S.members = await G.get(P('/members'));
    shell(); loadNotifs(); if (G.ext.afterBoot) G.ext.afterBoot();
    G.timers.push(setInterval(loadNotifs, 60000));
    go();
  }
  function shell() {
    const nav = NAV.concat(G.ext.nav || []);
    document.getElementById('root').innerHTML = `<div id="app"><aside>
      <div class="logo"><b>🌱</b>그로브 <small>GROVE</small></div>
      <div class="me"><div class="row"><span class="av">${esc(S.me.name.slice(0, 1))}</span><div><b>${esc(S.me.name)}</b> <span class="rolechip">${isLead() ? '스터디장' : '스터디원'}</span><div class="mut">${esc(S.me.email)}</div></div></div></div>
      <nav>${nav.map(n => `<a href="#${n[0]}" data-p="${n[0]}">${n[1]} ${n[2]}${n[0] === 'tasks' ? '<em id="cnt-tasks" hidden></em>' : ''}</a>`).join('')}</nav>
      <div class="side-x" style="margin-top:auto"><button class="btn o" style="width:100%;margin-bottom:6px" data-act="switchStudy">스터디 바꾸기</button><button class="lk" data-act="logout">로그아웃</button></div></aside>
      <main><div class="top"><span><b style="color:var(--tx)">${esc(S.study.name)}</b> · 코드 ${esc(S.study.code)}</span>
        <div class="row"><div class="bellw"><button class="bell" data-act="bell" aria-label="알림">🔔<i class="dot" id="bellDot" hidden>0</i></button><div class="pop" id="pop" hidden></div></div>
        <button class="gear" data-act="members" aria-label="스터디원과 설정">⚙️<i class="dot" id="gearDot" hidden>0</i></button></div></div>
        <div id="view"></div></main></div>`;
  }
  G.setDot = n => { const d = $('#gearDot'); if (d) { d.textContent = n; d.hidden = !n; } };

  /* ---------- 화면 이동 ---------- */
  async function go(keep) {
    // 알림 링크는 '#화면:과제ID:대상종류:대상ID:댓글ID' 모양이라 ':' 앞이 화면 이름이에요
    const [id, aid, jt, ji, jc] = (location.hash || '#home').slice(1).split(':'), page = G.pages[id] ? id : 'home', view = $('#view'), y = keep ? window.scrollY : 0;
    const jump = jt ? { type: jt, tid: ji, cid: jc } : null;
    if (jump) { if (page === 'tasks' && +aid) S.aid = +aid; if (page === 'files') S.files = { q: '', type: '' }; history.replaceState(null, '', '#' + page); }
    G.timers.filter(t => t.page).forEach(t => clearInterval(t.id)); G.timers = G.timers.filter(t => !t.page);
    S.page = page; document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.p === page));
    if (!keep) view.innerHTML = '<div class="empty">불러오는 중…</div>';
    try { await G.pages[page](view); } catch (e) { view.innerHTML = `<div class="card empty">${esc(e.message)}<br><br><button class="btn o" data-act="retry">다시 시도</button></div>`; }
    window.scrollTo(0, y); counts();
    view.querySelectorAll('.cbox[data-auto]').forEach(b => loadComments(b)); // 과제 전체 댓글은 바로 펼쳐요
    if (jump) jumpTo(jump);
  }
  // 알림에서 넘어오면: 그 글의 댓글을 펼치고, 해당 댓글로 스크롤해서 잠깐 강조해요
  async function jumpTo(j) {
    const box = $(`.cbox[data-t="${j.type}"][data-i="${j.tid}"]`);
    if (!box) return G.toast('글을 찾을 수 없어요. 삭제됐을 수 있어요.');
    await loadComments(box);
    const target = (j.cid && $('#cm-' + j.cid)) || box.closest('.card') || box;
    if (target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('hl'); setTimeout(() => target.classList.remove('hl'), 2500);
  }
  G.refresh = () => go(true);
  window.addEventListener('hashchange', () => go());
  async function counts() { try { const l = await G.get(P('/assignments')), n = l.filter(a => !a.closed).length, e = $('#cnt-tasks'); if (e) { e.textContent = n; e.hidden = !n; } } catch (e) { /* 무시 */ } }
  const timer = (fn, ms) => { const id = setInterval(fn, ms); G.timers.push({ id, page: true }); };

  /* ---------- 알림 ---------- */
  async function loadNotifs() { try { S.notifs = await G.get('/notifications'); const n = S.notifs.filter(x => !x.read && (!x.studyId || x.studyId == S.sid)).length, d = $('#bellDot'); if (d) { d.textContent = n; d.hidden = !n; } } catch (e) { /* 무시 */ } }

  /* ============================================================
     대시보드
     ============================================================ */
  G.pages.home = async function (el) {
    const d = await G.get(P('/dashboard')), b = d.me.badge, t = d.todayEvent, T = G.today();
    const run = G.store.get('grove-timer-' + S.sid), ev = t || d.nextEvent;
    el.innerHTML = `<div class="head"><div><h1>안녕하세요, ${esc(S.me.name)}님 👋</h1><div class="mut">${esc(S.study.description || '오늘도 한 걸음씩 자라나요.')}</div></div></div>
    <div class="g3"><div class="stack">
      <div class="card"><div class="row sp"><h2>${t ? '오늘의 모임' : '다음 모임'}</h2>${t && t.myAttended ? '<span class="tag g">출석 완료</span>' : ev && !G.needAttend(ev) ? '<span class="tag">출석 없음</span>' : ''}</div>
        ${ev ? `<div style="margin-top:10px"><b style="font-size:17px">${esc(ev.title)}</b><div class="mut">${G.md(ev.date)} ${G.timeRange(ev)} · ${esc(ev.place || '장소 미정')}</div>${ev.description ? `<p style="margin:8px 0 0">${nl(ev.description)}</p>` : ''}</div>
          ${t && G.canAttend(t, T) ? `<button class="btn" style="margin-top:12px" data-act="attend" data-id="${t.id}">출석하기</button>${G.attendHint(t)}` : ''}` : empty('예정된 모임이 없어요.')}</div>
      <div class="card"><div class="row sp"><h2>이번 주 일정</h2><a href="#cal" class="lk">전체 일정</a></div>
        <div class="wk">${Array.from({ length: 7 }, (_, i) => { const x = G.addDays(d.week.start, i); return `<button class="${x === T ? 'on' : ''}" data-act="goDay" data-d="${x}" aria-label="${G.md(x)}">${+x.slice(8)}<div class="mut" style="font-size:11px;${x === T ? 'color:#fff' : ''}">${G.DOW[(i + 1) % 7]}${d.week.events.some(e => e.date === x) ? ' •' : ''}</div></button>`; }).join('')}</div>
        ${d.week.events.length ? d.week.events.map(e => `<div class="dayb row sp"><div><b>${esc(e.title)}</b><div class="mut">${G.md(e.date)} ${e.startTime || ''}</div></div>${!G.needAttend(e) ? `<span class="tag">${e.date < T ? '지난 일정' : e.date === T ? '오늘 · 출석 없음' : '출석 없음'}</span>` : `<span class="tag ${e.myAttended ? 'g' : e.date < T ? 'a' : ''}">${e.myAttended ? '출석' : e.date < T ? '결석' : e.date === T ? '오늘' : '예정'}</span>`}</div>`).join('') : empty('이번 주 일정이 없어요.')}</div>
      <div class="card"><div class="row sp"><h2>진행 중인 과제</h2><a href="#tasks" class="lk">과제방</a></div>
        ${d.assignments.length ? d.assignments.map(a => `<a href="#tasks" data-act="openTask" data-id="${a.id}" style="text-decoration:none;color:inherit"><div class="dayb row sp"><div><b>${esc(a.title)}</b><div class="mut">마감 ${G.dt(a.dueAt)}</div></div><div class="row">${!a.closed && G.dday(a.dueAt) ? `<span class="tag a">${G.dday(a.dueAt)}</span>` : ''}<span class="tag ${a.closed ? '' : a.mySubmitted ? 'g' : 'a'}">${a.closed ? '마감' : a.mySubmitted ? '제출 완료' : '미제출'}</span></div></div></a>`).join('') : empty('등록된 과제가 없어요.')}</div>
      <div class="card"><div class="row sp"><h2>공지</h2><a href="#notices" class="lk">전체 보기</a></div>
        ${d.notices.length ? d.notices.map(n => `<div class="dayb"><span class="tag ${n.category === '중요' ? 'a' : ''}">${n.pinned ? '📌 ' : ''}${esc(n.category)}</span> <b>${esc(n.title)}</b></div>`).join('') : empty('공지가 없어요.')}</div>
    </div><div class="stack">
      <div class="card" style="text-align:center"><div class="mut">나의 출석 배지</div><div style="display:flex;justify-content:center">${G.sprout(120, b.points)}</div>
        <div class="big" style="font-size:20px">${esc(b.stageName)}</div><div class="mut">출석 ${b.points}점 · ${esc(b.nextName)}까지 ${b.remaining}회</div>
        <div class="bar" style="margin-top:10px"><i style="width:${d.me.attendanceRate || 0}%"></i></div><div class="mut" style="margin-top:4px">출석률 ${d.me.attendanceRate == null ? '-' : d.me.attendanceRate + '%'} (${d.me.attended}/${d.me.meetings}회) · 연속 ${d.me.streak}회</div><button class="btn o" style="width:100%;margin-top:10px" data-act="stages" aria-expanded="false">성장 단계 보기</button><div id="stageBox" hidden></div></div>
      <div class="card"><h2>집중 타이머</h2><div class="timer" id="tm">${G.hms(run ? Math.floor((Date.now() - run.start) / 1000) : 0)}</div>
        <div class="row" style="justify-content:center"><button class="btn" data-act="timer" id="tmBtn">${run ? '멈추고 기록하기' : '시작'}</button></div>
        <div class="mut" style="text-align:center;margin-top:8px">오늘 누적 <b id="tmToday">${G.hm(d.timer.todaySeconds)}</b> · 전체 ${G.hm(d.timer.totalSeconds)}</div></div>
      <div class="card"><h2>우리 스터디 진행률</h2><div class="big" style="margin-top:6px">${d.group.percent}%</div><div class="bar"><i style="width:${d.group.percent}%"></i></div><div class="mut" style="margin-top:4px">공용 체크리스트 기준 · 스터디원 ${S.members.length}명</div></div>
      ${hook('homeExtra', d)}
    </div></div>`;
    S.timerBase = d.timer.todaySeconds; S.stageIdx = b.stage;
    if (run) timer(tick, 1000);
  };
  function tick() { const run = G.store.get('grove-timer-' + S.sid), e = $('#tm'); if (!run || !e) return; const s = Math.floor((Date.now() - run.start) / 1000); e.textContent = G.hms(s); const t = $('#tmToday'); if (t) t.textContent = G.hm((S.timerBase || 0) + s); }

  /* ============================================================
     일정 · 출석 · 날짜별 메모
     ============================================================ */
  G.pages.cal = async function (el) {
    const mo = S.cal.month, [y, m] = mo.split('-').map(Number);
    const [evs, memos] = await Promise.all([G.get(P('/events?month=' + mo)), G.get(P('/memos?month=' + mo))]);
    if (!S.cal.sel.startsWith(mo)) S.cal.sel = mo + '-01';
    const T = G.today(), lead = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate(), sel = S.cal.sel;
    let cells = G.DOW.map(d => `<div class="h">${d}</div>`).join('') + '<div style="border:0;cursor:default"></div>'.repeat(lead);
    for (let i = 1; i <= days; i++) {
      const dt = `${mo}-${G.pad(i)}`, de = evs.filter(e => e.date === dt), dm = memos.filter(x => x.date === dt);
      cells += `<div data-act="pickDay" data-d="${dt}" class="${dt === sel ? 'sel' : ''}" role="button" tabindex="0"><b${dt === T ? ' style="color:var(--pri)"' : ''}>${i}${dt === T ? ' ·오늘' : ''}</b>${de.slice(0, 2).map(e => `<span class="ev ${dt > T ? 'f' : ''}">${esc(e.title)}</span>`).join('')}${de.length > 2 ? `<span class="mut">+${de.length - 2}</span>` : ''}${dm.length ? `<span class="mut">✎ ${dm.length}</span>` : ''}</div>`;
    }
    const se = evs.filter(e => e.date === sel), sm = memos.filter(x => x.date === sel);
    el.innerHTML = `<div class="head"><div><h1>일정 · 출석</h1><div class="mut">출석은 모임이 있는 날에만 누를 수 있어요. '출석 없음' 일정은 출석률에 들어가지 않아요.</div></div><div>${hook('calNew', sel)}</div></div>
    <div class="g32"><div class="card"><div class="row sp" style="margin-bottom:10px"><button class="btn o sm" data-act="mo" data-n="-1" aria-label="이전 달">◀</button><h2>${y}년 ${m}월</h2><button class="btn o sm" data-act="mo" data-n="1" aria-label="다음 달">▶</button></div><div class="cal">${cells}</div></div>
    <div class="stack"><div class="card"><h2>${G.md(sel)} 모임</h2>
      ${se.length ? se.map(e => `<div class="dayb"><div class="row sp"><b>${esc(e.title)}</b>${!G.needAttend(e) ? '<span class="tag">출석 없음</span>' : e.myAttended ? '<span class="tag g">출석 완료</span>' : e.date < T ? '<span class="tag a">결석</span>' : ''}</div><div class="mut">${G.timeRange(e)} · ${esc(e.place || '장소 미정')}</div>${e.description ? `<p style="margin:6px 0 0">${nl(e.description)}</p>` : ''}
        <div class="row wrap" style="margin-top:8px">${G.canAttend(e, T) ? `<button class="btn sm" data-act="attend" data-id="${e.id}">출석하기</button>${G.attendHint(e)}` : ''}${hook('calEventAdmin', e)}</div></div>`).join('') : empty('이 날은 모임이 없어요.')}</div>
    <div class="card"><h2>${G.md(sel)} 메모 <span class="mut">(나만 볼 수 있어요)</span></h2>
      ${sm.length ? sm.map(x => `<div class="cm"><span class="av">${esc(x.userName.slice(0, 1))}</span><div style="flex:1"><b>${esc(x.userName)}</b> <span class="mut">${G.ago(x.createdAt)}${x.edited ? ' · 수정됨' : ''}</span><p>${nl(x.content)}</p>${x.userId === S.me.id ? `<button class="lk" data-act="memoEdit" data-id="${x.id}" data-c="${esc(x.content)}">수정</button> <button class="lk" data-act="memoDel" data-id="${x.id}">삭제</button>` : ''}</div></div>`).join('') : '<div class="mut" style="margin:10px 0">아직 메모가 없어요.</div>'}
      <textarea id="memoIn" maxlength="500" placeholder="이 날의 메모를 남겨 보세요 (다른 사람에게는 보이지 않아요)" aria-label="메모 입력"></textarea><button class="btn" style="margin-top:8px" data-act="memoAdd">메모 남기기</button></div></div></div>`;
  };

  /* ============================================================
     과제방 — 블라인드 제출, 수정본 이력, 마감 후 피드백
     ============================================================ */
  G.pages.tasks = async function (el) {
    const list = await G.get(P('/assignments'));
    if (!list.some(a => a.id === S.aid)) S.aid = (list.find(a => !a.closed) || list[0] || {}).id || null;
    let det = null; if (S.aid) det = await G.get(P('/assignments/' + S.aid));
    el.innerHTML = `<div class="head"><div><h1>과제방</h1><div class="mut">마감 전에는 내가 낸 제출물만 보여요. 마감 후 모두의 제출물과 피드백이 열려요.</div></div><div>${hook('asgNew')}</div></div>
    <div class="g32"><div class="list">${list.length ? list.map(a => `<div class="${a.id === S.aid ? 'on' : ''}" data-act="pickTask" data-id="${a.id}" role="button" tabindex="0"><div class="row sp"><b>${esc(a.title)}</b>${a.closed ? '<span class="tag">마감</span>' : G.dday(a.dueAt) ? `<span class="tag a">${G.dday(a.dueAt)}</span>` : ''}</div><div class="mut">마감 ${G.dt(a.dueAt)}</div><div class="row" style="margin-top:6px">${a.mySubmitted ? '<span class="tag g">제출 완료</span>' : a.closed ? '<span class="tag">미제출</span>' : '<span class="tag a">미제출</span>'}${isLead() ? `<span class="mut">${a.submittedCount}/${a.total}명 제출</span>` : ''}</div></div>`).join('') : empty('등록된 과제가 없어요.')}</div>
    <div>${det ? taskDetail(det) : '<div class="card">' + empty('왼쪽에서 과제를 선택해 주세요.') + '</div>'}</div></div>`;
    S.pend = null;
  };
  function taskDetail(r) {
    const a = r.assignment, closed = a.closed, dd = !closed && G.dday(a.dueAt);
    const ver = v => `<div class="ver ${v.version === r.mine[0].version ? 'cur' : ''}"><div class="row sp"><div><span class="tag ${v.kind === 'draft' ? 'g' : 'a'}">v${v.version} · ${KIND[v.kind]}</span> <span class="mut">${G.dt(v.createdAt)}</span></div><div class="row">${v.fileName ? `<button class="lk" data-act="dlSub" data-id="${v.id}">${esc(v.fileName)}</button>` : ''}${!closed ? `<button class="lk" data-act="delSub" data-id="${v.id}">삭제</button>` : ''}</div></div>${v.note ? `<div class="mut">${nl(v.note)}</div>` : ''}</div>`;
    return `<div class="stack"><div class="card"><div class="row sp wrap"><h2>${esc(a.title)}</h2><div class="row">${dd ? `<span class="tag a">${dd}</span>` : ''}<span class="tag ${closed ? '' : 'g'}">${closed ? '마감됨' : '진행 중'}</span></div></div>
      <div class="mut">마감 ${G.dt(a.dueAt)}</div><div style="margin-top:10px">${a.description ? nl(a.description) : '<span class="mut">설명이 없어요.</span>'}</div>
      ${a.cautions ? `<div class="box warn"><b>⚠ 주의사항</b>${nl(a.cautions)}</div>` : ''}
      <div class="row wrap" style="margin-top:10px">${hook('asgActions', a)}</div></div>
      ${hook('asgStatus', r)}
      <div class="card"><div class="row sp"><h2>내 제출 이력</h2><span class="mut">${r.submittedCount}/${r.total}명 제출</span></div>
        ${closed ? '' : '<div class="box info" style="font-size:13px">마감 전에는 다른 사람의 제출물을 볼 수 없어요. 마감 전에는 몇 번이든 다시 낼 수 있고, 이전 버전은 이력으로 남아요.</div>'}
        ${r.mine.length ? r.mine.map(ver).join('') : '<div class="mut" style="margin:10px 0">아직 제출하지 않았어요.</div>'}
        <div class="drop" data-act="pickSubFile" role="button" tabindex="0">📎 파일을 선택해 주세요 <span class="mut">(50MB 이하)</span></div><div id="selFile"></div>
        <label for="subNote">메모 (선택)</label><textarea id="subNote" maxlength="500" placeholder="${closed && r.mine.length ? '무엇을 수정했는지 적어 보세요' : '전하고 싶은 말이 있다면 적어 주세요'}"></textarea>
        <button class="btn" style="margin-top:10px" data-act="submitTask" data-id="${a.id}">${!closed ? (r.mine.length ? '새 버전으로 다시 제출' : '제출하기') : r.mine.length ? '수정본 제출' : '지각 제출'}</button></div>
      ${closed ? `<div class="card"><h2>모두의 제출물 · 피드백</h2>${r.submissions.length ? r.submissions.map(s => `<div class="dayb"><div class="row sp wrap"><div><b>${esc(s.name)}</b> <span class="mut">v${s.latest.version} · ${G.dt(s.latest.createdAt)}</span>${s.latest.late ? ' <span class="tag a">지각</span>' : ''}${s.versions.length > 1 ? ` <span class="tag">수정 ${s.versions.length - 1}회</span>` : ''}</div><div class="row">${s.latest.fileName ? `<button class="lk" data-act="dlSub" data-id="${s.latest.id}">${esc(s.latest.fileName)}</button>` : ''}<button class="lk" data-act="toggleFb" data-id="${s.latest.id}">피드백 ${s.commentCount}</button></div></div>${s.versions.length > 1 ? `<details style="margin-top:6px"><summary class="mut">버전 이력 보기</summary>${s.versions.map(v => `<div class="ver"><span class="tag">v${v.version} · ${KIND[v.kind]}</span> <span class="mut">${G.dt(v.createdAt)}</span> ${v.fileName ? `<button class="lk" data-act="dlSub" data-id="${v.id}">${esc(v.fileName)}</button>` : ''}${v.note ? `<div class="mut">${nl(v.note)}</div>` : ''}</div>`).join('')}</details>` : ''}<div class="cbox" data-t="submission" data-i="${s.latest.id}" hidden></div></div>`).join('') : empty('제출한 사람이 없어요.')}
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><h3>과제 전체 댓글</h3><div class="cbox" data-t="assignment" data-i="${a.id}" data-auto="1"></div></div>` : ''}</div>`;
  }

  /* ============================================================
     자료실
     ============================================================ */
  G.pages.files = async function (el) {
    const f = S.files, qs = new URLSearchParams({ q: f.q, type: f.type }).toString(), list = await G.get(P('/files?' + qs));
    el.innerHTML = `<div class="head"><div><h1>자료 공유방</h1><div class="mut">내가 올린 자료는 수정·삭제할 수 있어요.</div></div><div class="row"><button class="btn" data-act="fileNew">+ 자료 올리기</button></div></div>
    <div class="row wrap" style="margin-bottom:14px"><input type="text" id="fq" placeholder="자료 이름 검색" value="${esc(f.q)}" style="max-width:260px" aria-label="검색"><div class="chips">${[['', '전체'], ['pdf', 'PDF'], ['zip', 'ZIP'], ['link', '링크']].map(c => `<button class="chip ${f.type === c[0] ? 'on' : ''}" data-act="fileType" data-t="${c[0]}">${c[1]}</button>`).join('')}</div></div>
    <div class="stack">${list.length ? list.map(x => `<div class="card"><div class="row sp wrap"><div><span class="tag">${esc(x.label)}</span> <b>${esc(x.title)}</b><div class="mut">${esc(x.userName)} · ${G.ago(x.createdAt)}${x.size ? ' · ' + G.bytes(x.size) : ''}</div></div>
      <div class="row"><button class="btn o sm" data-act="dlFile" data-id="${x.id}">${x.type === 'link' ? '열기' : '다운로드'}</button>${x.userId === S.me.id ? `<button class="btn o sm" data-act="fileEdit" data-id="${x.id}">수정</button>` : ''}${x.userId === S.me.id || isLead() ? `<button class="btn o sm" data-act="fileDel" data-id="${x.id}">삭제</button>` : ''}</div></div>
      ${x.description ? `<p style="margin:8px 0 0">${nl(x.description)}</p>` : ''}<div style="margin-top:8px"><button class="lk" data-act="toggleFb" data-id="${x.id}" data-t="file">댓글 ${x.commentCount}</button></div><div class="cbox" data-t="file" data-i="${x.id}" hidden></div></div>`).join('') : '<div class="card">' + empty('자료가 없어요.') + '</div>'}</div>`;
    G._files = list;
    const q = $('#fq'); let tm; q.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { S.files.q = q.value; go(true).then(() => { const n = $('#fq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 300); };
  };

  /* ============================================================
     공지 (스터디원은 읽기만, 관리는 leader.js)
     ============================================================ */
  G.pages.notices = async function (el) {
    const list = await G.get(P('/notices'));
    el.innerHTML = `<div class="head"><div><h1>공지</h1><div class="mut">고정된 공지가 맨 위에 보여요.</div></div><div>${hook('noticeNew')}</div></div>
    <div class="stack">${list.length ? list.map(n => `<div class="card"><div class="row sp wrap"><div><span class="tag ${n.category === '중요' ? 'a' : ''}">${n.pinned ? '📌 ' : ''}${esc(n.category)}</span> <b style="font-size:16px">${esc(n.title)}</b></div><div class="row">${hook('noticeActions', n)}</div></div>
      <div class="mut">${esc(n.authorName)} · ${G.dt(n.createdAt)}${n.edited ? ' · 수정됨' : ''}</div><p style="margin:10px 0 0">${nl(n.content)}</p></div>`).join('') : '<div class="card">' + empty('공지가 없어요.') + '</div>'}</div>`;
    G._notices = list;
  };

  /* ============================================================
     체크리스트 — 개인(나만 보임) + 공용(스터디장 등록, 각자 체크)
     ============================================================ */
  G.pages.todo = async function (el) {
    const d = await G.get(P('/checklist')), open = d.personal.filter(i => !i.done), done = d.personal.filter(i => i.done);
    const row = (i, k, n) => `<div class="ck ${i.done ? 'd' : ''}" ${i.done ? '' : `draggable="true" data-id="${i.id}"`}><input type="checkbox" ${i.done ? 'checked' : ''} data-act="pToggle" data-id="${i.id}" aria-label="${esc(i.title)} 완료"><div style="flex:1;min-width:0"><div style="${i.done ? 'text-decoration:line-through' : ''}">${esc(i.title)}</div>${i.memo ? `<div class="mut">${esc(i.memo)}</div>` : ''}</div>${i.done ? '' : `<button class="mv" data-act="pMove" data-id="${i.id}" data-n="-1" ${k === 0 ? 'disabled' : ''} aria-label="위로">▲</button><button class="mv" data-act="pMove" data-id="${i.id}" data-n="1" ${k === n - 1 ? 'disabled' : ''} aria-label="아래로">▼</button>`}<button class="mv" data-act="pEdit" data-id="${i.id}" data-t="${esc(i.title)}" data-m="${esc(i.memo)}">수정</button><button class="mv" data-act="pDel" data-id="${i.id}">삭제</button></div>`;
    el.innerHTML = `<div class="head"><div><h1>체크리스트</h1><div class="mut">개인 체크리스트는 나만 볼 수 있어요. 완료한 항목은 다음 날 사라져요.</div></div></div>
    <div class="g2"><div class="card"><h2>내 체크리스트 <span class="mut">(나만 보여요)</span></h2><div class="row" style="margin:10px 0"><input type="text" id="pIn" maxlength="60" placeholder="오늘 공부할 주제" aria-label="새 항목"><button class="btn" data-act="pAdd">추가</button></div>
      <div id="pList">${open.map((i, k) => row(i, k, open.length)).join('') + done.map((i, k) => row(i, k, done.length)).join('') || empty('아직 항목이 없어요.')}</div><div class="mut" style="margin-top:6px">끌어서 순서를 바꾸거나 ▲▼를 눌러 보세요.</div></div>
    <div class="card"><div class="row sp"><h2>공용 체크리스트 <span class="mut">(함께)</span></h2>${hook('sharedNew')}</div><div class="mut" style="margin:4px 0 8px">스터디장이 등록하고, 각자 자기 진도를 체크해요.</div>
      ${d.shared.length ? d.shared.map(i => `<div class="ck" style="cursor:default"><input type="checkbox" ${i.done ? 'checked' : ''} data-act="sToggle" data-id="${i.id}" aria-label="${esc(i.title)} 완료"><div style="flex:1;min-width:0"><div>${esc(i.title)} ${i.due ? `<span class="mut">· ${G.md(i.due)}</span>` : ''}</div><div class="prog"><i style="width:${i.total ? Math.round(i.doneCount / i.total * 100) : 0}%"></i></div><div class="mut">${i.doneCount}/${i.total}명 완료${hook('sharedWho', i)}</div></div>${hook('sharedActions', i)}</div>`).join('') : empty('공용 항목이 없어요.')}</div></div>`;
    G._todo = d; dnd();
  };
  function dnd() {
    const box = $('#pList'); if (!box) return; let drag = null;
    box.querySelectorAll('.ck[draggable]').forEach(r => {
      r.addEventListener('dragstart', e => { drag = r; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', r.dataset.id); } catch (x) { /* 무시 */ } r.style.opacity = .5; });
      r.addEventListener('dragend', () => { r.style.opacity = ''; drag = null; });
      r.addEventListener('dragover', e => { if (!drag || r === drag || !r.hasAttribute('draggable')) return; e.preventDefault(); const rc = r.getBoundingClientRect(); r.parentNode.insertBefore(drag, e.clientY < rc.top + rc.height / 2 ? r : r.nextSibling); });
      r.addEventListener('drop', e => { e.preventDefault(); saveOrder(); });
    });
  }
  async function saveOrder() { const ids = [...document.querySelectorAll('#pList .ck')].map(r => r.dataset.id).filter(Boolean).map(Number), rest = (G._todo.personal || []).filter(i => i.done).map(i => i.id); try { await G.put(P('/checklist/personal/order'), { ids: ids.concat(rest) }); } catch (e) { G.toast(e.message); } G.refresh(); }

  /* ============================================================
     주간 리포트
     ============================================================ */
  G.pages.report = async function (el) {
    const r = await G.get(P('/reports/weekly?weekStart=' + S.week)), me = r.me, mx = Math.max(1, ...me.dailySeconds), T = G.today();
    el.innerHTML = `<div class="head"><div><h1>주간 학습 리포트</h1><div class="mut">${G.md(r.weekStart)} ~ ${G.md(r.weekEnd)}</div></div><div class="row"><button class="btn o sm" data-act="wk" data-n="-7">◀ 지난주</button><button class="btn o sm" data-act="wk" data-n="0">이번 주</button><button class="btn o sm" data-act="wk" data-n="7">다음주 ▶</button></div></div>
    <div class="g2"><div class="card"><h2>나의 한 주</h2><div class="g2" style="margin:12px 0;gap:10px"><div><div class="mut">출석</div><div class="big">${me.attendance.rate == null ? '-' : me.attendance.rate + '%'}</div><div class="mut">${me.attendance.attended}/${me.attendance.meetings}회</div></div><div><div class="mut">과제 제출</div><div class="big">${me.assignments.submitted}/${me.assignments.total}</div><div class="mut">이번 주 마감 과제</div></div><div><div class="mut">공부 시간</div><div class="big" style="font-size:22px">${G.hm(me.studySeconds)}</div></div><div><div class="mut">체크리스트</div><div class="big">${me.checklist.personalDone}개</div><div class="mut">개인 완료 · 공용 ${me.checklist.sharedDone}/${me.checklist.sharedTotal}</div></div></div>
      <div class="hbar" aria-label="요일별 공부 시간">${me.dailySeconds.map((s, i) => `<div class="${G.addDays(r.weekStart, i) === T ? 't' : ''}" style="height:${Math.round(s / mx * 100)}%" title="${G.hm(s)}"></div>`).join('')}</div><div class="hl">${['월', '화', '수', '목', '금', '토', '일'].map(d => `<span>${d}</span>`).join('')}</div></div>
    <div class="card"><h2>우리 스터디</h2><div class="g2" style="margin-top:12px;gap:10px"><div><div class="mut">평균 출석률</div><div class="big">${r.group.avgAttendanceRate == null ? '-' : r.group.avgAttendanceRate + '%'}</div></div><div><div class="mut">과제 제출률</div><div class="big">${r.group.submissionRate == null ? '-' : r.group.submissionRate + '%'}</div></div><div><div class="mut">총 공부 시간</div><div class="big" style="font-size:22px">${G.hm(r.group.totalStudySeconds)}</div></div><div><div class="mut">공용 진행률</div><div class="big">${r.group.sharedProgress}%</div></div></div></div></div>
    ${hook('reportMembers', r)}`;
  };

  /* ============================================================
     댓글 (자료 · 과제 · 제출물 피드백 공통)
     ============================================================ */
  async function loadComments(box) {
    const t = box.dataset.t, i = box.dataset.i;
    let list; try { list = await G.get(P(`/comments?targetType=${t}&targetId=${i}`)); } catch (e) { box.innerHTML = `<div class="mut">${esc(e.message)}</div>`; return; }
    box.hidden = false;
    box.innerHTML = (list.length ? list.map(c => `<div class="cm" id="cm-${c.id}"><span class="av">${esc(c.userName.slice(0, 1))}</span><div style="flex:1"><b>${esc(c.userName)}</b> <span class="mut">${G.ago(c.createdAt)}${c.edited ? ' · 수정됨' : ''}</span><p>${mention(c.content)}</p>${c.mine ? `<button class="lk" data-act="cmEdit" data-id="${c.id}" data-c="${esc(c.content)}">수정</button> <button class="lk" data-act="cmDel" data-id="${c.id}">삭제</button>` : isLead() ? `<button class="lk" data-act="cmDel" data-id="${c.id}">삭제</button>` : ''}</div></div>`).join('') : '<div class="mut" style="margin:8px 0">아직 댓글이 없어요.</div>') + `<div class="row" style="align-items:flex-end"><textarea maxlength="1000" placeholder="댓글을 남겨 보세요 (@이름으로 언급할 수 있어요)" aria-label="댓글 입력" style="min-height:44px"></textarea><button class="btn sm" data-act="cmAdd">등록</button></div>`;
  }
  G.loadComments = loadComments;

  /* ============================================================
     스터디원 · 설정 패널 (톱니바퀴)
     ============================================================ */
  async function membersPanel() {
    S.members = await G.get(P('/members')); const link = G.joinLink(S.study.code);
    const m = G.modal(`<div class="row sp"><h3>⚙️ ${esc(S.study.name)}</h3><button class="lk" data-close>닫기</button></div>
      <div class="row" style="margin-top:12px;align-items:center"><div style="flex:1"><div class="mut">스터디 코드</div><div style="font-size:24px;font-weight:700;letter-spacing:4px">${esc(S.study.code)}</div><button class="lk" data-act="copy" data-v="${esc(S.study.code)}">코드 복사</button> · <button class="lk" data-act="copy" data-v="${esc(link)}">링크 복사</button></div><div id="qrBox" style="min-width:110px;text-align:center" class="mut">QR…</div></div>
      ${hook('memberPanelTop', S.members)}
      <h3 style="margin-top:16px">스터디원 ${S.members.length}/${S.study.maxMembers}명</h3><div class="mut" style="margin-bottom:6px">배지에 마우스를 올리면 출석률이 보여요.</div>
      ${S.members.map(x => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)">${G.badge(x, 46)}<div style="flex:1;min-width:0"><b>${esc(x.name)}</b> ${x.role === 'leader' ? '<span class="rolechip">스터디장</span>' : ''}<div class="mut" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.bio || '')}</div></div>${hook('memberRowAction', x)}</div>`).join('')}
      ${isLead() ? hook('memberPanelBottom') : '<div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)"><button class="btn o" style="color:#d2453d" data-act="leave">스터디 탈퇴</button></div>'}`, { side: true, noFocus: true });
    G.qr(link, 110).then(svg => { const b = m.querySelector('#qrBox'); if (b) b.innerHTML = svg || '인터넷 연결 시<br>QR 표시'; });
    G._panel = m;
  }
  G.reopenPanel = () => { if (G._panel) G._panel.close(); return membersPanel(); };

  /* ============================================================
     버튼 동작 (data-act)
     ============================================================ */
  const A = G.ACT, tid = el => Number(el.dataset.id);
  Object.assign(A, {
    retry: () => go(), goDay(el) { S.cal.sel = el.dataset.d; S.cal.month = el.dataset.d.slice(0, 7); location.hash = '#cal'; if (S.page === 'cal') go(); },
    openTask(el) { S.aid = tid(el); location.hash = '#tasks'; },
    switchStudy() { G.setStudy(null); location.href = 'index.html'; },
    logout() { G.setSession(null); G.setStudy(null); location.href = 'index.html'; },
    copy: async el => { try { await navigator.clipboard.writeText(el.dataset.v); G.toast('복사했어요'); } catch (e) { G.toast('복사하지 못했어요'); } },
    stages(el) {
      const box = $('#stageBox'), open = box.hidden; box.hidden = !open; el.setAttribute('aria-expanded', open); el.textContent = open ? '성장 단계 닫기' : '성장 단계 보기';
      if (!open) return; const L = [[2, '씨앗', '0~4점'], [12, '새싹', '5~19점'], [25, '자라는 새싹', '20~29점'], [45, '피어나는 꽃', '30~59점'], [60, '만개한 꽃', '60~69점'], [75, '빛나는 꽃', '70점~']];
      box.innerHTML = `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px;text-align:center">${L.map((x, k) => `<div style="${k === S.stageIdx ? 'background:var(--mint,#e6f7f0);border-radius:10px;padding:4px' : 'padding:4px'}">${G.sprout(54, x[0])}<div style="font-size:12px;font-weight:700">${x[1]}</div><div class="mut" style="font-size:11px">${x[2]}</div></div>`).join('')}</div><p class="mut" style="font-size:12px;margin:10px 0 0;text-align:left">모임에 출석하면 <b>+1점</b>, 결석하면 <b>−1점</b>(0점 아래로는 내려가지 않아요). 점수가 쌓이면 다음 단계로 자라고, 결석이 쌓이면 이전 단계로 돌아가요. 70점부터는 10점마다 더 환하게 빛나요.</p>`;
    },
    members: membersPanel,
    async leave() { if (!(await G.confirm(`'${S.study.name}' 스터디를 탈퇴할까요? 다시 들어오려면 스터디장의 승인이 필요해요.`, '탈퇴'))) return; await G.post(P('/leave')); G.setStudy(null); G.toast('스터디를 탈퇴했어요'); setTimeout(() => { location.href = 'index.html'; }, 700); },
    async bell(el) {
      const pop = $('#pop'); if (!pop.hidden) { pop.hidden = true; return; } await loadNotifs();
      const l = S.notifs.filter(x => !x.studyId || x.studyId == S.sid);
      pop.innerHTML = `<div class="row sp" style="padding:10px 14px;border-bottom:1px solid var(--line)"><b>알림</b><button class="lk" data-act="readAll">모두 읽음</button></div>${l.length ? l.map(n => `<button class="it ${n.read ? '' : 'un'}" data-act="readOne" data-id="${n.id}" data-l="${esc(n.link)}">${esc(n.message)}<small>${G.ago(n.createdAt)}</small></button>`).join('') : '<div class="empty">새 알림이 없어요.</div>'}`; pop.hidden = false;
    },
    async readAll() { await G.post('/notifications/read-all'); await loadNotifs(); $('#pop').hidden = true; },
    async readOne(el) { await G.post('/notifications/' + tid(el) + '/read'); await loadNotifs(); $('#pop').hidden = true; if (el.dataset.l) location.hash = el.dataset.l; },
    /* 출석 · 타이머 */
    async attend(el) { await G.busy(el, async () => { const r = await G.post(P(`/events/${tid(el)}/attendance`)); G.toast(`출석했어요! 출석 점수 ${r.points}점 🌱`); G.refresh(); }); },
    async timer(el) {
      const key = 'grove-timer-' + S.sid, run = G.store.get(key);
      if (!run) { G.store.set(key, { start: Date.now() }); timer(tick, 1000); el.textContent = '멈추고 기록하기'; return; }
      const sec = Math.floor((Date.now() - run.start) / 1000); G.store.del(key);
      if (sec < 1) { G.refresh(); return; }
      await G.busy(el, async () => { await G.post(P('/study-logs'), { seconds: sec, startedAt: new Date(run.start).toISOString() }); G.toast(`${G.hm(Math.max(sec, 60))} 기록했어요`); G.refresh(); });
    },
    /* 일정 · 메모 */
    mo(el) { const [y, m] = S.cal.month.split('-').map(Number), d = new Date(y, m - 1 + Number(el.dataset.n), 1); S.cal.month = `${d.getFullYear()}-${G.pad(d.getMonth() + 1)}`; S.cal.sel = S.cal.month + '-01'; return go(true); },
    pickDay(el) { S.cal.sel = el.dataset.d; return go(true); },
    async memoAdd(el) { const t = $('#memoIn').value.trim(); if (!t) return G.toast('메모 내용을 입력해 주세요'); await G.busy(el, async () => { await G.post(P('/memos'), { date: S.cal.sel, content: t }); G.refresh(); }); },
    memoEdit(el) { const m = G.modal(`<h3>메모 수정</h3><textarea id="me" maxlength="500">${esc(el.dataset.c)}</textarea><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn o" data-close>취소</button><button class="btn" id="ok">저장</button></div>`); m.querySelector('#ok').onclick = e => G.busy(e.target, async () => { await G.patch(P('/memos/' + tid(el)), { content: m.querySelector('#me').value }); m.close(); G.refresh(); }); },
    async memoDel(el) { if (await G.confirm('이 메모를 삭제할까요?', '삭제')) { await G.del(P('/memos/' + tid(el))); G.refresh(); } },
    /* 과제 */
    pickTask(el) { S.aid = tid(el); S.pend = null; return go(true); },
    async pickSubFile() { const f = await G.pickFile(); if (!f) return; if (f.size > G.cfg.MAX_UPLOAD_MB * 1048576) return G.toast(`파일은 ${G.cfg.MAX_UPLOAD_MB}MB 이하만 올릴 수 있어요.`); S.pend = f; $('#selFile').innerHTML = `<div class="sel-file">📎 <b style="flex:1">${esc(f.name)}</b><span class="mut">${G.bytes(f.size)}</span></div>`; },
    async submitTask(el) {
      const note = $('#subNote').value.trim(), f = S.pend; if (!f && !note) return G.toast('파일을 선택하거나 메모를 적어 주세요');
      await G.busy(el, async () => { let up = {}; if (f) up = await G.upload(S.sid, f, 'submission'); await G.post(P(`/assignments/${tid(el)}/submissions`), { fileKey: up.fileKey, fileName: up.fileName, fileSize: up.size, note }); G.toast('제출했어요 ✅'); S.pend = null; G.refresh(); });
    },
    async delSub(el) { if (await G.confirm('이 제출 버전을 삭제할까요?', '삭제')) { await G.del(P('/submissions/' + tid(el))); G.refresh(); } },
    dlSub: el => G.busy(el, () => G.download(P(`/submissions/${tid(el)}/download-url`))),
    async toggleFb(el) { const box = el.dataset.t === 'file' ? el.closest('.card').querySelector('.cbox') : el.closest('.dayb').querySelector('.cbox'); if (!box.hidden) { box.hidden = true; return; } await loadComments(box); },
    async cmAdd(el) { const box = el.closest('.cbox'), ta = box.querySelector('textarea'), v = ta.value.trim(); if (!v) return G.toast('댓글 내용을 입력해 주세요'); await G.busy(el, async () => { await G.post(P('/comments'), { targetType: box.dataset.t, targetId: Number(box.dataset.i), content: v }); await loadComments(box); }); },
    cmEdit(el) { const box = el.closest('.cbox'), m = G.modal(`<h3>댓글 수정</h3><textarea id="ce" maxlength="1000">${esc(el.dataset.c)}</textarea><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn o" data-close>취소</button><button class="btn" id="ok">저장</button></div>`); m.querySelector('#ok').onclick = e => G.busy(e.target, async () => { await G.patch(P('/comments/' + tid(el)), { content: m.querySelector('#ce').value }); m.close(); await loadComments(box); }); },
    async cmDel(el) { const box = el.closest('.cbox'); if (await G.confirm('이 댓글을 삭제할까요?', '삭제')) { await G.del(P('/comments/' + tid(el))); await loadComments(box); } },
    /* 자료실 */
    fileType(el) { S.files.type = el.dataset.t; return go(true); },
    fileNew() { fileForm(null); }, fileEdit(el) { fileForm((G._files || []).find(f => f.id === tid(el))); },
    async fileDel(el) { if (await G.confirm('이 자료를 삭제할까요?', '삭제')) { await G.del(P('/files/' + tid(el))); G.refresh(); } },
    dlFile: el => G.busy(el, () => G.download(P(`/files/${tid(el)}/download-url`))),
    /* 체크리스트 */
    async pAdd(el) { const i = $('#pIn'), t = i.value.trim(); if (!t) return G.toast('학습 주제를 입력해 주세요'); await G.busy(el, async () => { await G.post(P('/checklist/personal'), { title: t }); G.refresh(); }); },
    async pToggle(el) { await G.patch(P('/checklist/personal/' + tid(el)), { done: el.checked }); G.refresh(); },
    async pMove(el) { const ids = [...document.querySelectorAll('#pList .ck[draggable]')].map(r => Number(r.dataset.id)), i = ids.indexOf(tid(el)), j = i + Number(el.dataset.n); if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; await G.put(P('/checklist/personal/order'), { ids: ids.concat(G._todo.personal.filter(x => x.done).map(x => x.id)) }); G.refresh(); },
    pEdit(el) { const m = G.modal(`<h3>항목 수정</h3><label for="a">학습 주제</label><input id="a" type="text" maxlength="60" value="${esc(el.dataset.t)}"><label for="b">메모</label><input id="b" type="text" maxlength="300" value="${esc(el.dataset.m)}"><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn o" data-close>취소</button><button class="btn" id="ok">저장</button></div>`); m.querySelector('#ok').onclick = e => G.busy(e.target, async () => { await G.patch(P('/checklist/personal/' + tid(el)), { title: m.querySelector('#a').value, memo: m.querySelector('#b').value }); m.close(); G.refresh(); }); },
    async pDel(el) { await G.del(P('/checklist/personal/' + tid(el))); G.refresh(); },
    async sToggle(el) { await G.put(P(`/checklist/shared/${tid(el)}/check`), { done: el.checked }); G.refresh(); },
    /* 리포트 */
    wk(el) { const n = Number(el.dataset.n); S.week = n === 0 ? G.monday(G.today()) : G.addDays(S.week, n); return go(true); }
  });
  function fileForm(f) {
    const edit = !!f, link = edit ? f.type === 'link' : false; let pick = null;
    const m = G.modal(`<h3>${edit ? '자료 수정' : '자료 올리기'}</h3>
      ${edit ? '' : `<div class="chips" style="margin:10px 0"><button class="chip on" data-k="file">파일</button><button class="chip" data-k="link">링크</button></div>`}
      <label for="ft">자료 이름</label><input id="ft" type="text" maxlength="80" value="${esc(edit ? f.title : '')}">
      <div id="fFile" ${link ? 'hidden' : ''}><div class="drop" id="fDrop" role="button" tabindex="0">📎 ${edit ? '다른 파일로 바꾸려면 선택해 주세요 (선택)' : '파일을 선택해 주세요 (50MB 이하)'}</div><div id="fSel"></div></div>
      <div id="fLink" ${link ? '' : 'hidden'}><label for="fu">링크 주소</label><input id="fu" type="text" placeholder="https://" value="${esc(edit && link ? f.url : '')}"></div>
      <label for="fd">설명 (선택)</label><textarea id="fd" maxlength="500">${esc(edit ? f.description : '')}</textarea>
      <div id="ferr" class="mut" style="color:#d2453d;min-height:18px" role="alert"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn o" data-close>취소</button><button class="btn" id="fok">${edit ? '저장' : '올리기'}</button></div>`);
    let kind = link ? 'link' : 'file';
    m.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { kind = b.dataset.k; m.querySelectorAll('[data-k]').forEach(x => x.classList.toggle('on', x === b)); m.querySelector('#fFile').hidden = kind === 'link'; m.querySelector('#fLink').hidden = kind !== 'link'; });
    m.querySelector('#fDrop').onclick = async () => { const x = await G.pickFile(); if (!x) return; if (x.size > G.cfg.MAX_UPLOAD_MB * 1048576) { m.querySelector('#ferr').textContent = `파일은 ${G.cfg.MAX_UPLOAD_MB}MB 이하만 올릴 수 있어요.`; return; } pick = x; m.querySelector('#fSel').innerHTML = `<div class="sel-file">📎 <b style="flex:1">${esc(x.name)}</b><span class="mut">${G.bytes(x.size)}</span></div>`; const t = m.querySelector('#ft'); if (!t.value.trim()) t.value = x.name; };
    m.querySelector('#fok').onclick = ev => G.busy(ev.target, async () => {
      const err = m.querySelector('#ferr'); err.textContent = '';
      const body = { title: m.querySelector('#ft').value, description: m.querySelector('#fd').value };
      try {
        if (kind === 'link') { body.type = 'link'; body.url = m.querySelector('#fu').value.trim(); }
        else { body.type = 'file'; if (pick) { const up = await G.upload(S.sid, pick, 'file'); Object.assign(body, { fileKey: up.fileKey, fileName: up.fileName, size: up.size }); } else if (!edit) throw new Error('파일을 선택해 주세요.'); }
        if (edit) await G.patch(P('/files/' + f.id), body); else await G.post(P('/files'), body);
        m.close(); G.toast(edit ? '수정했어요' : '올렸어요'); G.refresh();
      } catch (e) { err.textContent = e.message; }
    });
  }
  document.addEventListener('click', e => { const p = $('#pop'); if (p && !p.hidden && !e.target.closest('.bellw')) p.hidden = true; });

  /* 댓글 @언급 자동완성: '@'를 치면 스터디원 이름이 버튼으로 떠요. 누르면 '@이름 '이 들어가요.
     (알림은 서버가 보내요. 이름을 직접 정확히 써도 똑같이 알림이 가요) */
  function mentionBox(ta) {
    const anchor = ta.closest('.row') || ta, old = anchor.nextElementSibling && anchor.nextElementSibling.classList.contains('mnt') ? anchor.nextElementSibling : null;
    const m = ta.value.slice(0, ta.selectionStart).match(/@([^\s@]*)$/);
    const list = m ? (S.members || []).filter(x => x.userId !== S.me.id && x.name.startsWith(m[1])).slice(0, 8) : [];
    if (!list.length) { if (old) old.remove(); return; }
    const box = old || document.createElement('div');
    box.className = 'mnt'; box._ta = ta;
    box.innerHTML = list.map(x => `<button type="button" data-mn="${esc(x.name)}">@${esc(x.name)}</button>`).join('');
    if (!old) anchor.insertAdjacentElement('afterend', box);
  }
  document.addEventListener('input', e => { if (e.target.matches('.cbox textarea, #ce')) mentionBox(e.target); });
  document.addEventListener('mousedown', e => { if (e.target.closest('[data-mn]')) e.preventDefault(); }); // 입력창 포커스 유지
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-mn]'); if (!b) return;
    const box = b.closest('.mnt'), ta = box._ta, pos = ta.selectionStart, before = ta.value.slice(0, pos).replace(/@([^\s@]*)$/, '@' + b.dataset.mn + ' ');
    ta.value = before + ta.value.slice(pos); ta.focus(); ta.setSelectionRange(before.length, before.length); box.remove();
  });

  G.start = boot;
})();
