/**
 * Roda o gerador sem precisar de servidor:
 *
 *     node exemplo.js
 */

const { gerarPayloadPix, lerPayload } = require('./pix');

const RECEBEDOR = {
  chave: 'paloma@exemplo.com.br',
  nome: 'Paloma Macetko',
  cidade: 'Sao Paulo',
};

function mostrar(titulo, dados) {
  const payload = gerarPayloadPix(dados);
  console.log('\n' + titulo);
  console.log(payload);
  return payload;
}

// Mostra os campos, indentando os que ficam dentro de outros.
function mostrarCampos(campos, espaco = '') {
  for (const campo of campos) {
    const tamanho = String(campo.tamanho).padStart(2, '0');
    console.log(`${espaco}${campo.id} (${tamanho}) ${campo.valor}`);
    if (campo.dentro) mostrarCampos(campo.dentro, espaco + '    ');
  }
}

const payload = mostrar('1) chave de e-mail, com valor de R$ 10,00:',
  { ...RECEBEDOR, valor: '10.00' });

console.log('\n   os campos deste payload:');
mostrarCampos(lerPayload(payload), '   ');

mostrar('2) sem valor — o pagador escolhe quanto pagar:', RECEBEDOR);

mostrar('3) nome comprido: repare que ele é cortado em 25 letras:',
  { ...RECEBEDOR, nome: 'Paloma Macetko Comercio de Software LTDA' });

mostrar('4) chave de telefone: repare no +55 que foi acrescentado:',
  { ...RECEBEDOR, chave: '(17) 99999-8888' });

mostrar('5) chave de CPF: também tem 11 dígitos, mas NÃO leva o +55:',
  { ...RECEBEDOR, chave: '123.456.789-09' });

console.log('\n\nO valor inválido não dá erro: o campo some e o QR Code');
console.log('passa a aceitar qualquer quantia.\n');

for (const valor of ['10', '10,50', '0', 'abc']) {
  const campos = lerPayload(gerarPayloadPix({ ...RECEBEDOR, valor }));
  const campoValor = campos.find((c) => c.id === '54');
  const texto = campoValor ? `R$ ${campoValor.valor}` : 'sem valor definido';
  console.log(`   valor "${valor}" -> ${texto}`);
}

console.log('');
