// /approve: the team's list of people asking to play (api/game-access.js). The admin key (GAME_ADMIN_KEY on
// the server) stays in this tab only. Names come from strangers: always textContent, never HTML.
const $ = (id) => document.getElementById(id);
const KEY = 'basecity:adminKey';
const TABS = { pending: 'Chờ duyệt', approved: 'Đã accept', rejected: 'Đã từ chối' };
const EMPTY = { pending: 'Không có ai đang chờ.', approved: 'Chưa accept ai.', rejected: 'Chưa từ chối ai.' };
let key = sessionStorage.getItem(KEY) || '', requests = [], tab = 'pending';

async function api(body) {
  const res = await fetch('/api/game-access', {
    method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) { signOut(); throw new Error('Mã quản trị không đúng.'); }
  if (!res.ok) throw new Error(res.status === 503 && /GAME_ADMIN_KEY/.test(j.error) ? 'Server chưa đặt GAME_ADMIN_KEY (tối thiểu 24 ký tự).' : 'Không kết nối được danh sách. Thử lại sau.');
  return j;
}
function signOut() { key = ''; sessionStorage.removeItem(KEY); $('login').hidden = false; $('board').hidden = true; }
const say = (e) => { $('msg').textContent = !e ? '' : e.name === 'TimeoutError' || e instanceof TypeError ? 'Mất kết nối. Thử lại.' : e.message; };

function render() {
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.textContent = `${TABS[b.dataset.tab]} (${requests.filter((r) => r.status === b.dataset.tab).length})`;
    b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
  }
  const rows = requests.filter((r) => r.status === tab).map((r) => {
    const li = document.createElement('li'), who = document.createElement('div'), mail = document.createElement('b'), more = document.createElement('span'), when = document.createElement('span'), acts = document.createElement('div');
    who.className = 'who'; acts.className = 'acts';
    const label1 = r.x ? (r.x.handle ? `@${r.x.handle}` : `X ${r.x.id}`) : r.email;
    if (r.x?.avatar) { const img = document.createElement('img'); img.src = r.x.avatar; img.alt = ''; img.width = img.height = 44; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; li.append(img); }
    if (r.x?.handle) { const a = document.createElement('a'); a.href = `https://x.com/${encodeURIComponent(r.x.handle)}`; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label1; mail.append(a); }
    else mail.textContent = label1;
    more.textContent = r.x ? r.x.name : 'Đăng ký bằng email (bản cũ)';
    when.textContent = `Gửi lúc ${new Date(r.at).toLocaleString('vi-VN')}`;
    who.append(mail, more, when);
    for (const [decision, label] of [['approved', 'Accept'], ['rejected', r.status === 'approved' ? 'Thu hồi' : 'Từ chối']]) {
      if (r.status === decision) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.setAttribute('aria-label', `${label} ${label1}`);
      if (decision === 'approved') b.className = 'go';
      b.onclick = async () => {
        for (const x of acts.children) x.disabled = true;
        say();
        try { const j = await api({ id: r.id, decision }); requests = requests.map((x) => (x.id === r.id ? j.request : x)); render(); }
        catch (e) { say(e); for (const x of acts.children) x.disabled = false; }
      };
      acts.append(b);
    }
    li.append(who, acts);
    return li;
  });
  if (!rows.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = EMPTY[tab]; rows.push(li); }
  $('list').replaceChildren(...rows);
}

// everything the door knows about each person, for a spreadsheet
function csv() {
  const cell = (v) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; }; // a name must not run as a formula
  const rows = requests.map((r) => [r.x?.handle, r.x?.name, r.x ? `id ${r.x.id}` : '', r.x?.handle ? `https://x.com/${r.x.handle}` : '', r.wallet, r.email, r.status, r.at, r.seenAt, r.decidedAt]);
  return '\ufeff' + [['x_handle', 'x_name', 'x_id', 'x_link', 'wallet', 'email', 'status', 'requested_at', 'last_sign_in', 'decided_at'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}
$('csv').onclick = () => {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' }));
  a.href = url; a.download = `basecity-access-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

async function refresh() {
  ({ requests } = await api());
  sessionStorage.setItem(KEY, key);
  $('login').hidden = true; $('board').hidden = false;
  render();
}
$('login').onsubmit = async (e) => { e.preventDefault(); key = $('key').value.trim(); say(); try { await refresh(); $('key').value = ''; } catch (err) { say(err); } };
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => { tab = b.dataset.tab; render(); };
if (key) refresh().catch(say);
setInterval(() => { if (key && !document.hidden && !$('board').hidden && !$('list').querySelector(':disabled')) refresh().then(() => say()).catch(say); }, 15000);
