const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Document, Packer, Paragraph, TextRun, HeadingLevel } = require('docx');
const { createApp } = require('../server/app');

let server;
let base;

before(async () => {
  const app = createApp({ dbFile: ':memory:', secret: 'test-secret' });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

// Tiny client with its own cookie jar per user.
async function login(email, password = 'demo1234') {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `login failed for ${email}`);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body) => {
    const opts = { method, headers: { Cookie: cookie } };
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(`${base}${path}`, opts);
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return call;
}

test('requires authentication and rejects bad credentials', async () => {
  const anon = await fetch(`${base}/api/documents`);
  assert.equal(anon.status, 401);
  const bad = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@ajaia.test', password: 'wrong' }),
  });
  assert.equal(bad.status, 401);
});

test('create, rename, edit, and reload a document with formatting preserved', async () => {
  const alice = await login('alice@ajaia.test');
  const created = await alice('POST', '/api/documents', { title: 'Plan' });
  assert.equal(created.status, 201);
  const id = created.body.id;

  const html = '<h1>Heading</h1><p><strong>bold</strong> <em>italic</em> <u>under</u></p><ol><li>one</li></ol><ul><li>dot</li></ul>';
  const patched = await alice('PATCH', `/api/documents/${id}`, { title: 'Renamed plan', content: html });
  assert.equal(patched.status, 200);

  const reopened = await alice('GET', `/api/documents/${id}`);
  assert.equal(reopened.body.title, 'Renamed plan');
  assert.equal(reopened.body.content, html);
  assert.equal(reopened.body.role, 'owner');
});

test('validation: empty title, oversize title, empty patch', async () => {
  const alice = await login('alice@ajaia.test');
  assert.equal((await alice('POST', '/api/documents', { title: '   ' })).status, 400);
  const { body } = await alice('POST', '/api/documents', {});
  assert.equal(body.title, 'Untitled document');
  assert.equal((await alice('PATCH', `/api/documents/${body.id}`, { title: 'x'.repeat(201) })).status, 400);
  assert.equal((await alice('PATCH', `/api/documents/${body.id}`, {})).status, 400);
});

test('content is sanitized server-side', async () => {
  const alice = await login('alice@ajaia.test');
  const { body } = await alice('POST', '/api/documents', { title: 'XSS' });
  const res = await alice('PATCH', `/api/documents/${body.id}`, {
    content: '<p onclick="x()">hi</p><script>alert(1)</script><img src=x onerror=alert(1)>',
  });
  assert.equal(res.body.content, '<p>hi</p>');
});

test('sharing: owner vs shared lists, editor can edit, viewer cannot, only owner can manage', async () => {
  const alice = await login('alice@ajaia.test');
  const bob = await login('bob@ajaia.test');
  const carol = await login('carol@ajaia.test');

  const { body: doc } = await alice('POST', '/api/documents', { title: 'Shared plan' });
  await alice('PATCH', `/api/documents/${doc.id}`, { content: '<p>v1</p>' });

  // Before sharing: Bob cannot see it (404, existence not leaked).
  assert.equal((await bob('GET', `/api/documents/${doc.id}`)).status, 404);

  // Share as editor with Bob, viewer with Carol.
  assert.equal((await alice('PUT', `/api/documents/${doc.id}/shares`, { email: 'bob@ajaia.test', role: 'editor' })).status, 200);
  assert.equal((await alice('PUT', `/api/documents/${doc.id}/shares`, { email: 'carol@ajaia.test', role: 'viewer' })).status, 200);

  // Visible distinction: appears under "shared" for Bob/Carol, "owned" for Alice.
  const bobList = (await bob('GET', '/api/documents')).body;
  assert.ok(bobList.shared.some((d) => d.id === doc.id && d.role === 'editor'));
  assert.ok(!bobList.owned.some((d) => d.id === doc.id));
  const carolList = (await carol('GET', '/api/documents')).body;
  assert.ok(carolList.shared.some((d) => d.id === doc.id && d.role === 'viewer'));
  const aliceList = (await alice('GET', '/api/documents')).body;
  assert.ok(aliceList.owned.some((d) => d.id === doc.id));

  // Editor can edit; viewer cannot.
  assert.equal((await bob('PATCH', `/api/documents/${doc.id}`, { content: '<p>bob edit</p>' })).status, 200);
  assert.equal((await carol('PATCH', `/api/documents/${doc.id}`, { content: '<p>carol edit</p>' })).status, 403);
  assert.equal((await carol('GET', `/api/documents/${doc.id}`)).body.content, '<p>bob edit</p>');

  // Neither can delete or manage shares.
  assert.equal((await bob('DELETE', `/api/documents/${doc.id}`)).status, 403);
  assert.equal((await bob('PUT', `/api/documents/${doc.id}/shares`, { email: 'carol@ajaia.test', role: 'editor' })).status, 403);

  // Revoking access removes it again.
  const { shares } = (await alice('GET', `/api/documents/${doc.id}/shares`)).body;
  const bobShare = shares.find((s) => s.email === 'bob@ajaia.test');
  assert.equal((await alice('DELETE', `/api/documents/${doc.id}/shares/${bobShare.userId}`)).status, 200);
  assert.equal((await bob('GET', `/api/documents/${doc.id}`)).status, 404);
});

test('sharing validation: unknown user, bad role, self-share', async () => {
  const alice = await login('alice@ajaia.test');
  const { body: doc } = await alice('POST', '/api/documents', { title: 'V' });
  assert.equal((await alice('PUT', `/api/documents/${doc.id}/shares`, { email: 'nobody@x.test', role: 'viewer' })).status, 404);
  assert.equal((await alice('PUT', `/api/documents/${doc.id}/shares`, { email: 'bob@ajaia.test', role: 'admin' })).status, 400);
  assert.equal((await alice('PUT', `/api/documents/${doc.id}/shares`, { email: 'alice@ajaia.test', role: 'editor' })).status, 400);
});

function upload(name, buffer) {
  const fd = new FormData();
  fd.append('file', new Blob([buffer]), name);
  return fd;
}

test('import: .txt, .md and .docx become new editable documents', async () => {
  const alice = await login('alice@ajaia.test');

  const txt = await alice('POST', '/api/documents/import', upload('notes.txt', Buffer.from('Line one\nline two\n\nSecond <b>para</b>')));
  assert.equal(txt.status, 201);
  assert.equal(txt.body.title, 'notes');
  assert.equal(txt.body.content, '<p>Line one<br />line two</p><p>Second &lt;b&gt;para&lt;/b&gt;</p>');

  const md = await alice('POST', '/api/documents/import', upload('readme.md', Buffer.from('# Title\n\n**bold** and a list:\n\n- a\n- b\n')));
  assert.equal(md.status, 201);
  assert.match(md.body.content, /<h1>Title<\/h1>/);
  assert.match(md.body.content, /<strong>bold<\/strong>/);
  assert.match(md.body.content, /<li>a<\/li>/);

  const docxBuf = await Packer.toBuffer(
    new Document({
      sections: [{ children: [new Paragraph({ text: 'Doc Title', heading: HeadingLevel.HEADING_1 }), new Paragraph({ children: [new TextRun({ text: 'bold text', bold: true })] })] }],
    })
  );
  const docx = await alice('POST', '/api/documents/import', upload('report.docx', docxBuf));
  assert.equal(docx.status, 201);
  assert.match(docx.body.content, /<h1>Doc Title<\/h1>/);
  assert.match(docx.body.content, /<strong>bold text<\/strong>/);

  // Imported doc is persisted and listed as owned.
  const list = (await alice('GET', '/api/documents')).body;
  assert.ok(list.owned.some((d) => d.id === docx.body.id));
});

test('import: rejects unsupported, empty, corrupt, and missing files', async () => {
  const alice = await login('alice@ajaia.test');
  const pdf = await alice('POST', '/api/documents/import', upload('a.pdf', Buffer.from('%PDF')));
  assert.equal(pdf.status, 400);
  assert.match(pdf.body.error, /Unsupported file type/);
  assert.equal((await alice('POST', '/api/documents/import', upload('empty.txt', Buffer.alloc(0)))).status, 400);
  assert.equal((await alice('POST', '/api/documents/import', upload('bad.docx', Buffer.from('not a zip')))).status, 400);
  assert.equal((await alice('POST', '/api/documents/import', new FormData())).status, 400);
});
