const { test } = require('node:test');
const assert = require('node:assert');
const {
  generatePixPayload,
  parsePayload,
  validarValor,
  crc16,
  emv,
  sanitize,
  normalizeChave,
} = require('../pix');

const BASE = { chave: 'paloma@exemplo.com.br', nome: 'Paloma Macetko', cidade: 'Sao Paulo' };

/** Acha o valor de um campo de primeiro nível, ou null se ausente. */
function campo(payload, id) {
  const c = parsePayload(payload).find((x) => x.id === id);
  return c ? c.valor : null;
}

// ---------------------------------------------------------------- emv()

test('emv monta ID + tamanho de 2 digitos + valor', () => {
  assert.strictEqual(emv('58', 'BR'), '5802BR');
});

test('emv preenche o tamanho com zero a esquerda', () => {
  // 3 caracteres tem que virar "03", nunca "3"
  assert.strictEqual(emv('53', '986'), '5303986');
});

test('emv lida com valor de 10+ caracteres sem quebrar', () => {
  assert.strictEqual(emv('00', 'br.gov.bcb.pix'), '0014br.gov.bcb.pix');
});

// -------------------------------------------------------------- crc16()

test('crc16 confere com implementacao independente por tabela', () => {
  const tab = [];
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
    tab[i] = c;
  }
  const porTabela = (s) => {
    let crc = 0xFFFF;
    for (const ch of Buffer.from(s, 'utf8')) crc = ((crc << 8) & 0xFFFF) ^ tab[((crc >> 8) ^ ch) & 0xFF];
    return crc.toString(16).toUpperCase().padStart(4, '0');
  };
  for (const s of ['123456789', 'br.gov.bcb.pix', generatePixPayload(BASE).slice(0, -4)]) {
    assert.strictEqual(crc16(s), porTabela(s), `divergiu para: ${s}`);
  }
});

test('crc16 devolve sempre 4 digitos, mesmo comecando com zero', () => {
  // Este payload produz 0D10 — o caso que quebraria sem o padStart
  const p = generatePixPayload({ ...BASE, valor: '10.00' });
  assert.strictEqual(p.slice(-4), '0D10');
  assert.strictEqual(p.slice(-4).length, 4);
});

test('crc16 do valor conhecido CRC-16/CCITT-FALSE', () => {
  assert.strictEqual(crc16('123456789'), '29B1');
});

// ----------------------------------------------------------- sanitize()

test('sanitize remove acento preservando a letra', () => {
  assert.strictEqual(sanitize('João Ação', 25), 'Joao Acao');
});

test('sanitize remove simbolos e colapsa os espacos que sobram', () => {
  assert.strictEqual(sanitize('João  Ação & Cia.', 25), 'Joao Acao Cia');
});

test('sanitize trunca no limite informado', () => {
  assert.strictEqual(sanitize('Paloma Macetko Comercio de Software LTDA', 25), 'Paloma Macetko Comercio d');
  assert.strictEqual(sanitize('Sao Jose do Rio Preto', 15), 'Sao Jose do Rio');
});

test('sanitize remove espaco nas pontas', () => {
  assert.strictEqual(sanitize('  Ana   Maria  ', 25), 'Ana Maria');
});

// ------------------------------------------------------ normalizeChave()

test('normalizeChave mantem e-mail intacto', () => {
  assert.strictEqual(normalizeChave('paloma@exemplo.com.br'), 'paloma@exemplo.com.br');
});

test('normalizeChave mantem chave aleatoria (UUID) intacta', () => {
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  assert.strictEqual(normalizeChave(uuid), uuid);
});

test('normalizeChave converte celular com mascara para E.164', () => {
  assert.strictEqual(normalizeChave('(17) 99999-8888'), '+5517999998888');
});

test('normalizeChave converte celular sem mascara para E.164', () => {
  assert.strictEqual(normalizeChave('17999998888'), '+5517999998888');
});

test('normalizeChave NAO adiciona +55 em CPF (mesmos 11 digitos)', () => {
  assert.strictEqual(normalizeChave('123.456.789-09'), '12345678909');
});

test('normalizeChave mantem CNPJ so com digitos', () => {
  assert.strictEqual(normalizeChave('12.345.678/0001-95'), '12345678000195');
});

test('normalizeChave respeita quem ja mandou em E.164', () => {
  assert.strictEqual(normalizeChave('+5517999998888'), '+5517999998888');
});

test('normalizeChave adiciona + em numero que ja tem o 55', () => {
  assert.strictEqual(normalizeChave('5517999998888'), '+5517999998888');
});

test('normalizeChave trata telefone fixo de 10 digitos', () => {
  assert.strictEqual(normalizeChave('1733334444'), '+551733334444');
});

// -------------------------------------------------- generatePixPayload()

test('payload completo bate com a saida conhecida', () => {
  const esperado = '00020126430014br.gov.bcb.pix0121paloma@exemplo.com.br'
    + '520400005303986540510.005802BR5914Paloma Macetko6009Sao Paulo62070503***63040D10';
  assert.strictEqual(generatePixPayload({ ...BASE, valor: '10.00' }), esperado);
});

test('payload sem valor omite o campo 54', () => {
  const p = generatePixPayload(BASE);
  assert.strictEqual(campo(p, '54'), null);
});

test('campos obrigatorios estao presentes e corretos', () => {
  const p = generatePixPayload({ ...BASE, valor: '10.00' });
  assert.strictEqual(campo(p, '00'), '01');
  assert.strictEqual(campo(p, '52'), '0000');
  assert.strictEqual(campo(p, '53'), '986');
  assert.strictEqual(campo(p, '58'), 'BR');
  assert.strictEqual(campo(p, '59'), 'Paloma Macetko');
  assert.strictEqual(campo(p, '60'), 'Sao Paulo');
});

test('campo 26 traz o GUI e a chave aninhados', () => {
  const p = generatePixPayload(BASE);
  const c26 = parsePayload(p).find((x) => x.id === '26');
  assert.strictEqual(c26.filhos[0].valor, 'br.gov.bcb.pix');
  assert.strictEqual(c26.filhos[1].valor, 'paloma@exemplo.com.br');
});

test('campo 62 traz o txid generico ***', () => {
  const p = generatePixPayload(BASE);
  const c62 = parsePayload(p).find((x) => x.id === '62');
  assert.strictEqual(c62.filhos[0].id, '05');
  assert.strictEqual(c62.filhos[0].valor, '***');
});

test('o CRC fecha o payload e confere com o recalculo', () => {
  const p = generatePixPayload({ ...BASE, valor: '99.90' });
  assert.strictEqual(p.slice(-8, -4), '6304');
  assert.strictEqual(p.slice(-4), crc16(p.slice(0, -4)));
});

test('valor aceita virgula como separador decimal', () => {
  assert.strictEqual(campo(generatePixPayload({ ...BASE, valor: '10,50' }), '54'), '10.50');
});

test('valor inteiro vira duas casas decimais', () => {
  assert.strictEqual(campo(generatePixPayload({ ...BASE, valor: '10' }), '54'), '10.00');
});

test('valor numerico (nao string) tambem funciona', () => {
  assert.strictEqual(campo(generatePixPayload({ ...BASE, valor: 1234.5 }), '54'), '1234.50');
});

test('valor invalido ou zero omite o campo 54 em silencio', () => {
  // Comportamento deliberado: gera QR de valor livre em vez de erro
  for (const v of ['0', '0.00', ' ', 'abc', '', -5]) {
    assert.strictEqual(campo(generatePixPayload({ ...BASE, valor: v }), '54'), null, `falhou para ${JSON.stringify(v)}`);
  }
});

test('nome e cidade sao sanitizados dentro do payload', () => {
  const p = generatePixPayload({ ...BASE, nome: 'João Ação & Cia.', cidade: 'São José do Rio Preto' });
  assert.strictEqual(campo(p, '59'), 'Joao Acao Cia');
  assert.strictEqual(campo(p, '60'), 'Sao Jose do Rio');
});

test('chave de telefone entra no payload em E.164', () => {
  const p = generatePixPayload({ ...BASE, chave: '(17) 99999-8888' });
  const c26 = parsePayload(p).find((x) => x.id === '26');
  assert.strictEqual(c26.filhos[1].valor, '+5517999998888');
});

test('campos obrigatorios ausentes lancam erro', () => {
  assert.throws(() => generatePixPayload({ nome: 'X', cidade: 'Y' }), /Chave PIX/);
  assert.throws(() => generatePixPayload({ chave: 'a@b.c', cidade: 'Y' }), /Nome/);
  assert.throws(() => generatePixPayload({ chave: 'a@b.c', nome: 'X' }), /Cidade/);
});

// ------------------------------------------------------- parsePayload()

test('parsePayload consome o payload inteiro sem sobra', () => {
  const p = generatePixPayload({ ...BASE, valor: '10.00' });
  const campos = parsePayload(p);
  const soma = campos.reduce((t, c) => t + 4 + c.len, 0);
  assert.strictEqual(soma, p.length);
});

test('parsePayload devolve os campos na ordem crescente de ID', () => {
  const ids = parsePayload(generatePixPayload({ ...BASE, valor: '10.00' })).map((c) => c.id);
  assert.deepStrictEqual(ids, ['00', '26', '52', '53', '54', '58', '59', '60', '62', '63']);
});

test('o campo 63 (CRC) e sempre o ultimo', () => {
  const campos = parsePayload(generatePixPayload(BASE));
  assert.strictEqual(campos[campos.length - 1].id, '63');
});

// ------------------------------------------------------- validarValor()

test('validarValor aceita ponto e virgula', () => {
  assert.strictEqual(validarValor('10.50'), 10.5);
  assert.strictEqual(validarValor('10,50'), 10.5);
});

test('validarValor recusa o que o gerador engoliria calado', () => {
  for (const v of ['abc', ' ', '0', '-1', '']) {
    assert.throws(() => validarValor(v), /Valor inválido/, `deveria recusar ${JSON.stringify(v)}`);
  }
});
