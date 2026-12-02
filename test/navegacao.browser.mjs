import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { chromium, devices } from 'playwright-core';

const pasta = new URL('../dist/acompanhamento-web/', import.meta.url);
const cliente = 'Mercado fictício';
const pedido = { numero: 23, cliente, fechadoEm: '2026-12-02T12:00:00.000Z', aguardaConfirmacao: true };
const respostas = {
  '/sessao/app': { token: 'a'.repeat(43), usuario: { id: 10, perfil: 'vendedor', nome: 'Vendedor fictício' } },
  '/pedidos/campo': { pedidos: [pedido], proximoAntesDe: null },
  '/pedidos/campo/23/entregas': { pedidoNumero: 23, situacao: 'aguardando_despacho', itens: [], remessas: [] },
  '/cadastros/campo/catalogo': { apresentacoes: [
    { id: 1, apresentacao: 'Pacote fictício', unidade: 'pacote', precoPadraoCentavos: 1200, precoNegociadoCentavos: null },
  ] },
  '/cadastros/campo/clientes': { clientes: [] },
};
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript' };

test('Voltar volta à tela anterior do vendedor sem sair da sessão', async (t) => {
  const server = createServer(async (req, res) => {
    const caminho = new URL(req.url, 'http://localhost').pathname;
    if (caminho === '/anterior') { res.end('Página anterior ao app'); return; }
    const api = caminho.replace(/^\/api-amendoas-adm\/api\/v1/, '');
    if (Object.hasOwn(respostas, api)) {
      if (req.method === 'DELETE') { res.writeHead(204).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(respostas[api]));
      return;
    }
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
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  t.after(() => browser.close());

  for (const [ambiente, opcoes] of [['navegador', {}], ['celular', devices['Pixel 7']]]) {
    await t.test(ambiente, async () => {
      const contexto = await browser.newContext({ ...opcoes, serviceWorkers: 'block' });
      try {
        const page = await contexto.newPage();
        const titulo = (name) => page.getByRole('heading', { name, exact: true }).waitFor({ timeout: 3000 });
        await page.goto(`${url}/anterior`);
        await page.goto(`${url}/`);
        await page.locator('#login').fill('vendedor.ficticio');
        await page.locator('#senha').fill('senha-ficticia');
        await page.getByRole('button', { name: 'Entrar', exact: true }).click();
        await titulo('Olá, Vendedor fictício');
        await page.locator('#navegacao [data-ir="pedidos"]').click();
        await page.getByRole('button', { name: 'Ver pedido', exact: true }).click();
        await titulo(cliente);
        await page.goBack();
        assert.equal(page.url(), `${url}/`, 'Voltar do detalhe deve ficar no app');
        await page.getByRole('button', { name: 'Ver pedido', exact: true }).waitFor({ timeout: 3000 });
        await page.goForward();
        await titulo(cliente);
        await page.locator('#voltar-pedidos').click();
        await page.getByRole('button', { name: 'Ver pedido', exact: true }).waitFor({ timeout: 3000 });
        await page.goBack();
        await titulo('Olá, Vendedor fictício');
        await page.locator('#navegacao [data-ir="rascunhos"]').click();
        await titulo('Rascunhos no aparelho');
        const tratado = await page.evaluate(() => !window.dispatchEvent(new Event('amendoas:voltar', { cancelable: true })));
        assert.equal(tratado, true);
        await titulo('Olá, Vendedor fictício');
        assert.equal(await page.evaluate(() => window.dispatchEvent(new Event('amendoas:voltar', { cancelable: true }))), true);
        await page.locator('#navegacao [data-ir="novo"]').click();
        await titulo('Novo pedido · Escolher cliente');
        await page.getByLabel('Nome provisório do supermercado').fill('Cliente ainda não cadastrado');
        await page.getByRole('button', { name: 'Anotar nome e criar rascunho' }).click();
        await titulo('Rascunho sem cadastro');
        await page.goBack();
        await titulo('Novo pedido · Escolher cliente');
        await page.goForward();
        await titulo('Rascunho sem cadastro');
        await page.locator('#navegacao [data-ir="pedidos"]').click();
        await page.getByRole('button', { name: 'Sair', exact: true }).click({ timeout: 3000 });
        await page.goBack();
        assert.equal(await page.locator('#login').isVisible(), true);
      } finally {
        await contexto.close();
      }
    });
  }
});
