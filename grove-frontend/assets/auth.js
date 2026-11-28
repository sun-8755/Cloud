/* 그로브 로그인 화면 (index.html) — 로그인 · 회원가입 · 스터디 개설 · 코드 입장
   한 번 로그인하면, 이 스터디에서 내 역할(스터디장/스터디원)에 맞는 HTML로 이동해요. */
(function () {
  'use strict';
  const R = document.getElementById('root'), esc = G.esc, q = new URLSearchParams(location.search);
  const codeFromUrl = (q.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const $ = (s, el) => (el || document).querySelector(s);

  function shell(inner) {
    R.innerHTML = `<div class="lg"><div>
      <div class="logo" style="font-size:26px"><b>🌱</b>그로브 <small>GROVE</small></div>
      <span class="tag" style="align-self:flex-start">우리의 공부가 자라는 곳</span><h1>혼자보다 멀리,<br>함께라서 꾸준히.</h1>
      <p class="mut" style="font-size:16px">일정을 나누고, 몰입을 쌓고, 서로의 성장을 응원해요.<br>스터디의 모든 순간을 그로브에서.</p>
      <div style="margin-top:8px">${G.sprout(150, 34)}</div>
    </div><div>${inner}</div></div>`;
  }
  const pwBox = ac => `<div style="position:relative"><input id="pw" type="password" autocomplete="${ac}" style="padding-right:64px"><button type="button" class="btn o" data-act="eye" aria-pressed="false" style="position:absolute;right:4px;top:4px;padding:5px 10px">보기</button></div>`;
  const note = (kind, html) => `<div class="box ${kind}" role="alert">${html}</div>`;
  const demoHint = () => G.cfg.USE_MOCK ? `<div class="box info" style="font-size:12px"><b>연습용 서버로 동작 중이에요</b>스터디장 <code>minseo.kim@campus.ac.kr</code> · 스터디원 <code>jihun.lee@campus.ac.kr</code><br>비밀번호 <code>grove1234</code> · 스터디 코드 <code>CLOUD7</code><br>승인 대기 예시: <code>haneul.jung@campus.ac.kr</code><br><button class="lk" type="button" data-act="fillDemo" data-e="minseo.kim@campus.ac.kr">스터디장 계정 채우기</button> · <button class="lk" type="button" data-act="fillDemo" data-e="jihun.lee@campus.ac.kr">스터디원 계정 채우기</button><br><button class="lk" type="button" data-act="resetDemo">연습 데이터 처음으로 되돌리기</button></div>` : '';

  /* ---------- 로그인 ---------- */
  function loginView(msg, email) {
    const s = G.session();
    shell(`<form id="f" novalidate>
      <h1>다시 만나 반가워요!</h1>
      <p class="mut" style="margin:0 0 6px">오늘도 함께 한 뼘 더 자라볼까요?</p>
      ${q.get('expired') ? note('warn', '로그인 시간이 지났어요. 다시 로그인해 주세요.') : ''}${q.get('removed') ? note('warn', '이 스터디에서 퇴출되었거나 스터디가 삭제되었어요. 알림에서 확인해 주세요.') : ''}
      ${msg || ''}
      ${s && s.user ? `<div class="box info" style="font-size:13px"><b>${esc(s.user.name)}님으로 로그인되어 있어요</b><button class="lk" type="button" data-act="continue">내 스터디 보기</button></div>` : ''}
      <label for="em">이메일 (아이디)</label><input id="em" type="email" autocomplete="username" value="${esc(email || (s && s.user ? s.user.email : ''))}">
      <label for="pw">비밀번호</label>${pwBox("current-password")}
      <label for="cd">스터디 코드 ${codeFromUrl ? '(QR로 입력됐어요)' : '(비우면 내 스터디 목록으로 가요)'}</label><input id="cd" type="text" maxlength="6" autocapitalize="characters" style="letter-spacing:4px;font-weight:700" value="${esc(codeFromUrl)}">
      <div id="err" class="mut" style="color:#d2453d;min-height:20px;margin-top:6px" role="alert"></div>
      <button class="btn" style="width:100%;margin-top:6px">로그인 →</button>
      <div class="row" style="margin-top:12px"><button class="btn o" style="flex:1" type="button" data-act="signupView">회원가입</button><button class="btn o" style="flex:1" type="button" data-act="createView">스터디 개설</button></div>
      <p class="mut" style="font-size:12px;margin-top:14px">처음 입장하는 스터디는 스터디장의 승인이 필요하고, 승인 후에는 코드만으로 입장할 수 있어요.</p>${demoHint()}</form>`);
    $('#cd').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    $('#f').onsubmit = async e => {
      e.preventDefault(); const err = $('#err'); err.textContent = '';
      const email = $('#em').value.trim(), pw = $('#pw').value.trim(), code = $('#cd').value.trim();
      if (!email || !pw) { err.textContent = '이메일과 비밀번호를 입력해 주세요.'; return; }
      if (code && code.length !== 6) { err.textContent = '스터디 코드는 6자리예요.'; return; }
      try { const r = await G.post('/auth/login', { email, password: pw }); G.setSession(r); if (code) await enter(code); else studiesView(); }
      catch (er) { err.textContent = er.message; }
    };
  }

  /* 코드로 입장: 이미 승인된 사람은 바로 입장, 처음이면 가입 요청 */
  async function enter(code) {
    const r = await G.post('/studies/enter', { code });
    if (r.status === 'member') { G.setStudy({ id: r.study.id, role: r.role, name: r.study.name }); location.href = G.pageFor(r.role); return; }
    const first = r.status === 'requested';
    studiesView(note('ok', `<b>'${esc(r.study.name)}' ${first ? '가입 요청을 보냈어요' : '승인을 기다리는 중이에요'}</b>스터디장이 승인하면 같은 코드로 바로 입장할 수 있어요.`));
  }

  /* ---------- 내 스터디 목록 ---------- */
  async function studiesView(msg) {
    const s = G.session(); if (!s) return loginView();
    let list = []; try { list = await G.get('/me/studies'); } catch (e) { return loginView(note('warn', esc(e.message))); }
    shell(`<div style="max-width:440px;width:100%;margin:auto;padding:24px">
      <h2 style="font-size:22px;margin-bottom:4px">${esc(s.user.name)}님의 스터디</h2>
      <p class="mut" style="margin:0 0 12px">들어갈 스터디를 골라 주세요.</p>${msg || ''}
      ${list.length ? list.map(x => `<div class="card flat row sp" style="margin-bottom:10px"><div><b>${esc(x.name)}</b> <span class="tag ${x.role === 'leader' ? '' : 'g'}">${x.role === 'leader' ? '스터디장' : '스터디원'}</span><div class="mut">코드 ${esc(x.code)} · ${x.memberCount}/${x.maxMembers}명</div></div><button class="btn sm" data-act="go" data-id="${x.id}">입장</button></div>`).join('') : '<div class="empty">아직 들어간 스터디가 없어요.<br>아래에서 코드를 입력하거나 새 스터디를 만들어 보세요.</div>'}
      <label for="cd2">다른 스터디 코드로 입장</label>
      <div class="row"><input id="cd2" type="text" maxlength="6" style="letter-spacing:4px;font-weight:700"><button class="btn" data-act="enter2">입장</button></div>
      <div id="err" class="mut" style="color:#d2453d;min-height:20px" role="alert"></div>
      <div class="row" style="margin-top:10px"><button class="btn o" style="flex:1" data-act="createView">스터디 개설</button><button class="btn o" style="flex:1" data-act="logout">로그아웃</button></div></div>`);
    $('#cd2').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    G._studies = list;
  }

  /* ---------- 회원가입 ---------- */
  function signupView() {
    shell(`<form id="f" novalidate>
      <h2 style="font-size:22px;margin-bottom:4px">회원가입</h2><p class="mut" style="margin:0 0 6px">이메일이 곧 아이디예요.</p>
      <label for="em">이메일 (필수)</label><input id="em" type="email" autocomplete="username">
      <label for="pw">비밀번호 (필수, 8자 이상)</label>${pwBox("new-password")}
      <label for="nm">이름 (필수)</label><input id="nm" type="text" maxlength="10">
      <label for="bio">한 줄 소개 (선택)</label><input id="bio" type="text" maxlength="40">
      <div id="err" class="mut" style="color:#d2453d;min-height:20px;margin-top:6px" role="alert"></div>
      <button class="btn" style="width:100%;margin-top:6px">가입하기</button>
      <button class="btn o" style="width:100%;margin-top:8px" type="button" data-act="loginView">로그인으로 돌아가기</button></form>`);
    $('#f').onsubmit = async e => {
      e.preventDefault(); const err = $('#err'); err.textContent = '';
      try {
        const r = await G.post('/auth/signup', { email: $('#em').value.trim(), password: $('#pw').value, name: $('#nm').value.trim(), bio: $('#bio').value.trim() });
        G.setSession(r); G.toast('가입이 완료됐어요!'); if (codeFromUrl) { try { await enter(codeFromUrl); return; } catch (x) { /* 목록으로 */ } } studiesView();
      } catch (er) { err.textContent = er.message; }
    };
  }

  /* ---------- 스터디 개설 (로그인이 필요해요) ---------- */
  function createView() {
    const s = G.session(); if (!s) { loginView(note('warn', '스터디를 만들려면 먼저 이메일과 비밀번호를 입력해 로그인해 주세요. (코드는 비워 두세요)')); return; }
    const m = G.modal(`<h3>스터디 개설</h3><p class="mut" style="margin:4px 0 0">만든 사람이 스터디장이 돼요. 한 계정당 최대 3개까지 만들 수 있어요.</p>
      <label for="sn">스터디 이름</label><input id="sn" type="text" maxlength="20">
      <label for="sm">최대 인원 (2~10명)</label><input id="sm" type="number" min="2" max="10" value="10">
      <label for="sd">목표 또는 소개글</label><textarea id="sd" maxlength="200"></textarea>
      <div id="cerr" class="mut" style="color:#d2453d;min-height:20px" role="alert"></div>
      <div class="row" style="justify-content:flex-end"><button class="btn o" data-close>취소</button><button class="btn" id="mk">만들기</button></div>`);
    m.querySelector('#mk').onclick = async ev => {
      const err = m.querySelector('#cerr'); err.textContent = '';
      try {
        ev.target.disabled = true;
        const st = await G.post('/studies', { name: m.querySelector('#sn').value, maxMembers: Number(m.querySelector('#sm').value), description: m.querySelector('#sd').value });
        m.close(); G.setStudy({ id: st.id, role: 'leader', name: st.name }); created(st);
      } catch (er) { err.textContent = er.message; ev.target.disabled = false; }
    };
  }
  async function created(st) {
    const link = G.joinLink(st.code), svg = await G.qr(link, 150);
    const m = G.modal(`<h3>스터디가 만들어졌어요 🎉</h3><p class="mut" style="margin:4px 0">이 코드는 영구적이에요. 스터디원에게 공유해 주세요.</p>
      <div class="code">${esc(st.code)}</div>
      <div style="text-align:center">${svg || '<span class="mut">QR은 인터넷에 연결되면 보여요.</span>'}<div class="mut" style="margin-top:4px">QR을 찍으면 코드가 입력된 로그인 화면으로 와요</div></div>
      <div class="row" style="margin-top:14px"><button class="btn o" style="flex:1" data-act="copyCode" data-v="${esc(st.code)}">코드 복사</button><button class="btn o" style="flex:1" data-act="copyCode" data-v="${esc(link)}">링크 복사</button></div>
      <button class="btn" style="width:100%;margin-top:10px" data-act="goLeader">스터디 입장하기</button>`);
    G._created = m;
  }

  /* ---------- 버튼 동작 ---------- */
  Object.assign(G.ACT, {
    signupView: signupView, loginView: () => loginView(), createView: createView, continue: () => studiesView(),
    logout() { G.setSession(null); G.setStudy(null); loginView(); },
    go(el) { const x = (G._studies || []).find(s => s.id == el.dataset.id); if (!x) return; G.setStudy({ id: x.id, role: x.role, name: x.name }); location.href = G.pageFor(x.role); },
    async enter2() { const err = $('#err'); err.textContent = ''; const c = $('#cd2').value.trim(); if (c.length !== 6) { err.textContent = '스터디 코드는 6자리예요.'; return; } try { await enter(c); } catch (e) { err.textContent = e.message; } },
    goLeader() { location.href = 'leader.html'; },
    async copyCode(el) { try { await navigator.clipboard.writeText(el.dataset.v); G.toast('복사했어요'); } catch (e) { G.toast('복사하지 못했어요. 직접 선택해서 복사해 주세요.'); } },
    eye(el) { const i = $('#pw'), show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.textContent = show ? '숨기기' : '보기'; el.setAttribute('aria-pressed', show); },
    fillDemo(el) { $('#em').value = el.dataset.e; $('#pw').value = 'grove1234'; $('#cd').value = 'CLOUD7'; },
    resetDemo() { if (window.GroveMock) { window.GroveMock.reset(); G.setSession(null); G.setStudy(null); G.toast('연습 데이터를 처음으로 되돌렸어요'); loginView(); } }
  });

  /* 시작: 이미 로그인한 상태에서 QR(코드 있음)로 들어오면 바로 입장 시도 */
  loginView();
})();
