/**
 * Roda o gerador sem subir servidor nenhum e imprime o resultado.
 *
 *     node exemplo.js
 *
 * Serve para ver o payload nascendo e conferir campo a campo — é o ciclo
 * de depuração mais rápido que existe aqui: nada de gerar imagem, pegar o
 * celular, escanear e abrir o banco.
 */

const { generatePixPayload, parsePayload } = require('./pix');

const BASE = {
  chave: 'paloma@exemplo.com.br',
  nome: 'Paloma Macetko',
  cidade: 'Sao Paulo',
};

/** Imprime a árvore de campos TLV, com os aninhados indentados. */
function mostrarCampos(campos, ind = '') {
  for (const c of campos) {
    console.log(`${ind}${c.id} (${String(c.len).padStart(2, '0')}) ${c.valor}`);
    if (c.filhos) mostrarCampos(c.filhos, ind + '    ');
  }
}

function bloco(titulo, args) {
  const p = generatePixPayload(args);
  console.log(`\n${titulo}`);
  console.log(p);
  console.log(`tamanho: ${p.length} | CRC: ${p.slice(-4)}`);
  return p;
}

console.log('='.repeat(70));
console.log('  Gerador de payload PIX estatico — exemplos');
console.log('='.repeat(70));

const p1 = bloco('1) chave e-mail, valor fixo de R$ 10,00:', { ...BASE, valor: '10.00' });

console.log('\n   campos:');
mostrarCampos(parsePayload(p1), '   ');

bloco('2) mesma coisa, sem valor (o pagador digita):', BASE);

bloco('3) nome com acento e cidade longa (veja o corte):', {
  ...BASE,
  nome: 'Paloma Macetko Comercio de Software LTDA',
  cidade: 'Sao Jose do Rio Preto',
  valor: '1234,50',
});

bloco('4) chave de telefone — repare no +55 (E.164):', {
  ...BASE,
  chave: '(17) 99999-8888',
  valor: '25,90',
});

bloco('5) chave CPF — 11 digitos tambem, mas SEM +55:', {
  ...BASE,
  chave: '123.456.789-09',
});

console.log('\n' + '='.repeat(70));
console.log('  A armadilha do valor: invalido nao da erro, some calado');
console.log('='.repeat(70));

for (const v of ['10', '10.5', '10,50', '0', ' ', 'abc']) {
  const p = generatePixPayload({ ...BASE, valor: v });
  const c54 = parsePayload(p).find((c) => c.id === '54');
  console.log(`  valor=${JSON.stringify(v).padEnd(8)} -> campo 54: ${c54 ? c54.valor : '(AUSENTE — QR de valor livre)'}`);
}

console.log('');
