const express = require('express');
const path = require('path');
const QRCode = require('qrcode');
const { gerarPayloadPix, lerPayload } = require('./pix');

const app = express();
const PORTA = process.env.PORT || 3010;

// Chave fixa (opcional). Se definida, o servidor usa sempre esta chave e
// ignora a que vier na URL — é o que impede alguém de trocar o parâmetro
// e receber o pagamento na conta dele.
const CHAVE_FIXA = process.env.PIX_CHAVE || '';

// Libera o acesso a partir de qualquer site.
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Serve a página de demonstração.
app.use(express.static(path.join(__dirname, 'publico')));

const opcoesQrCode = {
  width: 300,
  margin: 2, // a borda branca que o leitor usa para achar o código
};

/**
 * GET /api/v1
 *
 * Parâmetros: chave, nome, cidade, valor (opcional) e saida.
 *
 *   saida=qr   imagem PNG (padrão)
 *   saida=txt  o texto do payload
 *   saida=json os dois juntos
 */
app.get('/api/v1', async (req, res) => {
  const { nome, cidade, valor, saida = 'qr' } = req.query;
  const chave = CHAVE_FIXA || req.query.chave;

  if (!chave) return res.status(400).json({ erro: 'Informe a chave' });
  if (!nome) return res.status(400).json({ erro: 'Informe o nome' });
  if (!cidade) return res.status(400).json({ erro: 'Informe a cidade' });

  try {
    const payload = gerarPayloadPix({ chave, nome, cidade, valor });

    if (saida === 'txt') {
      return res.type('text/plain').send(payload);
    }

    // no-store é importante: sem isso, um cache pelo caminho poderia
    // entregar ao próximo cliente o QR Code da cobrança anterior.
    res.set('Cache-Control', 'no-store');

    if (saida === 'json') {
      const imagem = await QRCode.toDataURL(payload, opcoesQrCode);
      return res.json({ payload, qrcode: imagem });
    }

    const imagem = await QRCode.toBuffer(payload, opcoesQrCode);
    res.type('png').send(imagem);

  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

/**
 * GET /api/v1/debug
 *
 * Mostra o payload separado campo a campo — bem mais rápido que gerar a
 * imagem e escanear só para ver o que entrou no QR Code.
 */
app.get('/api/v1/debug', (req, res) => {
  const { nome, cidade, valor } = req.query;
  const chave = CHAVE_FIXA || req.query.chave;

  if (!chave || !nome || !cidade) {
    return res.status(400).json({ erro: 'Informe chave, nome e cidade' });
  }

  try {
    const payload = gerarPayloadPix({ chave, nome, cidade, valor });
    res.json({
      payload,
      tamanho: payload.length,
      crc: payload.slice(-4),
      campos: lerPayload(payload),
    });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

app.listen(PORTA, () => {
  console.log(`Rodando em http://localhost:${PORTA}`);
  if (CHAVE_FIXA) console.log(`Usando a chave fixa: ${CHAVE_FIXA}`);
});
