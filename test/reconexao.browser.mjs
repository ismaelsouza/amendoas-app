import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright-core';

const atual = fileURLToPath(new URL('../dist/acompanhamento-web/', import.meta.url));
const cliente = { id: 7, nome: 'Mercado fictício', cnpj: null };
const pacote = { id: 1, apresentacao: 'Pacote fictício', unidade: 'pacote', precoNegociadoCentavos: null };
const token = 'a'.repeat(43);
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript' };

async function servir(t, versao = () => atual) {
  const server = createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://localhost').pathname;
    const arquivo = caminho === '/' ? 'index.html' : caminho.slice(1);
    try {
      const corpo = await readFile(resolve(versao(), arquivo));
      res.writeHead(200, { 'Content-Type': mime[arquivo.split('.').at(-1)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(corpo);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/`;
}

async function abrir(t, opcoes = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const context = await browser.newContext(opcoes);
  const page = await context.newPage();
  page.setDefaultTimeout(5500);
  return { context, page };
}

async function entrar(page, login) {
  await page.getByLabel('Login', { exact: true }).fill(login);
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  await page.getByLabel('Senha', { exact: true }).press('Enter');
}

test('atualiza a PWA vendedora já instalada e aceita a sessão de Entregador', {
  skip: !process.env.PWA_LEGADA && 'Informe o caminho do build anterior à área Entregas.',
}, async (t) => {
  let versao = process.env.PWA_LEGADA;
  const base = await servir(t, () => versao);
  const { context, page } = await abrir(t, devices['Pixel 7']);
  const chamadas = [];
  const erros = [];
  page.on('pageerror', (erro) => erros.push(erro.message));
  await context.route('**/api-amendoas-adm/api/v1/**', async (route) => {
    const caminho = new URL(route.request().url()).pathname.split('/api/v1')[1];
    chamadas.push(caminho);
    if (caminho === '/sessao/app') return route.fulfill({ json: {
      token, usuario: { id: 10, login: 'entregador.ficticio', perfil: 'entregador', nome: 'Entregador fictício' },
      areas: { vendas: false, entregas: true, confirmarRecebimento: true },
    } });
    if (caminho === '/entregador/rotas') return route.fulfill({ json: { rotas: [] } });
    return route.fulfill({ status: 403 });
  });
  await page.goto(base);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { polling: 50 });
  await entrar(page, 'entregador.ficticio');
  await page.getByText('O administrativo retornou dados inesperados.', { exact: true }).waitFor();
  versao = atual;
  await page.evaluate(async () => {
    const registro = await navigator.serviceWorker.ready;
    const mudou = new Promise((resolve, reject) => {
      const limite = setTimeout(() => reject(new Error('A nova versão não assumiu o controle da PWA.')), 5500);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        clearTimeout(limite);
        resolve();
      }, { once: true });
    });
    await Promise.all([registro.update(), mudou]);
  });
  assert.equal(await page.getByText('O administrativo retornou dados inesperados.', { exact: true }).isVisible(), true,
    'A atualização não deve encerrar ou recarregar à força uma tela existente.');
  await page.reload();
  await page.getByRole('heading', { name: 'Vendas e entregas', exact: true }).waitFor();
  await entrar(page, 'entregador.ficticio');
  assert.deepEqual(erros, []);
  await page.getByRole('heading', { name: 'Minhas rotas' }).waitFor();
  assert.deepEqual(chamadas, ['/sessao/app', '/sessao/app', '/entregador/rotas']);
  assert.equal(await page.getByRole('button', { name: 'Vendas', exact: true }).count(), 0);
});

for (const [ambiente, dispositivo] of [['desktop', {}], ['celular', devices['Pixel 7']]]) {
  test(`revalida a cotação sem recarregar e preserva o pedido (${ambiente})`, async (t) => {
    const base = await servir(t);
    const { context, page } = await abrir(t, { ...dispositivo, serviceWorkers: 'block' });
    let preco = 1000;
    let apiDisponivel = true;
    let cotacoes = 0;
    const tentativas = [];
    let vendas = 0;
    await context.route('**/api-amendoas-adm/api/v1/**', async (route) => {
      const caminho = new URL(route.request().url()).pathname.split('/api/v1')[1];
      if (caminho === '/sessao/app') return route.fulfill({ json: {
        token, usuario: { id: 2, perfil: 'vendedor', nome: 'Vendedor fictício' },
        areas: { vendas: true, entregas: false, confirmarRecebimento: false },
      } });
      if (caminho === '/cadastros/campo/clientes') return route.fulfill({ json: { clientes: [cliente] } });
      const apresentacoes = [{ ...pacote, precoPadraoCentavos: preco }];
      if (caminho === '/cadastros/campo/catalogo') return route.fulfill({ json: { apresentacoes } });
      if (caminho === '/cadastros/campo/cliente') {
        cotacoes++;
        return apiDisponivel ? route.fulfill({ json: { cliente, apresentacoes } }) : route.fulfill({ status: 503 });
      }
      if (caminho === '/pedidos/campo' && route.request().method() === 'POST') {
        const corpo = route.request().postDataJSON();
        tentativas.push(corpo);
        if (tentativas.length === 1) {
          vendas++;
          return route.abort('connectionreset');
        }
        return route.fulfill({ status: 200, json: { vendaId: corpo.vendaId, numero: 41 } });
      }
      if (caminho === '/pedidos/campo') return route.fulfill({ json: { pedidos: [], proximoAntesDe: null } });
      return route.fulfill({ status: 404 });
    });
    const botao = (name) => page.getByRole('button', { name, exact: true });
    const quantidade = page.getByLabel('Pacote fictício (pacote)', { exact: true });
    const enviar = botao('Enviar pedido');
    const aguardarBotao = (habilitado) => enviar.evaluate((elemento) => elemento.disabled).then((atual) =>
      assert.equal(atual, !habilitado));
    await page.goto(base);
    await entrar(page, 'vendedor.ficticio');
    await page.locator('#navegacao').getByRole('button', { name: 'Novo pedido', exact: true }).press('Enter');
    await context.setOffline(true);
    await page.getByLabel('Buscar cliente por nome ou CNPJ').fill(cliente.nome);
    await page.getByRole('button', { name: new RegExp(cliente.nome) }).press('Enter');
    await quantidade.fill('3');
    await aguardarBotao(false);
    await context.setOffline(false);
    await page.getByText(/Total: R\$\s30,00/).waitFor();
    await aguardarBotao(true);

    await context.setOffline(true);
    await page.getByText('Sem internet. O rascunho continua salvo no aparelho.', { exact: true }).waitFor();
    await aguardarBotao(false);
    await quantidade.fill('4');
    apiDisponivel = false;
    preco = 1250;
    await context.setOffline(false);
    await page.getByText(/Não foi possível consultar os preços/).waitFor();
    await aguardarBotao(false);
    assert.equal(await quantidade.inputValue(), '4');
    apiDisponivel = true;
    await page.getByLabel('Conferi os novos preços com o cliente').waitFor();
    await page.getByText(/Total: R\$\s50,00/).waitFor();
    await aguardarBotao(false);
    await page.getByLabel('Conferi os novos preços com o cliente').press('Space');
    assert.ok(cotacoes >= 3);
    await aguardarBotao(true);
    preco = 1400;
    await enviar.press('Enter');
    await page.getByText(/Total: R\$\s56,00/).waitFor();
    assert.equal(tentativas.length, 0);
    await aguardarBotao(false);
    await page.getByLabel('Conferi os novos preços com o cliente').press('Space');
    await enviar.press('Enter');
    await page.getByText(/A sincronização não terminou/).waitFor();
    assert.equal(tentativas.length, 1);
    await botao('Tentar sincronizar').press('Enter');
    await page.getByText('Enviado ao administrativo: pedido nº 41.', { exact: true }).waitFor();
    assert.deepEqual(tentativas[0], tentativas[1]);
    assert.equal(tentativas.length, 2);
    assert.equal(vendas, 1);
    assert.deepEqual(tentativas[0].itens, [{ apresentacaoId: 1, quantidade: '4', precoUnitarioCentavos: 1400 }]);
  });
}
