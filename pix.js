/**
 * Gerador de payload PIX estático (padrão EMV QR Code do BACEN).
 *
 * O payload é uma sequência de blocos no formato:
 *
 *     ID (2 dígitos) + TAMANHO (2 dígitos) + VALOR
 *
 * Sem separador: cada bloco diz quantos caracteres ocupa, e o próximo
 * começa logo em seguida. O último bloco (63) é um checksum de tudo.
 */

/** Monta um bloco. O tamanho tem SEMPRE 2 dígitos: "03", nunca "3". */
function emv(id, valor) {
  const tamanho = valor.length.toString().padStart(2, '0');
  return id + tamanho + valor;
}

/** Calcula o CRC16-CCITT exigido pelo padrão. */
function crc16(texto) {
  let crc = 0xFFFF;
  const bytes = Buffer.from(texto, 'utf8');

  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xFFFF; // sem isto o número cresce além de 16 bits e sai errado
    }
  }

  // padStart: um CRC como 0x0D10 viraria "D10" (3 dígitos) e quebraria o
  // tamanho declarado de 4.
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Prepara nome e cidade: o padrão só aceita letras, números e espaço.
 *
 * A ordem importa. O `normalize('NFD')` separa o "ã" em "a" + til, e só
 * então o til é removido — preservando a letra. Ao contrário, o filtro
 * comeria o "ã" inteiro e "João" viraria "Joo".
 */
function limpar(texto, tamanhoMaximo) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // tira os acentos
    .replace(/[^a-zA-Z0-9 ]/g, '')   // só letras, números e espaço
    .replace(/\s+/g, ' ')            // espaços repetidos viram um só
    .trim()
    .substring(0, tamanhoMaximo);
}

/**
 * Ajusta a chave PIX.
 *
 * Telefone precisa do código do país (+55), senão o banco recusa o QR
 * Code mesmo estando tudo certo. O problema é distinguir um celular de um
 * CPF: os dois têm 11 dígitos. A pista é o "9" logo depois do DDD.
 */
function ajustarChave(chave) {
  const texto = chave.trim();

  // E-mail e chave aleatória têm letras: já estão prontos.
  if (/[a-zA-Z]/.test(texto)) return texto;

  // Já veio com o +55.
  if (texto.startsWith('+')) return texto;

  const digitos = texto.replace(/\D/g, '');

  // Já tem o 55 na frente, só falta o "+".
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) {
    return '+' + digitos;
  }

  // Celular: 11 dígitos com "9" na terceira posição (DDD + 9XXXXXXXX).
  if (digitos.length === 11 && digitos[2] === '9') {
    return '+55' + digitos;
  }

  // Telefone fixo: 10 dígitos.
  if (digitos.length === 10) {
    return '+55' + digitos;
  }

  // CPF, CNPJ ou qualquer outro: fica como está.
  return digitos || texto;
}

/**
 * Monta o payload completo.
 *
 * Cuidado com o valor: ele é opcional. Se vier algo inválido (texto,
 * vazio ou zero), o campo simplesmente não entra e o QR Code passa a
 * aceitar qualquer quantia — sem dar erro nenhum.
 */
function gerarPayloadPix({ chave, nome, cidade, valor }) {
  if (!chave) throw new Error('Chave PIX é obrigatória');
  if (!nome) throw new Error('Nome do recebedor é obrigatório');
  if (!cidade) throw new Error('Cidade é obrigatória');

  // Campo 26: identificador do PIX + a chave, um bloco dentro do outro.
  const dadosDaConta = emv('26',
    emv('00', 'br.gov.bcb.pix') +
    emv('01', ajustarChave(chave))
  );

  // Campo 54: o valor, se houver.
  let campoValor = '';
  if (valor) {
    const numero = parseFloat(String(valor).replace(',', '.'));
    if (!isNaN(numero) && numero > 0) {
      campoValor = emv('54', numero.toFixed(2));
    }
  }

  const payload =
    emv('00', '01') +                     // versão do formato
    dadosDaConta +                        // chave PIX
    emv('52', '0000') +                   // categoria (nenhuma)
    emv('53', '986') +                    // moeda: real
    campoValor +                          // valor (opcional)
    emv('58', 'BR') +                     // país
    emv('59', limpar(nome, 25)) +         // nome do recebedor
    emv('60', limpar(cidade, 15)) +       // cidade
    emv('62', emv('05', '***')) +         // identificador da cobrança
    '6304';                               // início do checksum

  return payload + crc16(payload);
}

/**
 * Separa o payload em campos, para conferir o que foi gerado.
 * Útil para entender o formato e para achar erro.
 */
function lerPayload(payload) {
  const campos = [];
  let i = 0;

  while (i < payload.length) {
    const id = payload.substr(i, 2);
    const tamanho = parseInt(payload.substr(i + 2, 2), 10);
    const valor = payload.substr(i + 4, tamanho);

    const campo = { id, tamanho, valor };
    // Os campos 26 e 62 têm outros campos dentro deles.
    if (id === '26' || id === '62') campo.dentro = lerPayload(valor);

    campos.push(campo);
    i += 4 + tamanho;
  }

  return campos;
}

module.exports = { gerarPayloadPix, lerPayload };
