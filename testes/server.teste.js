const { test, before, after } = require('node:test');
const assert = require('node:assert');
const app = require('../server');

let servidor;
let base;

before(async () => {
  await new Promise((ok) => {
    servidor = app.listen(0, () => {
      base = `http://127.0.0.1:${servidor.address().port}`;
      ok();
    });
  });
});

after(() => servidor.close());

const url = (q) => `${base}/api/v1?${new URLSearchParams(q)}`;
const PADRAO = { chave: 'paloma@exemplo.com.br', nome: 'Paloma Macetko', cidade: 'Sao Paulo' };

test('saida=qr devolve PNG de verdade', async () => {
  const r = await fetch(url({ ...PADRAO, valor: '10.00' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('content-type'), 'image/png');
  const buf = Buffer.from(await r.arrayBuffer());
  // assinatura do formato PNG
  assert.deepStrictEqual(buf.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
});

test('saida=qr manda no-store para nao cachear cobranca', async () => {
  const r = await fetch(url(PADRAO));
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
});

test('saida=txt devolve o payload cru', async () => {
  const r = await fetch(url({ ...PADRAO, valor: '10.00', saida: 'txt' }));
  const txt = await r.text();
  assert.match(r.headers.get('content-type'), /text\/plain/);
  assert.strictEqual(txt, '00020126430014br.gov.bcb.pix0121paloma@exemplo.com.br'
    + '520400005303986540510.005802BR5914Paloma Macetko6009Sao Paulo62070503***63040D10');
});

test('saida=json devolve payload e data URL juntos', async () => {
  const r = await fetch(url({ ...PADRAO, valor: '10.00', saida: 'json' }));
  const j = await r.json();
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.ok(j.payload.startsWith('0002'));
  assert.ok(j.qrcode.startsWith('data:image/png;base64,'));
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
});

test('parametros obrigatorios ausentes devolvem 400', async () => {
  for (const faltando of ['chave', 'nome', 'cidade']) {
    const q = { ...PADRAO };
    delete q[faltando];
    const r = await fetch(url(q));
    assert.strictEqual(r.status, 400, `${faltando} ausente deveria dar 400`);
    const j = await r.json();
    assert.match(j.erro, new RegExp(faltando));
  }
});

test('CORS liberado e preflight respondido', async () => {
  const r = await fetch(url(PADRAO), { method: 'OPTIONS' });
  assert.strictEqual(r.status, 204);
  assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
});

test('debug destrincha o payload campo a campo', async () => {
  const r = await fetch(`${base}/api/v1/debug?${new URLSearchParams({ ...PADRAO, valor: '10.00' })}`);
  const j = await r.json();
  assert.strictEqual(j.crc, '0D10');
  assert.strictEqual(j.tamanho, j.payload.length);
  assert.deepStrictEqual(j.campos.map((c) => c.id), ['00', '26', '52', '53', '54', '58', '59', '60', '62', '63']);
});

test('a pagina de demonstracao e servida na raiz', async () => {
  const r = await fetch(`${base}/`);
  assert.strictEqual(r.status, 200);
  assert.match(await r.text(), /QR Code PIX/i);
});
