// FORK-015: HTML for the audit-ux test app. Each `bad` branch breaks one rule on
// purpose; the comment names the rule, so a failing self-test points at its cause.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const huNumber = (n) => new Intl.NumberFormat('hu-HU').format(n);
const PAGE_SIZE = 50;

const shell = (title, body, bad, extraHead = '') => `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px system-ui;margin:0} main{padding:16px;max-width:720px} nav{display:flex;gap:12px;padding:12px 16px;background:#eef}
.err{color:#a00;margin:4px 0 0} label{display:block;margin-top:12px} input{display:block;width:100%;max-width:360px;padding:6px}
button,.btn{margin-top:16px;padding:8px 16px} table{border-collapse:collapse} td,th{padding:4px 8px;border-bottom:1px solid #ccc;text-align:left}
${bad ? '@media (max-width:400px){#cookie{position:fixed;left:0;right:0;bottom:0;height:60vh;background:#222;color:#fff;z-index:9;padding:16px}}' : ''}</style>${extraHead}
</head><body data-variant="${bad ? 'bad' : 'good'}">${body}<script src="/client.js"></script></body></html>`;

// X-WORD-4 (bad): an English label in a Hungarian screen. X-NAV-8 (bad): a link to a broken page.
const nav = (bad) => `<nav aria-label="Fő"><a href="/clients">Ügyfelek</a><a href="/products/new">${bad ? 'Products' : 'Termékek'}</a>${bad ? '<a href="/broken">Riportok</a>' : ''}</nav>`;

function rowsHtml(rows, bad) {
  // X-FORM-7 (bad): names go out unescaped, so a stored script runs.
  return rows.map((r) => `<tr><td><a href="/clients/${r.id}">${bad ? r.name : esc(r.name)}</a></td><td>${esc(r.tax)}</td><td>${bad ? r.amount : huNumber(r.amount)}</td></tr>`).join('');
}

function pager(page, total) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const end = Math.min(total, page * PAGE_SIZE);
  const prev = page > 1 ? `<a href="/clients?page=${page - 1}">Előző</a>` : '';
  const next = page < pages ? `<a href="/clients?page=${page + 1}">Következő</a>` : '';
  return `<p>${start}–${end} / ${total}</p><nav aria-label="Lapozás">${prev} ${next}</nav>`;
}

export function listPage({ rows, page, sort, role, bad }) {
  const add = role === 'owner' || bad ? '<p><a href="/clients/new">Új ügyfél</a></p>' : '';
  // X-WORD-1 (bad): "Vevők" where the glossary says "Ügyfelek".
  const h1 = `<h1>${bad ? 'Vevők' : 'Ügyfelek'}</h1>`;
  // X-LIST-1 (bad): an empty table with no message and no action.
  if (!rows.length && !bad) return shell('Ügyfelek', `${nav(bad)}<main>${h1}<p>Még nincs ügyfél. Az ügyfeleket a számlákon választhatod ki.</p>${add}</main>`, bad);
  // X-LIST-3, X-LIST-4 (bad): every row at once, no total.
  const shown = bad ? rows : rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const sortCtl = bad ? '<button type="button" data-sort-client>Név</button>' : `<a href="/clients?sort=name">Név</a>`;
  const q = sort ? `&sort=${encodeURIComponent(sort)}` : '';
  const paging = bad ? '' : pager(page, rows.length).replaceAll('?page=', `?${q.slice(1)}${q ? '&' : ''}page=`);
  return shell('Ügyfelek', `${nav(bad)}<main>${h1}${add}<table><thead><tr><th>${sortCtl}</th><th>Adószám</th><th>Összeg</th></tr></thead>
<tbody>${rowsHtml(shown, bad)}</tbody></table>${paging}</main>`, bad);
}

const field = (name, label, attrs, bad) => `<label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" ${attrs}${bad ? '' : ` aria-describedby="err-${name}"`}><p class="err" id="err-${name}"></p>`;

export function formPage({ entity, bad }) {
  const isClient = entity === 'clients';
  // X-FORM-8 (bad): no length limit at the field.
  const fields = [field('name', 'Név', bad ? 'autocomplete="off"' : 'maxlength="100" autocomplete="off"', bad)];
  if (isClient) fields.push(field('tax', 'Adószám', 'autocomplete="off"', bad));
  fields.push(field('amount', 'Összeg', 'inputmode="decimal"', bad));
  if (isClient) fields.push(field('email', 'E-mail', 'type="email"', bad));
  // X-KEY-1 (bad): the save control is a div, so the keyboard never reaches it.
  const submit = bad ? '<div class="btn" data-submit>Mentés</div>' : '<button type="submit" data-submit>Mentés</button>';
  const status = bad ? '<div class="spinner" hidden>Loading...</div><div id="raw"></div>' : '<div id="summary" role="alert" tabindex="-1" hidden></div><p id="status" role="status"></p>';
  const title = isClient ? 'Új ügyfél' : 'Új termék';
  // X-KEY-2 (bad): a cookie banner covers the lower screen on phones.
  const banner = bad ? '<div id="cookie">Sütiket használunk. Elfogadod?</div>' : '';
  // The bad spinner sits below the form: above it, its layout shift would move the save control between clicks.
  const [above, below] = bad ? ['', status] : [status, ''];
  return shell(title, `${nav(bad)}<main><h1>${title}</h1>${above}<form data-entity="${entity}" novalidate>${fields.join('')}
${submit} <a href="/clients">Mégse</a></form>${below}</main>${banner}`, bad);
}

export function detailPage({ row, bad }) {
  // X-ROLE-2 (bad): an archived client offers "Archiválás" again, and Törlés is disabled with no reason.
  const archived = row.status === 'archived';
  const first = archived && !bad ? '<button type="button">Visszaállítás</button>' : '<button type="button">Archiválás</button>';
  const del = archived && !bad ? '<button type="button">Törlés</button>'
    : `<button type="button" disabled${bad ? '' : ' title="Csak archivált ügyfél törölhető." aria-describedby="del-why"'}>Törlés</button>${bad ? '' : '<p id="del-why">Csak archivált ügyfél törölhető.</p>'}`;
  // X-LIST-12, X-ERR-5 (bad): a missing e-mail prints as "null".
  const email = bad ? `${row.email}` : esc(row.email ?? '–');
  return shell(row.name, `${nav(bad)}<main><h1>${bad ? row.name : esc(row.name)}</h1><dl><dt>Adószám</dt><dd>${esc(row.tax || '–')}</dd>
<dt>Összeg</dt><dd>${bad ? row.amount : huNumber(row.amount)}</dd><dt>E-mail</dt><dd>${email}</dd></dl>${first} ${del}
<p><a href="/clients">Vissza az ügyfelekhez</a></p></main>`, bad);
}

export function loginPage(res, send, url, bad) {
  const role = url.searchParams.get('role');
  const next = url.searchParams.get('next') || '/clients';
  if (role) return send(res, 302, '', 'text/plain', { location: next, 'set-cookie': `role=${encodeURIComponent(role)}; Path=/; SameSite=Lax` });
  return send(res, 200, shell('Bejelentkezés', `<main><h1>Bejelentkezés</h1><p><a href="/login?role=owner&next=${encodeURIComponent(next)}">Belépés tulajdonosként</a></p>
<p><a href="/login?role=reader&next=${encodeURIComponent(next)}">Belépés olvasóként</a></p></main>`, bad));
}

export const messagePage = (title, text) => shell(title, `<main><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/clients">Vissza az ügyfelekhez</a></p></main>`, false);
