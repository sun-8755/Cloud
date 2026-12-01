/* ============================================================
   그로브 스터디장 전용 화면 (leader.js) — leader.html 에서만 불러와요.
   member.html 에는 이 파일이 없어서, 스터디원 화면에는 이 코드 자체가 전달되지 않아요.
   (그래도 진짜 보안은 서버가 해요. 스터디원이 직접 API를 호출해도 서버가 403으로 막아요.)
   ============================================================ */
(function () {
  'use strict';
  const esc = G.esc, S = G.state, A = G.ACT, E = G.ext;
  const P = p => `/studies/${S.sid}${p}`, id = el => Number(el.dataset.id), $ = (s, el) => (el || document).querySelector(s);
  const cache = { ev: {}, asg: {} };

  /* 공통 입력 대화상자: 칸 목록을 주면 폼을 만들어 줘요 */
  function form(title, fields, okText, onOk, intro) {
    const html = fields.map(f => {
      const i = 'f_' + f.k, v = esc(f.value == null ? '' : f.value);
      if (f.type === 'textarea') return `<label for="${i}">${f.label}</label><textarea id="${i}" maxlength="${f.max || 500}" placeholder="${esc(f.ph || '')}">${v}</textarea>`;
      if (f.type === 'select') return `<label for="${i}">${f.label}</label><select id="${i}" style="width:100%;padding:9px">${f.opts.map(o => `<option ${o === f.value ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
      if (f.type === 'check') return `<label class="row" style="color:var(--tx);font-size:13px;margin-top:12px"><input type="checkbox" id="${i}" ${f.value ? 'checked' : ''}> ${f.label}</label>`;
      return `<label for="${i}">${f.label}</label><input id="${i}" type="${f.type || 'text'}" maxlength="${f.max || 80}" value="${v}" placeholder="${esc(f.ph || '')}">`;
    }).join('');
    const m = G.modal(`<h3>${title}</h3>${intro ? `<p class="mut" style="margin:4px 0 0">${intro}</p>` : ''}${html}<div id="ferr" class="mut" style="color:#d2453d;min-height:20px" role="alert"></div><div class="row" style="justify-content:flex-end"><button class="btn o" data-close>취소</button><button class="btn" id="ok">${okText}</button></div>`);
    m.querySelector('#ok').onclick = async e => {
      const v = {}; fields.forEach(f => { const el = m.querySelector('#f_' + f.k); v[f.k] = f.type === 'check' ? el.checked : el.value; });
      e.target.disabled = true; try { await onOk(v); m.close(); G.refresh(); } catch (er) { m.querySelector('#ferr').textContent = er.message; e.target.disabled = false; }
    };
  }
  const btn = (act, label, extra) => `<button class="btn o sm" data-act="${act}" ${extra || ''}>${label}</button>`;

  /* ---------- 끼워 넣는 자리(hook): app.js 가 화면을 그릴 때 불러 가요 ---------- */
  E.nav = [['alerts', '🔔', '참여 현황']];
  E.afterBoot = async () => { try { G.setDot((await G.get(P('/join-requests'))).length); } catch (e) { /* 무시 */ } };
  E.homeExtra = d => `<div class="card"><h2>스터디장 요약</h2><div class="row sp" style="margin-top:8px"><span>가입 승인 대기</span><b>${d.leader.pendingRequests}명</b></div><div class="row sp"><span>참여 저하 알림</span><b class="${d.leader.alerts ? 'sev-high' : ''}">${d.leader.alerts}명</b></div><a href="#alerts" class="lk">참여 현황 보기</a></div>`;
  E.calNew = sel => `<button class="btn" data-act="evNew" data-d="${sel}">+ 일정 추가</button>`;
  E.calEventAdmin = e => { cache.ev[e.id] = e; return (G.needAttend(e) ? btn('evRoster', '출석 현황', `data-id="${e.id}"`) : '') + btn('evEdit', '수정', `data-id="${e.id}"`) + btn('evDel', '삭제', `data-id="${e.id}"`); };
  E.asgNew = () => `<button class="btn" data-act="asgNew">+ 과제 등록</button>`;
  E.asgActions = a => { cache.asg[a.id] = a; return btn('asgEdit', '수정', `data-id="${a.id}"`) + btn('asgDel', '삭제', `data-id="${a.id}"`); };
  E.asgStatus = r => r.status ? `<div class="card"><div class="row sp"><h2>제출 현황 <span class="mut">(스터디장만 보여요)</span></h2><span class="mut">${r.submittedCount}/${r.total}명</span></div>
    ${r.assignment.closed ? '' : '<div class="mut" style="margin:4px 0">마감 전이라 누가 냈는지만 볼 수 있고, 내용은 마감 후에 열려요.</div>'}
    <table class="tbl"><tr><th>이름</th><th>상태</th><th>제출 횟수</th><th>최근 제출</th></tr>${r.status.map(x => `<tr><td>${esc(x.name)}</td><td><span class="tag ${x.submitted ? 'g' : 'a'}">${x.submitted ? '제출' : '미제출'}</span></td><td>${x.versions}</td><td>${x.latestAt ? G.dt(x.latestAt) : '-'}</td></tr>`).join('')}</table></div>` : '';
  E.noticeNew = () => `<button class="btn" data-act="ntNew">+ 공지 작성</button>`;
  E.noticeActions = n => btn('ntPin', n.pinned ? '고정 해제' : '📌 고정', `data-id="${n.id}" data-p="${n.pinned ? 0 : 1}"`) + btn('ntEdit', '수정', `data-id="${n.id}"`) + btn('ntDel', '삭제', `data-id="${n.id}"`);
  E.sharedNew = () => btn('shNew', '+ 항목 추가');
  E.sharedActions = i => `<button class="mv" data-act="shEdit" data-id="${i.id}">수정</button><button class="mv" data-act="shDel" data-id="${i.id}">삭제</button>`;
  E.sharedWho = i => i.doneBy && i.doneBy.length ? ` · ${esc(i.doneBy.join(', '))}` : '';
  E.reportMembers = r => r.members ? `<div class="card" style="margin-top:18px"><h2>스터디원별 현황 <span class="mut">(스터디장만 보여요)</span></h2><table class="tbl"><tr><th>이름</th><th>출석</th><th>과제</th><th>공부 시간</th><th>공용 체크</th></tr>${r.members.map(x => `<tr><td>${esc(x.name)}</td><td>${x.attendance.rate == null ? '-' : x.attendance.rate + '%'} <span class="mut">(${x.attendance.attended}/${x.attendance.meetings})</span></td><td>${x.assignments.submitted}/${x.assignments.total}</td><td>${G.hm(x.studySeconds)}</td><td>${x.checklist.sharedDone}/${x.checklist.sharedTotal}</td></tr>`).join('')}</table></div>` : '';
  E.memberPanelTop = () => '<div id="reqBox"></div>';
  E.memberRowAction = m => m.role === 'leader' ? '' : `<button class="btn o sm" data-act="transfer" data-id="${m.userId}" data-n="${esc(m.name)}">양도</button><button class="btn o sm" style="color:#d2453d" data-act="kick" data-id="${m.userId}" data-n="${esc(m.name)}">퇴출</button>`;
  E.memberPanelBottom = () => '<div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)"><div class="mut" style="margin-bottom:6px">위험 구역</div><button class="btn o" style="color:#d2453d" data-act="delStudy">스터디 삭제</button></div>';

  /* 스터디 설정 창이 열리면 가입 요청을 불러와요 */
  const _panel = A.members;
  A.members = async function () { await _panel(); loadReq(); };
  async function loadReq() {
    const box = $('#reqBox'); if (!box) return; const l = await G.get(P('/join-requests')); G.setDot(l.length);
    box.innerHTML = l.length ? `<h3 style="margin-top:16px">가입 요청 ${l.length}건 <span class="mut">(처음 한 번만 승인하면 돼요)</span></h3>${l.map(x => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)"><span class="av">${esc(x.name.slice(0, 1))}</span><div style="flex:1;min-width:0"><b>${esc(x.name)}</b><div class="mut" style="overflow:hidden;text-overflow:ellipsis">${esc(x.email)}${x.bio ? ' · ' + esc(x.bio) : ''}</div></div><button class="btn sm" data-act="approve" data-id="${x.userId}">승인</button><button class="btn o sm" data-act="reject" data-id="${x.userId}">거절</button></div>`).join('')}` : '';
  }

  /* ---------- 참여 현황 (참여 저하 알림) ---------- */
  G.pages.alerts = async function (el) {
    const l = await G.get(P('/alerts'));
    el.innerHTML = `<div class="head"><div><h1>참여 현황</h1><div class="mut">최근 2주 출석률 50% 미만 · 연속 2회 결석 · 최근 마감 과제 미제출 · 7일간 학습 기록 없음 중 하나라도 해당되면 표시돼요.</div></div></div>
    <div class="stack">${l.length ? l.map(x => `<div class="card"><div class="row sp wrap"><div><b style="font-size:16px">${esc(x.name)}</b> <span class="${x.severity === 'high' ? 'sev-high' : 'sev-mid'}">${x.severity === 'high' ? '관심 필요' : '살펴보기'}</span></div><button class="btn sm" data-act="nudge" data-id="${x.userId}" data-n="${esc(x.name)}">응원 메시지 보내기</button></div><ul style="margin:8px 0 0;padding-left:18px">${x.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>`).join('') : '<div class="card"><div class="empty">모두 잘 참여하고 있어요 🌱</div></div>'}</div>`;
  };

  /* ---------- 버튼 동작 ---------- */
  const evFields = e => [{ k: 'title', label: '일정 제목', value: e && e.title, max: 40 }, { k: 'date', label: '날짜', type: 'date', value: e ? e.date : G.today() }, { k: 'startTime', label: '시작 시간 (선택)', type: 'time', value: e ? e.startTime : '' }, { k: 'endTime', label: '종료 시간 (선택)', type: 'time', value: e ? e.endTime : '' }, { k: 'place', label: '장소', value: e && e.place, ph: '예: 온라인 · 화상 회의실' }, { k: 'description', label: '설명 (선택)', type: 'textarea', value: e && e.description, max: 300 }, { k: 'attendanceRequired', label: '출석 체크가 필요한 일정 (끄면 출석 버튼이 없고 출석률에도 안 들어가요)', type: 'check', value: e ? G.needAttend(e) : true }];
  const asgFields = a => [{ k: 'title', label: '과제 제목', value: a && a.title, max: 60 }, { k: 'dueAt', label: '마감 일시', type: 'datetime-local', value: a ? G.local(a.dueAt) : G.addDays(G.today(), 7) + 'T23:59' }, { k: 'description', label: '설명', type: 'textarea', value: a && a.description, max: 3000 }, { k: 'cautions', label: '주의사항 (선택)', type: 'textarea', value: a && a.cautions, max: 1000, ph: '예: 개인정보가 보이지 않게 가려서 올려 주세요.' }];
  const asgBody = v => ({ title: v.title, description: v.description, cautions: v.cautions, dueAt: v.dueAt ? new Date(v.dueAt).toISOString() : '' });
  Object.assign(A, {
    evNew(el) { form('일정 추가', evFields(null), '추가', v => G.post(P('/events'), v)); },
    evEdit(el) { const e = cache.ev[id(el)]; form('일정 수정', evFields(e), '저장', v => G.patch(P('/events/' + e.id), v)); },
    async evDel(el) { if (await G.confirm('이 일정을 삭제할까요? 출석 기록도 함께 지워져요.', '삭제')) { await G.del(P('/events/' + id(el))); G.refresh(); } },
    async evRoster(el) { const l = await G.get(P(`/events/${id(el)}/attendance`)); G.modal(`<h3>출석 현황 · ${esc(cache.ev[id(el)].title)}</h3><table class="tbl"><tr><th>이름</th><th>상태</th><th>시각</th></tr>${l.map(x => `<tr><td>${esc(x.name)}</td><td><span class="tag ${x.attended ? 'g' : 'a'}">${x.attended ? '출석' : '미출석'}</span></td><td>${x.at ? G.dt(x.at) : '-'}</td></tr>`).join('')}</table><button class="btn o" style="width:100%;margin-top:12px" data-close>닫기</button>`, { noFocus: true }); },
    asgNew() { form('과제 등록', asgFields(null), '등록', v => G.post(P('/assignments'), asgBody(v)), '등록하면 스터디원에게 알림이 가요.'); },
    asgEdit(el) { const a = cache.asg[id(el)]; form('과제 수정', asgFields(a), '저장', v => G.patch(P('/assignments/' + a.id), asgBody(v))); },
    async asgDel(el) { if (await G.confirm('이 과제를 삭제할까요? 제출물과 피드백도 함께 지워져요.', '삭제')) { await G.del(P('/assignments/' + id(el))); S.aid = null; G.refresh(); } },
    ntNew() { form('공지 작성', [{ k: 'title', label: '제목', max: 60 }, { k: 'category', label: '종류', type: 'select', opts: ['안내', '중요'] }, { k: 'content', label: '내용', type: 'textarea', max: 3000 }, { k: 'pinned', label: '맨 위에 고정', type: 'check' }], '등록', v => G.post(P('/notices'), v)); },
    ntEdit(el) { const n = (G._notices || []).find(x => x.id === id(el)); form('공지 수정', [{ k: 'title', label: '제목', value: n.title, max: 60 }, { k: 'category', label: '종류', type: 'select', opts: ['안내', '중요'], value: n.category }, { k: 'content', label: '내용', type: 'textarea', value: n.content, max: 3000 }, { k: 'pinned', label: '맨 위에 고정', type: 'check', value: n.pinned }], '저장', v => G.patch(P('/notices/' + n.id), v)); },
    async ntPin(el) { await G.patch(P('/notices/' + id(el)), { pinned: el.dataset.p === '1' }); G.toast(el.dataset.p === '1' ? '맨 위에 고정했어요' : '고정을 해제했어요'); G.refresh(); },
    async ntDel(el) { if (await G.confirm('이 공지를 삭제할까요?', '삭제')) { await G.del(P('/notices/' + id(el))); G.refresh(); } },
    shNew() { form('공용 항목 추가', [{ k: 'title', label: '학습 주제', max: 60 }, { k: 'due', label: '목표일 (선택)', type: 'date' }, { k: 'memo', label: '메모 (선택)', max: 300 }], '추가', v => G.post(P('/checklist/shared'), { title: v.title, due: v.due || null, memo: v.memo })); },
    shEdit(el) { const i = G._todo.shared.find(x => x.id === id(el)); form('공용 항목 수정', [{ k: 'title', label: '학습 주제', value: i.title, max: 60 }, { k: 'due', label: '목표일 (선택)', type: 'date', value: i.due || '' }, { k: 'memo', label: '메모 (선택)', value: i.memo, max: 300 }], '저장', v => G.patch(P('/checklist/shared/' + i.id), { title: v.title, due: v.due || null, memo: v.memo })); },
    async shDel(el) { if (await G.confirm('이 공용 항목을 삭제할까요? 모두의 체크 기록도 지워져요.', '삭제')) { await G.del(P('/checklist/shared/' + id(el))); G.refresh(); } },
    async approve(el) { await G.busy(el, async () => { await G.post(P(`/join-requests/${id(el)}/approve`)); G.toast('승인했어요'); await G.reopenPanel(); loadReq(); S.members = await G.get(P('/members')); }); },
    async reject(el) { if (await G.confirm('이 가입 요청을 거절할까요?', '거절')) { await G.post(P(`/join-requests/${id(el)}/reject`)); await G.reopenPanel(); loadReq(); } },
    async transfer(el) {
      if (!(await G.confirm(`${el.dataset.n}님에게 스터디장을 양도할까요? 양도하면 나는 스터디원이 돼요.`, '양도'))) return;
      await G.post(P('/transfer-leader'), { userId: id(el) }); G.setStudy({ id: S.sid, role: 'member', name: S.study.name }); G.toast('스터디장을 양도했어요'); setTimeout(() => { location.href = 'member.html'; }, 700);
    },
    async kick(el) {
      if (!(await G.confirm(`${el.dataset.n}님을 스터디에서 퇴출할까요? 이 스터디원의 개인 체크리스트와 공용 체크 기록이 지워지고, 다시 들어오려면 승인이 필요해요.`, '퇴출'))) return;
      await G.del(P('/members/' + id(el))); G.toast(`${el.dataset.n}님을 퇴출했어요`); await G.reopenPanel(); G.refresh();
    },
    delStudy() {
      const name = S.study.name, m = G.modal(`<h3 style="color:#d2453d">스터디 삭제</h3><p>'<b>${esc(name)}</b>' 스터디의 일정, 출석, 과제, 제출물, 자료, 공지, 체크리스트가 <b>모두 영구 삭제</b>되고 되돌릴 수 없어요. 스터디원은 모두 스터디에서 나가게 돼요.</p><label for="dn">계속하려면 스터디 이름을 그대로 입력해 주세요</label><input id="dn" type="text" autocomplete="off"><div id="derr" class="mut" style="color:#d2453d;min-height:20px" role="alert"></div><div class="row" style="justify-content:flex-end"><button class="btn o" data-close>취소</button><button class="btn" id="dok" style="background:#d2453d" disabled>삭제하기</button></div>`);
      const inp = m.querySelector('#dn'), ok = m.querySelector('#dok'); inp.addEventListener('input', () => { ok.disabled = inp.value.trim() !== name; });
      ok.onclick = async () => { ok.disabled = true; try { await G.del(P('')); G.setStudy(null); m.close(); G.toast('스터디를 삭제했어요'); setTimeout(() => { location.href = 'index.html'; }, 700); } catch (e) { m.querySelector('#derr').textContent = e.message; ok.disabled = false; } };
    },
    async nudge(el) { await G.busy(el, async () => { await G.post(P(`/members/${id(el)}/nudge`)); G.toast(`${el.dataset.n}님에게 응원 알림을 보냈어요`); }); }
  });
  // G.reopenPanel 은 app.js 의 members 를 다시 열어 주는데, 스터디장은 가입 요청도 불러와야 해요
  const _re = G.reopenPanel; G.reopenPanel = async () => { await _re(); loadReq(); };
})();
