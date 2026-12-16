// /approve: the team's list of people asking to play (api/game-access.js). The admin key (GAME_ADMIN_KEY on
// the server) stays in this tab only. Emails come from strangers: always textContent, never HTML.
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
    const li = document.createElement('li'), who = document.createElement('div'), mail = document.createElement('b'), when = document.createElement('span'), acts = document.createElement('div');
    who.className = 'who'; acts.className = 'acts';
    mail.textContent = r.email;
    const same = requests.filter((x) => x.email === r.email).length;
    when.textContent = `Gửi lúc ${new Date(r.at).toLocaleString('vi-VN')}${same > 1 ? ` · email này có ${same} yêu cầu` : ''}`;
    who.append(mail, when);
    for (const [decision, label] of [['approved', 'Accept'], ['rejected', r.status === 'approved' ? 'Thu hồi' : 'Từ chối']]) {
      if (r.status === decision) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.setAttribute('aria-label', `${label} ${r.email}`);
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
