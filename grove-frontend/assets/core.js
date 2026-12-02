/* ============================================================
   그로브 공통 도구 (core.js)
   - api(): 서버에 요청을 보내는 함수. config.js 의 USE_MOCK 에 따라
            연습용 가짜 서버(mock-server.js) 또는 진짜 서버(fetch)로 갑니다.
   - 화면 코드는 서버가 가짜인지 진짜인지 몰라도 되게 만들었어요.
   ============================================================ */
(function () {
  'use strict';
  const cfg = Object.assign({ USE_MOCK: true, API_BASE: '', MAX_UPLOAD_MB: 50 }, window.GROVE_CONFIG || {});
  const G = window.G = { cfg, ACT: {}, ext: {}, pages: {}, state: {} };

  /* ---------- 브라우저 저장소 (막혀 있어도 동작하도록 감쌌어요) ---------- */
  const mem = {};
  G.store = {
    get(k) { try { const v = localStorage.getItem(k); return v == null ? (mem[k] ?? null) : JSON.parse(v); } catch (e) { return mem[k] ?? null; } },
    set(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 무시 */ } },
    del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } }
  };
  G.session = () => G.store.get('grove-session');
  G.setSession = s => s ? G.store.set('grove-session', s) : G.store.del('grove-session');
  G.study = () => G.store.get('grove-study');
  G.setStudy = s => s ? G.store.set('grove-study', s) : G.store.del('grove-study');
  G.pageFor = role => role === 'leader' ? 'leader.html' : 'member.html';

  /* ---------- 서버 요청 ---------- */
  async function api(method, path, body) {
    const s = G.session(), token = s && s.token;
    let status, data;
    if (cfg.USE_MOCK) {
      await new Promise(r => setTimeout(r, 40)); // 실제 서버처럼 아주 조금 기다려요
      const r = await window.GroveMock.handle(method, path, body === undefined ? undefined : JSON.parse(JSON.stringify(body)), token);
      status = r.status; data = r.data;
    } else {
      let res;
      try {
        res = await fetch(cfg.API_BASE + path, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
      } catch (e) { throw Object.assign(new Error('서버에 연결할 수 없어요. 주소(API_BASE)와 서버 상태, CORS 설정을 확인해 주세요.'), { status: 0, code: 'NETWORK' }); }
      status = res.status; try { data = await res.json(); } catch (e) { data = null; }
    }
    if (status >= 200 && status < 300) return data;
    const err = (data && data.error) || {};
    const e = Object.assign(new Error(err.message || '요청을 처리하지 못했어요.'), { status, code: err.code || 'ERROR' });
    if (status === 401 && token && !/\/auth\//.test(path)) { G.setSession(null); G.setStudy(null); location.href = 'index.html?expired=1'; }
    if ((e.code === 'NOT_MEMBER' || (status === 404 && /^\/studies\/\d+$/.test(path.split('?')[0]))) && token && !/\/auth\//.test(path) && document.body.dataset.role) { G.setStudy(null); location.href = 'index.html?removed=1'; }
    throw e;
  }
  G.api = api;
  G.get = p => api('GET', p); G.post = (p, b) => api('POST', p, b || {}); G.patch = (p, b) => api('PATCH', p, b || {});
  G.put = (p, b) => api('PUT', p, b || {}); G.del = p => api('DELETE', p);

  /* ---------- 파일 올리기 / 내려받기 (S3 presigned URL 방식) ----------
     1) 서버에서 '올려도 되는 임시 주소(uploadUrl)'를 받고
     2) 브라우저가 그 주소로 파일을 곧바로 PUT 하고 (서버를 거치지 않아요)
     3) 받은 fileKey 를 가지고 서버에 '이 파일을 등록해 주세요'라고 알려요. */
  G.upload = async function (studyId, file, purpose) {
    if (file.size > cfg.MAX_UPLOAD_MB * 1024 * 1024) throw Object.assign(new Error(`파일은 ${cfg.MAX_UPLOAD_MB}MB 이하만 올릴 수 있어요.`), { status: 413 });
    const p = await G.post(`/studies/${studyId}/uploads/presign`, { fileName: file.name, size: file.size, contentType: file.type || 'application/octet-stream', purpose });
    if (cfg.USE_MOCK) await window.GroveMock.putBlob(p.uploadUrl, file);
    else {
      const r = await fetch(p.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }).catch(e => { console.error('S3 업로드 요청 실패(CORS일 가능성):', e); return null; });
      // r 이 없으면 브라우저가 막은 것(CORS), r.status 가 있으면 S3 가 거절한 것이에요. 원인 찾기 쉽게 구분해서 알려 줘요.
      if (!r) throw new Error('파일 업로드에 실패했어요. (S3 CORS 설정에 이 사이트 주소가 허용돼 있는지 확인해 주세요)');
      if (!r.ok) { console.error('S3 업로드 거절:', r.status, await r.text().catch(() => '')); throw new Error(`파일 업로드에 실패했어요. (S3 응답 ${r.status})`); }
    }
    return { fileKey: p.fileKey, fileName: file.name, size: file.size };
  };
  G.download = async function (urlPath, fallbackName) {
    const d = await G.get(urlPath);
    if (/^https?:/.test(d.url) && !d.fileName) { window.open(d.url, '_blank', 'noopener'); return; } // 링크 자료
    const a = document.createElement('a'); a.rel = 'noopener';
    if (String(d.url).startsWith('mock://')) {
      const b = await window.GroveMock.getBlob(d.url); if (!b) throw new Error('이 샘플 파일은 내려받을 수 없어요.');
      a.href = URL.createObjectURL(b); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } else a.href = d.url;
    a.download = d.fileName || fallbackName || 'download'; document.body.appendChild(a); a.click(); a.remove();
  };

  /* ---------- 글자·날짜·숫자 도우미 ---------- */
  G.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0'), DOW = ['일', '월', '화', '수', '목', '금', '토'];
  G.pad = pad; G.DOW = DOW;
  G.ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  G.today = () => G.ymd(new Date());
  G.addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return G.ymd(d); };
  G.monday = s => G.addDays(s, -((new Date(s + 'T00:00:00').getDay() + 6) % 7));
  G.md = s => `${+s.slice(5, 7)}.${+s.slice(8, 10)}(${DOW[new Date(s + 'T00:00:00').getDay()]})`;
  G.dt = iso => { const d = new Date(iso); return `${d.getMonth() + 1}.${d.getDate()}(${DOW[d.getDay()]}) ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  G.ago = iso => { const m = Math.floor((Date.now() - new Date(iso)) / 60000); if (m < 1) return '방금'; if (m < 60) return m + '분 전'; const h = Math.floor(m / 60); if (h < 24) return h + '시간 전'; const d = Math.floor(h / 24); return d < 8 ? d + '일 전' : G.dt(iso); };
  G.dday = iso => { const due = new Date(iso); if (due <= new Date()) return ''; const a = new Date(G.ymd(due) + 'T00:00:00'), b = new Date(G.today() + 'T00:00:00'), n = Math.round((a - b) / 864e5); return n === 0 ? 'D-DAY' : 'D-' + n; };
  G.timeRange = e => e.startTime ? (e.endTime ? `${e.startTime}–${e.endTime}` : `${e.startTime}~`) : '시간 미정'; // 일정 시간 표시 (시간은 선택 사항)
  G.needAttend = e => e.attendanceRequired !== false; // 출석 체크하는 일정인지 (값이 없으면 예전처럼 출석 필요)
  G.canAttend = (e, T) => G.needAttend(e) && e.date === T && !e.myAttended; // 출석하기 버튼을 보여 줄지
  G.CHECKIN_WINDOW_MIN = 5; // 출석 가능: 모임 시작 전후 5분 (서버와 같은 값)
  G.attendHint = e => { if (!e.startTime) return ''; const m = +e.startTime.slice(0, 2) * 60 + +e.startTime.slice(3, 5), f = x => `${pad(Math.floor(((x + 1440) % 1440) / 60))}:${pad(((x % 60) + 60) % 60)}`; return `<span class="mut" style="font-size:12px;margin-left:6px">출석 가능 ${f(m - G.CHECKIN_WINDOW_MIN)}~${f(m + G.CHECKIN_WINDOW_MIN)}</span>`; };
  G.hms = s => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
  G.hm = s => s >= 3600 ? `${Math.floor(s / 3600)}시간 ${Math.floor(s % 3600 / 60)}분` : `${Math.floor(s / 60)}분`;
  G.bytes = n => n < 1024 ? n + 'B' : n < 1048576 ? (n / 1024).toFixed(0) + 'KB' : (n / 1048576).toFixed(1) + 'MB';
  G.local = iso => { const d = new Date(iso); return `${G.ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }; // datetime-local 입력용
  G.toISO = v => v ? new Date(v).toISOString() : '';

  /* ---------- 알림말(토스트) · 대화상자 ---------- */
  let tt;
  G.toast = m => { let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };
  G.modal = function (html, opt) {
    const o = document.createElement('div'); o.className = 'ov' + (opt && opt.side ? ' sd' : ''); o.innerHTML = `<div class="mdl" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { o.remove(); document.removeEventListener('keydown', esc); };
    const esc = e => { if (e.key === 'Escape') close(); };
    o.addEventListener('mousedown', e => { if (e.target === o) close(); }); document.addEventListener('keydown', esc);
    o.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    document.body.appendChild(o); const f = o.querySelector('input,textarea,select'); if (f && !(opt && opt.noFocus)) f.focus();
    o.close = close; return o;
  };
  G.confirm = (msg, okText) => new Promise(res => { const m = G.modal(`<h3>${G.esc(msg)}</h3><div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn o" data-close>취소</button><button class="btn" id="cfOk">${G.esc(okText || '확인')}</button></div>`, { noFocus: true }); m.querySelector('#cfOk').onclick = () => { m.close(); res(true); }; m.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => res(false))); m.addEventListener('mousedown', e => { if (e.target === m) res(false); }); });
  G.busy = async (btn, fn) => { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { G.toast(e.message || '문제가 생겼어요.'); } finally { if (btn) btn.disabled = false; } };
  G.pickFile = acceptNothing => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.onchange = () => res(i.files[0] || null); i.click(); });

  /* 화면 안의 [data-act="이름"] 버튼을 G.ACT[이름] 함수로 연결해요 (하나의 리스너로 모두 처리) */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const f = G.ACT[el.dataset.act]; if (f) { if (el.type !== 'checkbox') e.preventDefault(); Promise.resolve(f(el, e)).catch(er => G.toast(er.message || '문제가 생겼어요.')); }
  });

  /* ---------- 새싹 캐릭터 (출석 배지) ---------- */
  let gid = 0;
  G.sprout = function (w, a) {
    w = w || 90; a = a || 0;
    const b = 54, id = 'gl' + (gid++), Gc = '#2f9e75', Lc = '#5fcfa3';
    const lf = (x, y, l, d) => `<ellipse cx="${x + d * l * .8}" cy="${y - l * .3}" rx="${l}" ry="${l * .5}" transform="rotate(${-d * 25} ${x} ${y})" fill="${Lc}"/>`;
    const stem = h => `<path d="M50 ${b}V${b - h}" stroke="${Gc}" stroke-width="3.5" stroke-linecap="round"/>`;
    const pet = (cy, n, sp, pl, pw, f, off) => Array.from({ length: n }, (_, i) => `<ellipse cx="50" cy="${cy - pl}" rx="${pw}" ry="${pl}" transform="rotate(${(i / (n - 1) * 2 - 1) * sp + (off || 0)} 50 ${cy})" fill="${f}"/>`).join('');
    const star = (x, y) => `<path d="M${x} ${y - 3}L${x + .9} ${y - .9}L${x + 3} ${y}L${x + .9} ${y + .9}L${x} ${y + 3}L${x - .9} ${y + .9}L${x - 3} ${y}L${x - .9} ${y - .9}z" fill="#fff3a8"/>`;
    let t = '', g = '';
    if (a < 5) t = `<ellipse cx="50" cy="${b - 6}" rx="6" ry="8.5" fill="#a8744a" transform="rotate(-15 50 ${b - 6})"/><path d="M47 ${b - 10}q3-3 6 0" stroke="#d9a877" fill="none" stroke-width="1.6" stroke-linecap="round"/>`;
    else if (a < 20) { const u = (a - 5) / 15, h = 8 + 8 * u, l = 7 + 5 * u; t = stem(h) + lf(50, b - h, l, 1) + lf(50, b - h, l, -1); }
    else if (a < 30) { const u = (a - 20) / 10, h = 18 + 12 * u; t = stem(h) + lf(50, b - h * .45, 9 + 2 * u, 1) + lf(50, b - h * .45, 9 + 2 * u, -1) + lf(50, b - h, 8 + 4 * u, 1) + lf(50, b - h, 8 + 4 * u, -1); }
    else if (a < 60) { const u = (a - 30) / 30, h = 34, cy = b - h - 4; t = stem(h) + lf(50, b - h * .5, 10, 1) + lf(50, b - h * .5, 10, -1) + `<path d="M50 ${cy + 4}q-6-2-7-8M50 ${cy + 4}q6-2 7-8" stroke="${Gc}" stroke-width="2.5" fill="none" stroke-linecap="round"/>` + pet(cy, 7, 8 + 80 * u, 9 + 3 * u, 4.5 + 1.5 * u, `hsl(340,${60 + 10 * u}%,${80 - 4 * u}%)`) + (u > .4 ? `<circle cx="50" cy="${cy - 2}" r="${2 + 2 * u}" fill="#f5c542"/>` : ''); }
    else {
      const k = Math.min(Math.floor((a - 60) / 10), 6), h = 34, cy = b - h - 4, hu = 345 - k * 14, sa = 70 + k * 4, li = 78 - k * 3;
      if (k > 0) g = `<defs><radialGradient id="${id}"><stop offset="0" stop-color="#fff3a8" stop-opacity="${Math.min(.15 + .1 * k, .7)}"/><stop offset="1" stop-color="#fff3a8" stop-opacity="0"/></radialGradient></defs><circle cx="50" cy="${cy}" r="${20 + 4 * k}" fill="url(#${id})"/>` + [[24, cy - 16], [77, cy - 20], [30, cy + 8], [72, cy + 6]].slice(0, Math.max(0, k - 2)).map(p => star(p[0], p[1])).join('');
      t = stem(h) + lf(50, b - h * .5, 10, 1) + lf(50, b - h * .5, 10, -1) + pet(cy, 8, 157.5, 13, 6.5, `hsl(${hu},${sa}%,${li}%)`) + (k >= 2 ? pet(cy, 8, 157.5, 8, 4.5, `hsl(${hu + 45},${Math.min(sa + 12, 95)}%,${li - 8}%)`, 22.5) : '') + `<circle cx="50" cy="${cy}" r="5" fill="#f5c542"/>`;
    }
    return `<svg width="${w}" viewBox="0 -28 100 126" aria-hidden="true">${g}${t}<rect x="26" y="54" width="48" height="42" rx="16" fill="#dff6ec" stroke="#7fd9b5" stroke-width="2"/><circle cx="42" cy="72" r="2.5" fill="#1f2140"/><circle cx="58" cy="72" r="2.5" fill="#1f2140"/><path d="M45 79q5 5 10 0" stroke="#1f2140" fill="none" stroke-width="2" stroke-linecap="round"/></svg>`;
  };
  /* 출석 배지: 마우스를 올리면 출석률이 보여요 */
  G.badge = (m, w) => `<span class="bdg tip" tabindex="0" style="width:${w || 46}px" data-tip="${G.esc(m.name || '')} · ${m.attendanceRate == null ? '출석 기록 없음' : '출석률 ' + m.attendanceRate + '% (' + m.attended + '/' + m.meetings + '회)'} · ${G.esc(m.badge.stageName)}">${G.sprout(w || 46, m.badge.points)}</span>`;

  /* ---------- QR 코드 (qrcode-generator 라이브러리, 인터넷 필요) ---------- */
  G.qr = function (text, size) {
    return new Promise(res => {
      const draw = () => { try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); res(q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }).replace('<svg', `<svg style="width:${size || 150}px;height:${size || 150}px;background:#fff;border-radius:8px"`)); } catch (e) { res(''); } };
      if (window.qrcode) return draw();
      const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'; s.onload = draw; s.onerror = () => res(''); document.head.appendChild(s);
    });
  };
  G.joinLink = code => { const u = new URL('index.html', location.href); u.search = ''; u.hash = ''; u.searchParams.set('code', code); return u.href; };
})();
