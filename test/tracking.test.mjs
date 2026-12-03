import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarAcompanhamento } from '../dist/tracking.js';

test('acompanhamento usa o prefixo público, autentica a consulta e rejeita resposta inválida', async () => {
  const chamadas = [];
  const app = criarAcompanhamento('https://amendoas.example/api-amendoas-adm/', async (url, opcoes) => {
    chamadas.push([url, opcoes]);
    const fechadoEm = '2026-11-26T12:00:00.000Z';
    return Response.json({ pedidos: [
      { numero: 18, cliente: 'Mercado Ipê', fechadoEm, aguardaConfirmacao: true },
      { numero: 17, cliente: 'Mercado Pinho', fechadoEm, aguardaConfirmacao: false },
      { numero: 16, cliente: 'Mercado Sabiá', fechadoEm },
    ],
      proximoAntesDe: null });
  });
  const dados = await app.listar('token-piloto', 20);
  assert.equal(dados.success, true);
  assert.deepEqual(dados.data.pedidos.map(({ numero, aguardaConfirmacao }) => [numero, aguardaConfirmacao]), [
    [18, true], [17, false], [16, undefined],
  ]);
  assert.equal(chamadas[0][0], 'https://amendoas.example/api-amendoas-adm/api/v1/pedidos/campo?antesDe=20');
  assert.equal(chamadas[0][1].headers.Authorization, 'Bearer token-piloto');
  assert.deepEqual(await app.entregas('token-piloto', 18), { success: false, error: 'resposta' });
});

test('login distingue Entregas de Vendas sem aceitar perfil ou token inválidos', async () => {
  const resposta = {
    token: 'a'.repeat(43), usuario: { id: 17, nome: 'Entregador fictício', login: 'entregador.ficticio', perfil: 'entregador' },
    areas: { vendas: false, entregas: true, confirmarRecebimento: true },
  };
  let dados = resposta;
  const app = criarAcompanhamento('https://amendoas.example/api-amendoas-adm', async () => Response.json(dados));
  const sessao = await app.entrar('entregador.ficticio', 'senha-ficticia');
  assert.equal(sessao.success, true);
  assert.deepEqual(sessao.data.areas, resposta.areas);
  assert.equal(sessao.data.usuario.perfil, 'entregador');
  for (const invalido of [
    { ...resposta, token: '<inválido>' },
    { ...resposta, usuario: { ...resposta.usuario, perfil: 'estoque' } },
    { ...resposta, areas: { ...resposta.areas, vendas: 'false' } },
  ]) {
    dados = invalido;
    assert.deepEqual(await app.entrar('entregador.ficticio', 'senha-ficticia'), { success: false, error: 'resposta' });
  }
});

test('cotação respeita os dez segundos de limite e pode ser abortada ao sair da tela', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sinais = [];
  const app = criarAcompanhamento('https://amendoas.example/api-amendoas-adm', (_url, { signal }) => {
    sinais.push(signal);
    return new Promise((_resolve, rejeitar) => signal.addEventListener('abort', rejeitar, { once: true }));
  });
  const atrasada = app.consultarPrecosDoCliente('token-ficticio', 7);
  t.mock.timers.tick(10_000);
  assert.deepEqual(await atrasada, { success: false, error: 'rede' });
  assert.equal(sinais[0].aborted, true);
  const controle = new AbortController();
  const cancelada = app.consultarPrecosDoCliente('token-ficticio', 7, controle.signal);
  controle.abort();
  assert.deepEqual(await cancelada, { success: false, error: 'rede' });
  assert.equal(sinais[1].aborted, true);
});
