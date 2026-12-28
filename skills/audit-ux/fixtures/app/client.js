// FORK-015: in-page behaviour of the audit-ux test app. The `bad` branches break
// the rule named in each comment; the good branches show the passing behaviour.
(() => {
  const bad = document.body.dataset.variant === 'bad';
  const busyWait = (ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { /* block the main thread */ } };

  // X-LIST-5, X-SPEED-2 (bad): a code-point sort that blocks the page for 700 ms.
  const sortBtn = document.querySelector('[data-sort-client]');
  if (sortBtn) sortBtn.addEventListener('click', () => {
    busyWait(700);
    const tbody = document.querySelector('tbody');
    [...tbody.rows].sort((a, b) => (a.cells[0].innerText < b.cells[0].innerText ? -1 : 1)).forEach((r) => tbody.appendChild(r));
  });

  const form = document.querySelector('form[data-entity]');
  if (!form) return;
  const entity = form.dataset.entity;
  const fields = [...form.querySelectorAll('input')];
  const btn = form.querySelector('[data-submit]');
  const summary = document.getElementById('summary');
  const status = document.getElementById('status');
  let dirty = false;
  let leaving = false;
  let pending = false;
  form.addEventListener('input', () => { dirty = true; });

  // X-SAFE-3 (bad): no warning when a changed form is left.
  if (!bad) {
    window.addEventListener('beforeunload', (e) => { if (dirty && !leaving) { e.preventDefault(); e.returnValue = ''; } });
    document.querySelectorAll('a[href]').forEach((a) => a.addEventListener('click', (e) => {
      if (dirty && !leaving && !window.confirm('Elveted a módosításokat?')) e.preventDefault();
    }));
  }

  // X-FORM-6 (bad): parseFloat reads "1 234,5" as 1.
  const parseAmount = (v) => {
    if (bad) return parseFloat(v);
    const s = String(v).replace(/[\s ]/g, '').replace(',', '.');
    if (s === '') return 0;
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  };

  function idle() { pending = false; btn.disabled = false; form.removeAttribute('aria-busy'); status.textContent = ''; }

  function showErrors(errors) {
    idle();
    fields.forEach((f) => { f.removeAttribute('aria-invalid'); document.getElementById(`err-${f.name}`).textContent = ''; });
    const items = errors.map((e) => {
      const f = form.querySelector(`[name="${e.field}"]`);
      if (f) { f.setAttribute('aria-invalid', 'true'); document.getElementById(`err-${e.field}`).textContent = e.message; }
      return `<li>${f ? `<a href="#f-${e.field}">${e.message}</a>` : e.message}</li>`;
    });
    summary.hidden = false;
    summary.innerHTML = `<h2>Javítsd a következőket:</h2><ul>${items.join('')}</ul>`;
    summary.focus();
  }

  function fail(message) {
    idle();
    summary.hidden = false;
    summary.innerHTML = `<p>${message}</p>`;
    summary.focus();
  }

  // X-SAFE-1, X-ERR-2, X-ERR-5 (bad): any failure clears the form, prints raw output and spins forever.
  function badFailure(res, body) {
    form.reset();
    document.getElementById('raw').textContent = `${res.status} ${JSON.stringify(body)}`;
  }

  function payload() {
    const data = Object.fromEntries(fields.map((f) => [f.name, f.value]));
    if ('amount' in data) data.amount = parseAmount(data.amount);
    return data;
  }

  async function send(data) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(`/api/${entity}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), signal: bad ? undefined : ctl.signal });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch { if (!bad) throw new Error('garbled'); }
      return { res, body };
    } finally { clearTimeout(timer); }
  }

  function handleResponse({ res, body }) {
    if (res.status === 201 && body && body.id) { leaving = true; location.href = entity === 'clients' ? `/clients/${body.id}` : '/clients'; return; }
    if (bad) { badFailure(res, body); return; }
    if ((res.status === 422 || res.status === 409) && body && Array.isArray(body.errors)) { showErrors(body.errors); return; }
    if (res.status === 401) { fail('Lejárt a munkamenet. Jelentkezz be újra; a beírt adatok megmaradnak.'); return; }
    if (res.status === 403) { fail('Nincs jogosultságod ehhez a művelethez.'); return; }
    fail('Nem sikerült menteni. Próbáld újra.');
  }

  async function submit() {
    // X-ONCE-1 (bad): no guard, so a double click sends two requests.
    if (!bad && pending) return;
    pending = true;
    const data = payload();
    if (bad) {
      document.querySelector('.spinner').hidden = false;
      busyWait(300); // X-SPEED-2 (bad): the click blocks the page.
    } else {
      if (Number.isNaN(data.amount)) { showErrors([{ field: 'amount', message: 'Az összeg formája: 1 234,56.' }]); return; }
      btn.disabled = true; form.setAttribute('aria-busy', 'true'); status.textContent = 'Mentés…';
    }
    try { handleResponse(await send(data)); } catch { if (!bad) fail('Nem sikerült menteni. Próbáld újra.'); }
  }

  if (bad) btn.addEventListener('click', submit);
  else form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
})();
