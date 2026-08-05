const express = require('express');
const path = require('path');
const QRCode = require('qrcode');
const { generatePixPayload, parsePayload } = require('./pix');

const app = express();
const PORT = process.env.PORT || 3001;

// Chave fixa do servidor (opcional). Quando definida, o endpoint IGNORA a
// chave enviada pelo cliente e usa sempre esta — é assim que você expõe a
// API na internet sem deixar alguém redirecionar a cobrança para a chave
// dele. Sem ela, a chave vem da query string (bom só para uso interno).
const CHAVE_FIXA = process.env.PIX_CHAVE || '';

// CORS — permite requisições de qualquer origem
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.set('Access-Control-Allow-Headers', '*');

  // Responde imediatamente ao preflight
  if (req.method === 'OPTIONS') return res.sendStatus(204);

  next();
});

app.use(express.static(path.join(__dirname, 'publico')));

const qrOptions = {
  errorCorrectionLevel: 'M',
  type: 'png',
  // margin é a "quiet zone": a borda branca que o leitor usa para achar
  // onde o código começa. QR colado no fundo, principalmente impresso,
  // vira QR que não lê.
  margin: 2,
  width: 300,
  color: {
    dark: '#000000',
    light: '#ffffff',
  },
};

/**
 * GET /api/v1
 * Parâmetros: nome, cidade, chave, valor, saida
 *
 * saida=qr   → imagem PNG (padrão)
 * saida=txt  → texto do payload PIX
 * saida=json → JSON com o payload e o QR Code (data URL base64) juntos
 */
app.get('/api/v1', async (req, res) => {
  const { nome, cidade, valor, saida = 'qr' } = req.query;
  const chave = CHAVE_FIXA || req.query.chave;

  if (!chave) return res.status(400).json({ erro: 'Parâmetro "chave" é obrigatório' });
  if (!nome) return res.status(400).json({ erro: 'Parâmetro "nome" é obrigatório' });
  if (!cidade) return res.status(400).json({ erro: 'Parâmetro "cidade" é obrigatório' });

  try {
    const payload = generatePixPayload({ chave, nome, cidade, valor });

    if (saida === 'txt') {
      return res.type('text/plain').send(payload);
    }

    if (saida === 'json') {
      // Retorna payload + QR Code (data URL base64) juntos
      const qrDataUrl = await QRCode.toDataURL(payload, qrOptions);
      res.set('Cache-Control', 'no-store');
      return res.json({ payload, qrcode: qrDataUrl });
    }

    // Gera QR Code como buffer PNG
    const pngBuffer = await QRCode.toBuffer(payload, qrOptions);

    res.set('Content-Type', 'image/png');
    // no-store é o detalhe mais importante daqui: a URL só muda na query
    // string, então um cache no caminho poderia entregar ao próximo cliente
    // o QR Code da cobrança anterior — com o valor ou a chave de outra pessoa.
    res.set('Cache-Control', 'no-store');
    return res.send(pngBuffer);

  } catch (err) {
    return res.status(500).json({ erro: err.message });
  }
});

/**
 * GET /api/v1/debug — devolve o payload destrinchado campo a campo.
 *
 * É a ferramenta que economiza o ciclo "gera QR, pega o celular, escaneia,
 * abre o banco": aqui você vê exatamente o que foi parar dentro do payload.
 */
app.get('/api/v1/debug', (req, res) => {
  const { nome, cidade, valor } = req.query;
  const chave = CHAVE_FIXA || req.query.chave;

  if (!chave) return res.status(400).json({ erro: 'Parâmetro "chave" é obrigatório' });
  if (!nome) return res.status(400).json({ erro: 'Parâmetro "nome" é obrigatório' });
  if (!cidade) return res.status(400).json({ erro: 'Parâmetro "cidade" é obrigatório' });

  try {
    const payload = generatePixPayload({ chave, nome, cidade, valor });
    return res.json({
      payload,
      tamanho: payload.length,
      crc: payload.slice(-4),
      campos: parsePayload(payload),
    });
  } catch (err) {
    return res.status(500).json({ erro: err.message });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`QR Code PIX API rodando em http://localhost:${PORT}`);
    console.log(`Demo:    http://localhost:${PORT}/`);
    console.log(`Exemplo: http://localhost:${PORT}/api/v1?chave=email@exemplo.com&nome=Joao%20Silva&cidade=Sao%20Paulo&valor=10.00&saida=qr`);
    if (CHAVE_FIXA) console.log(`Chave fixa do servidor ativa (PIX_CHAVE): ${CHAVE_FIXA}`);
  });
}

module.exports = app;
