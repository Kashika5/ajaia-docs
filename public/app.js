/* Ajaia Docs frontend: vanilla JS + Quill. No build step. */
const $ = (id) => document.getElementById(id);
const views = { login: $('login-view'), home: $('home-view'), editor: $('editor-view') };
let me = null;
let quill = null;
let current = null; // currently open document
let saveTimer = null;
let dirty = false;
let saving = false;

function show(name) {
  for (const [k, el] of Object.entries(views)) el.classList.toggle('hidden', k !== name);
}

function toast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = ''), 3500);
}

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && me) {
    me = null;
    route();
    throw new Error('Your session expired. Please sign in again.');
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// ------------------------------------------------------------ login
async function loadDemoAccounts() {
  try {
    const { users, password } = await api('GET', '/api/demo-users');
    $('demo-accounts').innerHTML =
      `Demo accounts (password <code>${escapeHtml(password)}</code>):<br>` +
      users.map((u) => `<button type="button" data-email="${escapeHtml(u.email)}">${escapeHtml(u.name)}</button>`).join('');
    $('demo-accounts').onclick = (e) => {
      const email = e.target.dataset && e.target.dataset.email;
      if (email) {
        $('login-email').value = email;
        $('login-password').value = password;
      }
    };
  } catch { /* non-fatal */ }
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { user } = await api('POST', '/api/login', { email: $('login-email').value, password: $('login-password').value });
    me = user;
    location.hash = '#/';
    route();
  } catch (err) {
    toast(err.message, true);
  }
});

$('logout-btn').addEventListener('click', async () => {
  await api('POST', '/api/logout').catch(() => {});
  me = null;
  location.hash = '#/';
  route();
});

// ------------------------------------------------------------ home
function renderList(el, items, emptyText, shared) {
  if (!items.length) {
    el.innerHTML = `<li class="empty">${emptyText}</li>`;
    return;
  }
  el.innerHTML = items
    .map(
      (d) => `<li>
        <a href="#/doc/${d.id}">${escapeHtml(d.title)}</a>
        ${shared ? `<span class="muted">by ${escapeHtml(d.ownerName)}</span><span class="badge ${d.role}">${d.role === 'editor' ? 'Can edit' : 'View only'}</span>` : '<span class="badge">Owner</span>'}
        <span class="muted">${fmtDate(d.updatedAt)}</span>
      </li>`
    )
    .join('');
}

async function showHome() {
  show('home');
  $('whoami').textContent = me.name;
  try {
    const { owned, shared } = await api('GET', '/api/documents');
    renderList($('owned-list'), owned, 'No documents yet. Create one or upload a file.', false);
    renderList($('shared-list'), shared, 'Nothing has been shared with you yet.', true);
  } catch (err) {
    toast(err.message, true);
  }
}

$('new-doc-btn').addEventListener('click', async () => {
  try {
    const doc = await api('POST', '/api/documents', { title: 'Untitled document' });
    location.hash = `#/doc/${doc.id}`;
  } catch (err) {
    toast(err.message, true);
  }
});

$('import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const fd = new FormData();
  fd.append('file', file);
  try {
    const doc = await api('POST', '/api/documents/import', fd);
    toast(`Imported "${doc.title}"`);
    location.hash = `#/doc/${doc.id}`;
  } catch (err) {
    toast(err.message, true);
  }
});

// ------------------------------------------------------------ editor
function initQuill() {
  if (quill) return;
  quill = new Quill('#editor', {
    theme: 'snow',
    modules: { toolbar: '#toolbar' },
    placeholder: 'Start typing…',
  });
  quill.on('text-change', (_delta, _old, source) => {
    if (source === 'user') scheduleSave();
  });
}

function setStatus(text) {
  $('save-status').textContent = text;
}

function scheduleSave() {
  dirty = true;
  setStatus('Unsaved changes…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 800);
}

async function save() {
  if (!current || !dirty || saving) return;
  saving = true;
  clearTimeout(saveTimer);
  dirty = false;
  setStatus('Saving…');
  let failed = false;
  try {
    const doc = await api('PATCH', `/api/documents/${current.id}`, {
      title: $('title-input').value,
      content: quill.root.innerHTML,
    });
    current.title = doc.title;
    if (!dirty) $('title-input').value = doc.title;
    setStatus(dirty ? 'Unsaved changes…' : 'Saved');
  } catch (err) {
    failed = true;
    dirty = true;
    setStatus('Save failed. Retrying…');
    toast(err.message, true);
    saveTimer = setTimeout(save, 4000);
  } finally {
    saving = false;
  }
  // Edits made while the request was in flight get saved right after.
  if (!failed && dirty) scheduleSave();
}

async function openDoc(id) {
  try {
    const doc = await api('GET', `/api/documents/${id}`);
    current = doc;
    show('editor');
    initQuill();
    quill.clipboard.dangerouslyPasteHTML(doc.content || '', 'silent');
    const canEdit = doc.role === 'owner' || doc.role === 'editor';
    quill.enable(canEdit);
    $('title-input').value = doc.title;
    $('title-input').disabled = !canEdit;
    $('toolbar').classList.toggle('hidden', !canEdit);
    $('role-badge').textContent = doc.role === 'owner' ? 'Owner' : doc.role === 'editor' ? 'Can edit' : `View only · by ${doc.ownerName}`;
    $('role-badge').className = 'badge ' + doc.role;
    $('share-btn').classList.toggle('hidden', doc.role !== 'owner');
    $('delete-btn').classList.toggle('hidden', doc.role !== 'owner');
    setStatus(canEdit ? 'All changes saved' : '');
    dirty = false;
  } catch (err) {
    toast(err.message, true);
    location.hash = '#/';
  }
}

$('title-input').addEventListener('input', scheduleSave);
$('title-input').addEventListener('blur', () => {
  if (current && !$('title-input').value.trim()) {
    $('title-input').value = current.title;
  }
});

$('back-btn').addEventListener('click', async () => {
  await flush();
  location.hash = '#/';
});

async function flush() {
  if (dirty) {
    clearTimeout(saveTimer);
    await save();
  }
}

window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

$('delete-btn').addEventListener('click', async () => {
  if (!current || !confirm(`Delete "${current.title}"? This cannot be undone.`)) return;
  try {
    dirty = false;
    await api('DELETE', `/api/documents/${current.id}`);
    toast('Document deleted');
    location.hash = '#/';
  } catch (err) {
    toast(err.message, true);
  }
});

// ------------------------------------------------------------ sharing
async function refreshShares() {
  const { shares } = await api('GET', `/api/documents/${current.id}/shares`);
  $('share-list').innerHTML = shares.length
    ? shares
        .map(
          (s) => `<li><span style="flex:1">${escapeHtml(s.name)} <span class="muted">${escapeHtml(s.email)}</span></span>
            <span class="badge ${s.role}">${s.role === 'editor' ? 'Can edit' : 'View only'}</span>
            <button type="button" data-remove="${s.userId}">Remove</button></li>`
        )
        .join('')
    : '<li class="empty">Not shared with anyone yet.</li>';
}

$('share-btn').addEventListener('click', async () => {
  await flush();
  $('share-error').textContent = '';
  $('share-email').value = '';
  $('share-dialog').showModal();
  try {
    await refreshShares();
  } catch (err) {
    $('share-error').textContent = err.message;
  }
});

$('share-add').addEventListener('click', async () => {
  $('share-error').textContent = '';
  try {
    await api('PUT', `/api/documents/${current.id}/shares`, { email: $('share-email').value, role: $('share-role').value });
    $('share-email').value = '';
    await refreshShares();
  } catch (err) {
    $('share-error').textContent = err.message;
  }
});

$('share-list').addEventListener('click', async (e) => {
  const uid = e.target.dataset && e.target.dataset.remove;
  if (!uid) return;
  try {
    await api('DELETE', `/api/documents/${current.id}/shares/${uid}`);
    await refreshShares();
  } catch (err) {
    $('share-error').textContent = err.message;
  }
});

// ------------------------------------------------------------ routing
async function route() {
  if (!me) {
    try {
      me = (await api('GET', '/api/me')).user;
    } catch {
      me = null;
    }
  }
  if (!me) {
    show('login');
    loadDemoAccounts();
    return;
  }
  const m = location.hash.match(/^#\/doc\/(\d+)$/);
  if (m) await openDoc(Number(m[1]));
  else {
    current = null;
    await showHome();
  }
}

window.addEventListener('hashchange', route);

(async () => {
  try {
    const cfg = await api('GET', '/api/config');
    $('upload-hint').textContent = `Supported: ${cfg.supportedUploads.join(', ')} (max ${cfg.maxUploadBytes / 1024 / 1024} MB)`;
  } catch { /* non-fatal */ }
  route();
})();
