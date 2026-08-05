# Exemplos QR Code PIX

API Node.js/Express que gera **QR Code PIX estático** seguindo o padrão
EMV QR Code definido pelo BACEN. Sem dependência de banco, sem SDK de
adquirente: o payload é montado à mão, campo a campo.

Código de apoio do artigo
[Node.js: gerando QR Code PIX do zero](https://blog.palomamacetko.com.br/nodejs-gerando-qrcode-pix/).

---

## Rodando

```bash
npm install
npm start
```

Abra <http://localhost:3001> para a página de demonstração, que gera o QR
Code e mostra o payload destrinchado campo a campo.

Para ver o gerador funcionando sem subir servidor nenhum:

```bash
npm run exemplo
```

E a suíte de testes (45 testes, sem dependência externa — usa o
`node:test` embutido):

```bash
npm test
```

---

## O endpoint

```
GET /api/v1
```

| Parâmetro | Obrigatório | Descrição |
|-----------|-------------|-----------|
| `chave`   | sim | Chave PIX: CPF, CNPJ, e-mail, telefone ou chave aleatória |
| `nome`    | sim | Nome do recebedor — máx. 25 caracteres após a sanitização |
| `cidade`  | sim | Cidade do recebedor — máx. 15 caracteres após a sanitização |
| `valor`   | não | Valor fixo em reais (`10.50` ou `10,50`). Omitido = o pagador digita |
| `saida`   | não | `qr` (PNG 300×300, padrão) · `txt` (payload cru) · `json` (os dois) |

```bash
curl "http://localhost:3001/api/v1?chave=email@exemplo.com&nome=Joao%20Silva&cidade=Sao%20Paulo&valor=10.00&saida=txt"
```

Há também um endpoint de depuração, que devolve o payload já destrinchado:

```
GET /api/v1/debug
```

Ele economiza o ciclo "gera QR → pega o celular → escaneia → abre o banco":
você vê na hora o que foi parar dentro do payload.

### Usando de outra aplicação

```php
$url = 'http://localhost:3001/api/v1'
     . '?nome='   . urlencode($NomeRecebedor)
     . '&cidade=' . urlencode($Cidade)
     . '&saida=qr'
     . '&chave='  . urlencode($Chave)
     . '&valor='  . urlencode($Valor);

echo '<img src="' . $url . '">';
```

---

## Segurança: a chave na query string

Do jeito acima, **qualquer cliente escolhe a chave PIX** — ótimo para um
serviço interno, péssimo exposto na internet: bastaria trocar o parâmetro
para receber o seu dinheiro na conta de outra pessoa.

Defina `PIX_CHAVE` e o servidor passa a ignorar a chave enviada pelo
cliente, usando sempre a sua:

```bash
PIX_CHAVE=suachave@exemplo.com npm start
```

Vale lembrar também que query string vai parar em log de servidor,
histórico de navegador e cabeçalho `Referer`.

---

## Como o payload é montado

Tudo é **TLV** (*Tag-Length-Value*): sem separador, sem JSON. Cada bloco
declara quantos caracteres ocupa, e o próximo começa exatamente ali.

```
ID (2 dígitos) + TAMANHO (2 dígitos) + VALOR
```

| ID | Campo | Valor |
|----|-------|-------|
| 00 | Versão do formato | `01` |
| 26 | Dados da conta do recebedor | GUI `br.gov.bcb.pix` + chave (aninhado) |
| 52 | Categoria do estabelecimento | `0000` |
| 53 | Moeda da transação | `986` (BRL, ISO 4217) |
| 54 | Valor da transação | opcional |
| 58 | País | `BR` |
| 59 | Nome do recebedor | sanitizado, máx. 25 |
| 60 | Cidade do recebedor | sanitizada, máx. 15 |
| 62 | Dados adicionais | txid `***` (aninhado) |
| 63 | CRC16 | checksum, sempre o último |

Saída real de `npm run exemplo`:

```
00020126430014br.gov.bcb.pix0121paloma@exemplo.com.br5204000053039865405
10.005802BR5914Paloma Macetko6009Sao Paulo62070503***63040D10

00 (02) 01
26 (43) 0014br.gov.bcb.pix0121paloma@exemplo.com.br
    00 (14) br.gov.bcb.pix
    01 (21) paloma@exemplo.com.br
52 (04) 0000
53 (03) 986
54 (05) 10.00
58 (02) BR
59 (14) Paloma Macetko
60 (09) Sao Paulo
62 (07) 0503***
    05 (03) ***
63 (04) 0D10
```

---

## As armadilhas

Todas geram um QR Code **de aparência perfeita** — CRC válido, leitura
impecável — que o banco recusa ou que cobra a coisa errada. Cada uma tem
teste cobrindo o comportamento.

**1. Telefone precisa de `+55`.** O BACEN exige E.164. Sem o prefixo, ou
com a máscara do formulário (`(17) 99999-8888`), o QR é lido e recusado.
O `normalizeChave()` resolve.

**2. Onze dígitos são ambíguos.** Celular e CPF têm o mesmo comprimento.
Só o `9` logo depois do DDD separa os dois — classificar errado gera um
CPF fantasiado de telefone.

**3. Valor inválido some calado.** `valor=abc`, `" "` ou `0` **não geram
erro**: o campo 54 é omitido e o QR vira "pague o quanto quiser". Se o
valor for obrigatório na sua aplicação, use o `validarValor()`.

**4. Sanitize decompõe antes de filtrar.** `normalize('NFD')` primeiro,
remoção dos diacríticos depois. Invertendo, "João" viraria "Joo".

**5. O CRC precisa da máscara `& 0xFFFF`.** Em JavaScript `<<` opera em
32 bits; em C o `uint16_t` truncava sozinho. E o `padStart(4,'0')` cobre
o CRC que começa com zero — acontece em 1 payload a cada 16.

**6. `Cache-Control: no-store` no endpoint.** A URL só muda na query
string: um cache no caminho pode servir ao próximo cliente o QR da
cobrança anterior.

---

## Limitação: isto é PIX estático

O payload é montado localmente e **não conversa com banco nenhum** — o que
o torna simples e gratuito, mas significa que **não há confirmação
automática de pagamento**. Para saber se o dinheiro caiu, é preciso PIX
dinâmico, via API do seu banco ou de um PSP.

---

## Estrutura

```
pix.js                   gerador do payload (sem dependências)
server.js                endpoints Express
exemplo.js               roda o gerador e imprime a saída
publico/index.html       página de demonstração
testes/pix.teste.js      37 testes do gerador
testes/server.teste.js    8 testes dos endpoints
```

## Licença

MIT
