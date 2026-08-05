/**
 * Gerador de Payload PIX estático (padrão EMV QR Code - BACEN)
 *
 * O payload é uma sequência de blocos TLV (Tag-Length-Value):
 *
 *     ID (2 dígitos) + TAMANHO (2 dígitos) + VALOR
 *
 * Não há separador entre os campos: cada bloco declara quantos caracteres
 * ocupa, e o próximo começa exatamente ali. O último campo (63) é um CRC16
 * calculado sobre todo o restante do payload.
 */

/**
 * CRC16-CCITT (FALSE): polinômio 0x1021, valor inicial 0xFFFF.
 *
 * O resultado sai como 4 dígitos hexadecimais maiúsculos, concatenados ao
 * final do payload.
 */
function crc16(str) {
  let crc = 0xFFFF;
  const buf = Buffer.from(str, 'utf8');
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      // Máscara obrigatória: em JavaScript `<<` opera em 32 bits, então sem
      // ela os bits escapam da faixa de 16 e o resultado sai errado. Em C o
      // uint16_t truncava sozinho — este é o bug clássico ao portar CRC.
      crc &= 0xFFFF;
    }
  }
  // padStart: um CRC como 0x0D10 viraria "d10" (3 chars) e quebraria o
  // tamanho declarado de 4. Acontece em 1 payload a cada 16.
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Monta um bloco TLV. O tamanho tem SEMPRE dois dígitos: um valor de 3
 * caracteres é "03", nunca "3" — senão o leitor conta errado daí em diante.
 */
function emv(id, value) {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

/**
 * Remove o que o BACEN não aceita em nome e cidade, e trunca no limite.
 *
 * A ordem das operações importa: `normalize('NFD')` decompõe "ã" em "a" +
 * til, e só então a faixa de diacríticos é removida — o que preserva a
 * letra. Invertendo, o filtro alfanumérico comeria o "ã" inteiro e "João"
 * viraria "Joo".
 */
function sanitize(str, maxLen) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos
    .replace(/[^a-zA-Z0-9 ]/g, '')   // só alfanumérico e espaço
    .replace(/\s+/g, ' ')            // colapsa espaços múltiplos em um só
    .trim()
    .substring(0, maxLen);
}

/**
 * Normaliza a chave PIX.
 *
 * Telefones devem estar no formato E.164 (+55DDDNNNNNNNN). O BACEN não
 * reconhece a chave de telefone sem o prefixo internacional, o que faz o
 * banco recusar o QR Code mesmo com CRC válido.
 */
function normalizeChave(chave) {
  const k = chave.trim();

  // E-mail ou chave aleatória (UUID) contêm letras: mantém como está.
  // (telefone/CPF/CNPJ são compostos só por dígitos e símbolos de máscara)
  if (/[a-zA-Z]/.test(k)) return k;

  // Já em formato E.164: mantém.
  if (k.startsWith('+')) return k;

  const digits = k.replace(/\D/g, '');

  // Telefone já com código do país (12-13 dígitos iniciando em 55): adiciona +
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return `+${digits}`;
  }

  // Celular brasileiro: 11 dígitos com o 9º dígito = '9' (DDD + 9XXXXXXXX).
  // Isso o distingue de um CPF (que também tem 11 dígitos).
  if (digits.length === 11 && digits[2] === '9') {
    return `+55${digits}`;
  }

  // Telefone fixo: 10 dígitos (DDD + 8 dígitos).
  if (digits.length === 10) {
    return `+55${digits}`;
  }

  // CPF (11) / CNPJ (14) ou qualquer outro formato: mantém os dígitos.
  return digits || k;
}

/**
 * Monta o payload PIX estático completo, já com o CRC.
 *
 * Atenção ao campo 54 (valor): ele é OPCIONAL. Um valor inválido — texto,
 * vazio ou <= 0 — faz o campo ser omitido em silêncio, gerando um QR de
 * valor livre em vez de erro. Se o valor for obrigatório na sua aplicação,
 * valide antes de chamar esta função (veja `validarValor` abaixo).
 */
function generatePixPayload({ chave, nome, cidade, valor }) {
  if (!chave) throw new Error('Chave PIX é obrigatória');
  if (!nome) throw new Error('Nome do recebedor é obrigatório');
  if (!cidade) throw new Error('Cidade é obrigatória');

  const nomeSanitizado = sanitize(nome, 25);
  const cidadeSanitizada = sanitize(cidade, 15);

  // ID 26 - Merchant Account Information (PIX)
  const gui = emv('00', 'br.gov.bcb.pix');
  const chaveEmv = emv('01', normalizeChave(chave));
  const merchantInfo = emv('26', gui + chaveEmv);

  // ID 54 - Valor (opcional)
  let valorEmv = '';
  if (valor) {
    const num = parseFloat(String(valor).replace(',', '.'));
    if (!isNaN(num) && num > 0) {
      valorEmv = emv('54', num.toFixed(2));
    }
  }

  // ID 62 - Additional Data (txid obrigatório, usar "***" para genérico)
  const additionalData = emv('62', emv('05', '***'));

  const payload =
    emv('00', '01') +              // Payload Format Indicator
    merchantInfo +                 // Merchant Account Information
    emv('52', '0000') +            // MCC
    emv('53', '986') +             // Moeda BRL
    valorEmv +                     // Valor (se informado)
    emv('58', 'BR') +              // País
    emv('59', nomeSanitizado) +    // Nome recebedor
    emv('60', cidadeSanitizada) +  // Cidade
    additionalData +               // Additional Data
    '6304';                        // CRC placeholder

  return payload + crc16(payload);
}

/**
 * Converte o valor para número, lançando erro se for inválido.
 *
 * Use quando o valor for OBRIGATÓRIO na sua aplicação — o
 * `generatePixPayload` engole valores inválidos de propósito, para permitir
 * o QR de valor livre.
 */
function validarValor(valor) {
  const num = parseFloat(String(valor).replace(',', '.'));
  if (isNaN(num) || num <= 0) {
    throw new Error(`Valor inválido: ${JSON.stringify(valor)}`);
  }
  return num;
}

/**
 * Percorre um payload EMV e devolve os campos em árvore. Ferramenta de
 * depuração: se sobrar caractere solto ou aparecer lixo no meio, algum
 * campo declarou o tamanho errado — e o ponto onde a bagunça começa é o
 * campo culpado.
 */
function parsePayload(str) {
  const campos = [];
  let i = 0;
  while (i < str.length) {
    const id = str.substr(i, 2);
    const len = parseInt(str.substr(i + 2, 2), 10);
    if (isNaN(len)) throw new Error(`Tamanho inválido na posição ${i + 2}`);
    const valor = str.substr(i + 4, len);
    const campo = { id, len, valor };
    // 26 e 62 carregam blocos TLV aninhados
    if (id === '26' || id === '62') campo.filhos = parsePayload(valor);
    campos.push(campo);
    i += 4 + len;
  }
  return campos;
}

module.exports = {
  generatePixPayload,
  parsePayload,
  validarValor,
  crc16,
  emv,
  sanitize,
  normalizeChave,
};
