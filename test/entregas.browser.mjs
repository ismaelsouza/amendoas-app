import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { chromium, devices } from 'playwright-core';

const pasta = new URL('../dist/acompanhamento-web/', import.meta.url);
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const atribuidaEm = '2026-12-02T12:00:00.000Z';
const dados = { numero: 17, pedidoNumero: 23, destino: 'Mercado fictício & filial, Belém', atribuidaEm };
const enderecoEntrega = { origem: 'alternativo', cep: '66000000', logradouro: 'Rua Fictícia', numero: '7',
  complemento: 'Docas', bairro: 'Centro', municipio: 'Belém', uf: 'PA', referencia: 'Ao lado da praça' };
const planejada = { ...dados, estado: 'planejada', remessaNumero: null };
const despachada = { ...dados, estado: 'despachada', remessaNumero: 29, enderecoEntrega };
const item = { apresentacaoId: 1, apresentacao: 'Caixa fictícia', unidade: 'caixa' };
const rota = '/entregador/rotas/17';

test('Entregas usa a própria sessão, preserva o reenvio e consulta o recibo', async (t) => {
  const server = createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://localhost').pathname;
    const arquivo = caminho === '/' ? 'index.html' : caminho.slice(1);
    try {
      const corpo = await readFile(new URL(arquivo, pasta));
      res.writeHead(200, { 'Content-Type': mime[arquivo.split('.').at(-1)] ?? 'application/octet-stream' }).end(corpo);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const contexto = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  const page = await contexto.newPage();
  page.setDefaultTimeout(4000);
  let estado = planejada;
  let recebido = null;
  let atribuida = true;
  let autorizado = true;
  let logins = 0;
  const envios = [];
  await contexto.route('**/api-amendoas-adm/api/v1/**', async (req) => {
    const chamada = req.request();
    const caminho = new URL(chamada.url()).pathname.replace('/api-amendoas-adm/api/v1', '');
    if (caminho === '/sessao/app') {
      if (chamada.method() === 'DELETE') return req.fulfill({ status: 204 });
      ++logins;
      const outro = chamada.postDataJSON().login === 'outro';
      return req.fulfill({ json: {
        token: (outro ? 'b' : 'a').repeat(43),
        usuario: { id: outro ? 2 : 1, nome: outro ? 'Outro fictício' : 'Pessoa fictícia', perfil: outro ? 'entregador' : 'vendedor' },
        areas: { vendas: !outro, entregas: true, confirmarRecebimento: true },
      } });
    }
    if (caminho === '/pedidos/campo') return req.fulfill({ json: { pedidos: [], proximoAntesDe: null } });
    if (caminho === '/cadastros/campo/catalogo') return req.fulfill({ json: { apresentacoes: [] } });
    if (caminho === '/cadastros/campo/clientes') return req.fulfill({ json: { clientes: [] } });
    const outro = chamada.headers().authorization === `Bearer ${'b'.repeat(43)}`;
    if (!autorizado && !outro) return req.fulfill({ status: 403 });
    if (caminho === '/entregador/rotas') return req.fulfill({ json: { rotas: outro || !atribuida ? [] : [estado] } });
    if (outro || !atribuida) return req.fulfill({ status: 404 });
    if (caminho === rota) return req.fulfill({ json: estado === planejada
      ? { ...estado, itens: [{ ...item, pendente: '10', disponivel: '6' }] }
      : { ...estado, itens: [{ ...item, despachada: '10' }], recebimento: recebido } });
    if (caminho === `${rota}/recebimento`) {
      const envio = chamada.postDataJSON();
      envios.push(envio);
      if (envios.length === 2) recebido = {
        numero: 30, confirmadoEm: atribuidaEm, itens: envio.itens,
      };
      // A primeira tentativa falha antes da gravação; a segunda grava e perde a resposta.
      return req.abort('connectionreset');
    }
    return req.fulfill({ status: 404 });
  });

  const botao = (name) => page.getByRole('button', { name, exact: true });
  const titulo = (name) => page.getByRole('heading', { name, exact: true }).waitFor();
  async function entrar(login) {
    await page.getByLabel('Login', { exact: true }).fill(login);
    await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
    await botao('Entrar').click();
  }
  await page.goto(base);
  await entrar('duas-funcoes');
  await titulo('Olá, Pessoa fictícia');
  await botao('Entregas').click();
  await botao('Ver rota nº 17').click();
  await titulo('Disponibilidade para despacho');
  await page.getByText('Disponível: 6 caixas', { exact: true }).waitFor();
  assert.equal(await botao('Confirmar recebimento').count(), 0);
  const mapa = new URL(await page.getByRole('link', { name: 'Abrir no mapa' }).getAttribute('href'));
  assert.equal(mapa.origin, 'https://www.google.com');
  assert.deepEqual([...mapa.searchParams], [['api', '1'], ['destination', dados.destino]]);
  await contexto.route('https://www.google.com/maps/dir/**', (rotaMapa) => rotaMapa.fulfill({ body: 'Mapa de teste' }));
  const abriuMapa = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Abrir no mapa' }).click();
  const mapaAberto = await abriuMapa;
  await mapaAberto.waitForURL(mapa.href);
  await mapaAberto.close();
  await page.goBack();
  await titulo('Minhas rotas');
  await page.goForward();
  await titulo('Disponibilidade para despacho');

  await contexto.setOffline(true);
  await page.getByText(/Entregas precisa de internet/).waitFor();
  await page.getByRole('heading', { name: dados.destino, exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Abrir no mapa' }).count(), 0);
  await botao('Vendas').click();
  await titulo('Olá, Pessoa fictícia');
  await contexto.setOffline(false);
  estado = despachada;
  await botao('Entregas').click();
  await botao('Ver rota nº 17').click();
  await titulo('Conferir recebimento');
  await page.getByText('Referência: Ao lado da praça').waitFor();
  const mapaAlternativo = new URL(await page.getByRole('link', { name: 'Abrir no mapa' }).getAttribute('href'));
  assert.equal(mapaAlternativo.searchParams.get('destination'), 'Rua Fictícia, 7, Centro, Belém - PA, 66000000');
  await contexto.setOffline(true);
  await page.getByText('Referência: Ao lado da praça').waitFor();
  assert.equal(await botao('Confirmar recebimento').count(), 0);
  await contexto.setOffline(false);
  await titulo('Conferir recebimento');
  await page.getByLabel('Recebido', { exact: true }).fill('8');
  await page.getByLabel('Recusado', { exact: true }).fill('2');
  await botao('Confirmar recebimento').click();
  await page.getByText('Informe o motivo da recusa.', { exact: true }).waitFor();
  assert.equal(envios.length, 0);
  await page.getByLabel('Motivo da recusa').fill('Avaria fictícia');
  await page.getByLabel('Cliente solicita reposição').check();
  await botao('Confirmar recebimento').click();
  await botao('Reenviar conferência').click();
  await titulo('Recebimento confirmado');
  await page.getByText('Recebido: 8 caixas', { exact: true }).waitFor();
  await page.getByText('Recusado: 2 caixas', { exact: true }).waitFor();
  assert.equal(envios.length, 2);
  assert.deepEqual(envios[0], envios[1]);
  assert.deepEqual(envios[0].itens, [{ apresentacaoId: 1, recebida: '8', recusada: '2', motivo: 'Avaria fictícia', repor: true }]);
  assert.equal(logins, 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  atribuida = false;
  await botao('Atualizar rota').click();
  await page.getByText(/Esta rota não está mais disponível/).waitFor();
  autorizado = false;
  await page.getByRole('button', { name: 'Voltar para Minhas rotas' }).click();
  await page.getByText(/Seu acesso a esta operação mudou/).waitFor();
  await botao('Sair').click();
  await entrar('outro');
  await page.getByText('Nenhuma rota atribuída à sua conta.', { exact: true }).waitFor();
  assert.equal(await botao('Vendas').count(), 0);
  assert.equal(await botao('Ver rota nº 17').count(), 0);
});
