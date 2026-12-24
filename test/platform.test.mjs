import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { createServer } from '../server/app.mjs';

async function fixture(t) {
  let time = Date.now();
  const dataDir = await mkdtemp(join(tmpdir(), 'print-platform-'));
  let server, base;
  async function start() {
    server = createServer({ dataDir, now: () => time, publicUrl: '', host: '127.0.0.1' });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  async function stop() {
    if (!server?.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  t.after(async () => {
    await stop();
    await rm(dataDir, { recursive: true, force: true });
  });
  await start();

  // Separate cookie jars model customers and shopkeepers in different browsers.
  function client() {
    let cookie = '';
    return async (method, path, body, options = {}) => {
      const json = body !== undefined && !(body instanceof FormData);
      const response = await fetch(base + path, {
        method,
        body: json ? JSON.stringify(body) : body,
        headers: {
          ...(cookie && { cookie }),
          ...(json && { 'Content-Type': 'application/json' }),
          ...options.headers,
        },
        signal: options.signal,
      });
      const next = response.headers.get('set-cookie');
      if (next) cookie = next.split(';')[0];
      return response;
    };
  }
  return {
    client,
    advance: ms => { time += ms; },
    restart: async () => { await stop(); await start(); },
  };
}

async function pdf() {
  const document = await PDFDocument.create();
  document.addPage().drawText('Print test');
  return new Blob([await document.save()], { type: 'application/pdf' });
}

async function image(format) {
  const buffer = await sharp({ create: {
    width: 16, height: 12, channels: 3, background: '#785ef0',
  } }).toFormat(format).toBuffer();
  return new Blob([buffer], { type: 'image/' + format });
}

const shop = { name: 'Acme Prints', email: 'acme@example.com', password: 'paper-crane-2' };

async function success(response) {
  const body = await response.json();
  assert.equal(response.ok, true, JSON.stringify(body));
  return body;
}

async function register(client, identity = shop) {
  return (await success(await client('POST', '/api/register', identity))).shop;
}

async function queue(client) {
  return (await success(await client('GET', '/api/requests'))).requests;
}

function upload(files, fields = {}) {
  const body = new FormData();
  const info = { customer: 'Alex', color: 'color', copies: '2', pages: '1', notes: 'A4', ...fields };
  for (const [key, value] of Object.entries(info)) body.set(key, value);
  for (const [name, file] of files) body.append('files', file, name);
  return body;
}

test('shop registration, sign in, QR rotation and logout', async t => {
  const { client } = await fixture(t);
  const owner = client();
  const guest = client();
  assert.equal((await success(await owner('GET', '/api/session'))).shop, null);
  assert.equal((await guest('GET', '/api/qr')).status, 401);
  assert.equal((await guest('GET', '/api/events')).status, 401);
  assert.equal((await guest('GET', '/api/requests')).status, 401);

  const account = await register(owner);
  assert.equal(account.demo, false);
  assert.ok(account.uploadUrl.endsWith(account.token));
  assert.ok(account.token.length >= 20);
  assert.equal((await guest('POST', '/api/register', shop)).status, 409);
  const qr = await owner('GET', '/api/qr');
  assert.equal(qr.status, 200);
  assert.equal(qr.headers.get('content-type'), 'image/png');
  const before = await qr.arrayBuffer();
  assert.equal((await sharp(Buffer.from(before)).metadata()).format, 'png');

  const oldLink = '/api/upload/' + account.token;
  assert.deepEqual(await success(await guest('GET', oldLink)), { name: shop.name });
  const changed = await success(await owner('PATCH', '/api/shop', { name: 'Updated' }));
  assert.equal(changed.shop.name, 'Updated');
  assert.equal((await success(await guest('GET', oldLink))).name, 'Updated');
  const reset = await success(await owner('POST', '/api/shop/reset', {}));
  assert.notEqual(reset.shop.token, account.token);
  assert.notDeepEqual(await (await owner('GET', '/api/qr')).arrayBuffer(), before);
  assert.equal((await guest('GET', oldLink)).status, 404);
  assert.equal((await guest('POST', oldLink, upload([['a.pdf', await pdf()]]))).status, 404);
  assert.equal((await guest('GET', '/api/upload/' + reset.shop.token)).status, 200);

  assert.ok((await owner('POST', '/api/logout', {})).ok);
  assert.equal((await owner('GET', '/api/requests')).status, 401);
  const login = { email: shop.email, password: shop.password };
  assert.equal((await owner('POST', '/api/login', { ...login, password: 'wrong-password' })).status, 401);
  const signedIn = await success(await owner('POST', '/api/login', login));
  assert.equal(signedIn.shop.id, account.id);
  assert.equal(signedIn.shop.name, 'Updated');
});

test('multiple customers with the same name stay separate, files are private, and deletion works', async t => {
  const { client } = await fixture(t);
  const owner = client();
  const other = client();
  const guest = client();
  const { token } = await register(owner);
  await register(other, { ...shop, email: 'other@example.com' });
  const path = '/api/upload/' + token;
  const [pdfBlob, jpeg, png] = await Promise.all([pdf(), image('jpeg'), image('png')]);
  const [first, second] = await Promise.all([
    guest('POST', path, upload([['art.pdf', pdfBlob], ['art.jpg', jpeg]])).then(success),
    guest('POST', path, upload([['art.png', png]], { color: 'bw', copies: '3' })).then(success),
  ]);
  assert.notEqual(first.id, second.id);
  const requests = await queue(owner);
  assert.equal(requests.length, 2);
  assert.deepEqual(await queue(other), []);
  const request = requests.find(r => r.id === first.id);
  assert.equal(request.customer, 'Alex');
  assert.equal(request.status, 'pending');
  assert.equal(request.copies, 2);
  assert.equal(request.color, 'color');
  assert.equal(request.pages, '1');
  assert.equal(request.notes, 'A4');
  assert.ok(Number.isFinite(Date.parse(request.createdAt)));
  assert.equal(request.files.length, 2);
  const file = request.files.find(f => f.type === 'application/pdf');
  assert.equal(file.name, 'art.pdf');
  assert.equal(file.size, pdfBlob.size);
  const filePath = '/api/files/' + file.id;
  const requestPath = '/api/requests/' + request.id;
  assert.equal((await guest('GET', filePath)).status, 401);
  assert.equal((await other('GET', filePath)).status, 404);
  assert.equal((await other('DELETE', filePath)).status, 404);
  assert.equal((await other('PATCH', requestPath, { status: 'completed' })).status, 404);
  assert.equal((await other('DELETE', requestPath)).status, 404);
  const preview = await owner('GET', filePath);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('content-type'), 'application/pdf');
  assert.match(preview.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await preview.arrayBuffer(), await pdfBlob.arrayBuffer());

  for (const status of ['printing', 'completed']) {
    assert.ok((await owner('PATCH', requestPath, { status })).ok);
    assert.equal((await queue(owner)).find(r => r.id === first.id).status, status);
  }
  assert.ok((await owner('DELETE', filePath)).ok);
  assert.equal((await owner('GET', filePath)).status, 404);
  const remaining = (await queue(owner)).find(r => r.id === first.id).files;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].name, 'art.jpg');
  assert.ok((await owner('DELETE', requestPath)).ok);
  assert.equal((await owner('GET', '/api/files/' + remaining[0].id)).status, 404);
  assert.deepEqual((await queue(owner)).map(r => r.id), [second.id]);
});

test('validation rejects forged files, invalid preferences, large requests and foreign origins', async t => {
  const { client } = await fixture(t);
  const owner = client();
  const guest = client();
  const { token } = await register(owner);
  const path = '/api/upload/' + token;
  const valid = ['test.pdf', await pdf()];
  const forged = ['photo.png', new Blob(['invalid data'], { type: 'image/png' })];
  const cases = [
    upload([]),
    upload([valid, forged]),
    upload([valid], { customer: '   ' }),
    upload([valid], { color: 'invalid' }),
    upload([valid], { copies: '0' }),
    upload([valid], { copies: '100' }),
    upload([valid], { copies: '1.5' }),
    upload([valid], { notes: 'x'.repeat(501) }),
    upload(Array(6).fill(valid)),
  ];
  for (const data of cases) {
    const response = await guest('POST', path, data);
    assert.ok([400, 413].includes(response.status), await response.text());
  }
  const huge = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' });
  assert.equal((await guest('POST', path, upload([['large.pdf', huge]]))).status, 413);
  const crossSite = await owner('PATCH', '/api/shop', { name: 'Foreign' }, {
    headers: { origin: 'https://another.example.com' },
  });
  assert.equal(crossSite.status, 403);
  assert.deepEqual(await queue(owner), []);
});

test('24-hour retention prevents old file access and clears the queue', async t => {
  const { client, advance } = await fixture(t);
  const owner = client();
  const { token } = await register(owner);
  const guest = client();
  await success(await guest('POST', '/api/upload/' + token, upload([['a.pdf', await pdf()]])));
  const [{ files }] = await queue(owner);
  const path = '/api/files/' + files[0].id;
  advance(24 * 60 * 60 * 1000 + 1000);
  await success(await owner('POST', '/api/login', { email: shop.email, password: shop.password }));
  assert.equal((await owner('GET', path)).status, 404);
  assert.deepEqual(await queue(owner), []);
});

test('a restart preserves the session, queue, print preferences and Unicode filenames', async t => {
  const { client, restart } = await fixture(t);
  const owner = client();
  const guest = client();
  const { token } = await register(owner);
  const body = new FormData();
  body.append('customer', 'பிரியா');
  body.append('files', await image('jpeg'), 'படிவம்.jpg');
  const { id } = await success(await guest('POST', '/api/upload/' + token, body));
  assert.ok((await owner('PATCH', '/api/requests/' + id, { status: 'printing' })).ok);
  await restart();
  const [request] = await queue(owner);
  assert.equal(request.id, id);
  assert.equal(request.customer, 'பிரியா');
  assert.equal(request.color, 'bw');
  assert.equal(request.copies, 1);
  assert.equal(request.status, 'printing');
  assert.equal(request.files[0].name, 'படிவம்.jpg');
  const path = '/api/files/' + request.files[0].id;
  assert.equal((await owner('GET', path)).status, 200);
  assert.ok((await owner('DELETE', path)).ok);
  assert.deepEqual(await queue(owner), []);
});

test('the live stream refreshes on upload', { timeout: 12_000 }, async t => {
  const { client } = await fixture(t);
  const owner = client();
  const { token } = await register(owner);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const stream = await owner('GET', '/api/events', undefined, { signal: controller.signal });
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  const guest = client();
  await success(await guest('POST', '/api/upload/' + token, upload([['a.pdf', await pdf()]])));
  let payload = '';
  while (!payload.includes('data: refresh')) {
    const { done, value } = await reader.read();
    assert.equal(done, false);
    payload += value;
  }
  controller.abort();
});

test('each demo shop opens real sample files in a separate queue', async t => {
  const { client } = await fixture(t);
  const first = client();
  const second = client();
  const demo = (await success(await first('POST', '/api/demo', {}))).shop;
  assert.equal(demo.demo, true);
  const original = await queue(first);
  assert.equal(original.length, 8);
  for (const { files } of original) {
    for (const file of files) {
      const response = await first('GET', '/api/files/' + file.id);
      assert.equal(response.status, 200);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (file.type === 'application/pdf') {
        assert.ok((await PDFDocument.load(buffer)).getPageCount() > 0);
      } else {
        assert.ok((await sharp(buffer).metadata()).width > 0);
      }
    }
  }
  const secondShop = (await success(await second('POST', '/api/demo', {}))).shop;
  assert.notEqual(secondShop.token, demo.token);
  assert.ok((await first('DELETE', '/api/requests/' + original[0].id)).ok);
  assert.equal((await queue(first)).length, 7);
  assert.equal((await queue(second)).length, 8);
});
