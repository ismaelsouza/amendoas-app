import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acompanharCotacao } from '../dist/cotacao-online.js';

test('uma cotação por vez e respostas de conexões anteriores não habilitam o envio', async () => {
  let online = true;
  const consultas = [];
  const estados = [];
  const aplicadas = [];
  const cotacao = acompanharCotacao({
    online: () => online,
    consultar: (signal) => new Promise((resolver) => consultas.push({ signal, resolver })),
    aplicar: (dados) => aplicadas.push(dados),
    estado: (valor) => estados.push(valor),
    semSessao: () => assert.fail('A sessão não expirou.'),
  });
  const antiga = cotacao.atualizar();
  assert.equal(cotacao.atualizar(), antiga);
  await Promise.resolve();
  assert.equal(consultas.length, 1);

  online = false;
  cotacao.mudouConexao();
  assert.equal(consultas[0].signal.aborted, true);
  assert.equal(estados.at(-1), 'offline');
  online = true;
  cotacao.mudouConexao();
  const vigente = cotacao.atualizar();
  await Promise.resolve();
  consultas[0].resolver({ success: true, data: 'cotação anterior' });
  assert.equal(await antiga, false);
  assert.deepEqual(aplicadas, []);
  assert.equal(estados.at(-1), 'consultando');
  consultas[1].resolver({ success: true, data: 'cotação vigente' });
  assert.equal(await vigente, true);
  assert.deepEqual(aplicadas, ['cotação vigente']);
  assert.equal(estados.at(-1), 'validada');

  const outra = cotacao.atualizar();
  await Promise.resolve();
  cotacao.encerrar();
  assert.equal(consultas[2].signal.aborted, true);
  consultas[2].resolver({ success: true, data: 'cotação de tela fechada' });
  assert.equal(await outra, false);
  assert.deepEqual(aplicadas, ['cotação vigente']);
});
