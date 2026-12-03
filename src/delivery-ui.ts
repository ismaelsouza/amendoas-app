import { botao, icone, texto } from './field-ui.js';
import { formularioRecebimento, mostrarRecebimento, quantidadeDaRota } from './recebimento-ui.js';
import type { ConferenciaRemessa, criarAcompanhamento, DetalheRota, Falha, Rota } from './tracking.js';

const mensagens: Record<Falha, string> = {
  rede: 'Não foi possível conectar. Confira a internet e tente novamente.',
  sessao: 'Sua sessão terminou. Entre de novo.',
  permissao: 'Seu acesso a esta operação mudou. Entre de novo para atualizar a sessão.',
  nao_encontrado: 'Esta rota não está mais disponível para sua conta. Volte à lista de rotas.',
  invalido: 'Confira as quantidades e o motivo de cada recusa.',
  resposta: 'O administrativo retornou dados inesperados. Atualize a consulta.',
  servidor: 'O administrativo não pôde concluir a consulta. Tente novamente.',
  conflito: 'O recebimento mudou no administrativo. Atualize a consulta.',
};

type Opcoes = {
  painel: HTMLElement;
  api: ReturnType<typeof criarAcompanhamento>;
  token: string;
  podeConfirmar: boolean;
  abrirRota(numero: number): void;
  semSessao(): void;
};
type Tentativa = { envio: ConferenciaRemessa; enviando: boolean; recibo?: number };

export function iniciarEntregas({ painel, api, token, podeConfirmar, abrirRota, semSessao }: Opcoes): {
  mostrar(numero: number | null, focar?: boolean): void;
  limpar(): void;
} {
  const tentativas = new Map<number, Tentativa>();
  const enderecos = new Map<number, Rota>();
  let rotaVisivel: number | null = null;

  function mostrar(numero: number | null, focar = true) {
    rotaVisivel = numero;
    const topo = texto('header', '', 'topo-rotas');
    const titulo = texto('h1', numero === null ? 'Minhas rotas' : `Rota nº ${numero}`);
    titulo.tabIndex = -1;
    topo.append(texto('p', 'Frota própria', 'eyebrow'), titulo);
    const acompanhar = texto('div', '', 'tela-pilha');
    const atualizar = botao(numero === null ? 'Atualizar rotas' : 'Atualizar rota', 'secundario');
    atualizar.addEventListener('click', () => mostrar(numero));
    const estado = texto('p', '', 'aviso-rede');
    estado.setAttribute('role', 'status');
    painel.replaceChildren(topo, atualizar, estado, acompanhar);
    if (focar) titulo.focus({ preventScroll: true });
    if (!navigator.onLine) {
      atualizar.disabled = true;
      mostrarEnderecosSalvos();
      return;
    }
    void carregar();

    function falha(codigo: Falha) {
      if (codigo === 'sessao') { semSessao(); return; }
      if (codigo === 'permissao') enderecos.clear();
      if (numero !== null && codigo === 'nao_encontrado') enderecos.delete(numero);
      const recibo = numero === null ? undefined : tentativas.get(numero)?.recibo;
      if ((codigo === 'rede' || codigo === 'servidor') && recibo === undefined && enderecos.size) {
        mostrarEnderecosSalvos();
        return;
      }
      estado.textContent = recibo === undefined ? mensagens[codigo] : avisoRecibo(recibo);
    }

    function mostrarEnderecosSalvos() {
      const rota = numero === null ? undefined : enderecos.get(numero);
      const cards = numero === null ? [...enderecos.values()].map(cartaoRota) : rota ? [destinoDaRota(rota, false)] : [];
      acompanhar.replaceChildren(...cards);
      estado.textContent = cards.length
        ? 'Entregas precisa de internet para atualizar rotas, abrir o mapa e conferir recebimentos. Mostrando endereços da última consulta.'
        : 'Entregas precisa de internet para consultar rotas, abrir o mapa e conferir recebimentos.';
    }

    async function carregar() {
      estado.textContent = numero === null ? 'Consultando rotas…' : 'Consultando a rota…';
      atualizar.disabled = true;
      if (numero === null) {
        const r = await api.listarRotas(token);
        if (!estado.isConnected) return;
        atualizar.disabled = false;
        if (!r.success) { falha(r.error); return; }
        enderecos.clear();
        for (const rota of r.data.rotas) enderecos.set(rota.numero, rota);
        estado.textContent = r.data.rotas.length ? '' : 'Nenhuma rota atribuída à sua conta.';
        acompanhar.replaceChildren(...r.data.rotas.map(cartaoRota));
        return;
      }
      const r = await api.consultarRota(token, numero);
      if (!estado.isConnected) return;
      atualizar.disabled = false;
      if (!r.success) {
        if (r.error === 'nao_encontrado' || r.error === 'permissao') tentativas.delete(numero);
        falha(r.error);
        return;
      }
      const { numero: id, pedidoNumero, atribuidaEm, destino, enderecoEntrega, estado: situacao, remessaNumero } = r.data;
      const registro = { numero: id, pedidoNumero, atribuidaEm, destino,
        ...(enderecoEntrega !== undefined && { enderecoEntrega }) };
      enderecos.set(id, situacao === 'planejada' ? { ...registro, estado: situacao, remessaNumero: null }
        : { ...registro, estado: situacao, remessaNumero });
      estado.textContent = '';
      detalhe(r.data);
    }

    function detalhe(rota: DetalheRota) {
      acompanhar.replaceChildren(destinoDaRota(rota));
      if (rota.estado === 'planejada') {
        const itens = texto('section', '', 'tela-pilha');
        itens.append(texto('h2', 'Disponibilidade para despacho'),
          texto('p', 'O saldo pode mudar até o Estoque confirmar a saída.', 'texto-secundario'));
        if (!rota.itens.length) itens.append(texto('p', 'Nenhum item pendente de despacho.'));
        for (const item of rota.itens) {
          const cartao = texto('div', '', 'cartao');
          cartao.append(texto('h3', item.apresentacao),
            texto('p', `Pendente: ${quantidadeDaRota(item.pendente, item.unidade)}`),
            texto('p', `Disponível: ${quantidadeDaRota(item.disponivel, item.unidade)}`));
          itens.append(cartao);
        }
        acompanhar.append(itens);
        return;
      }
      if (rota.recebimento) {
        tentativas.delete(rota.numero);
        acompanhar.append(carga(rota), mostrarRecebimento(rota, rota.recebimento));
      } else if (podeConfirmar && rota.itens.length) {
        const tentativa = tentativas.get(rota.numero);
        if (tentativa) {
          if (tentativa.recibo !== undefined) {
            estado.textContent = avisoRecibo(tentativa.recibo);
            acompanhar.append(carga(rota));
            return;
          }
          estado.textContent = tentativa.enviando ? 'Conferência em envio…'
            : 'O administrativo ainda não mostrou o recebimento. Atualize a rota ou reenvie a mesma conferência.';
          const reenviar = botao('Reenviar conferência', 'secundario');
          reenviar.disabled = tentativa.enviando;
          reenviar.addEventListener('click', () => void enviar(rota, tentativa.envio));
          acompanhar.append(carga(rota), reenviar);
        } else {
          acompanhar.append(formularioRecebimento(rota, (envio) => void enviar(rota, envio)));
        }
      } else {
        acompanhar.append(carga(rota));
      }
    }

    async function enviar(rota: Extract<DetalheRota, { estado: 'despachada' }>, envio: ConferenciaRemessa) {
      if (!navigator.onLine || !estado.isConnected || tentativas.get(rota.numero)?.enviando) return;
      const tentativa: Tentativa = { envio, enviando: true };
      tentativas.set(rota.numero, tentativa);
      detalhe(rota);
      atualizar.disabled = true;
      const r = await api.confirmarRecebimento(token, rota.numero, envio);
      tentativa.enviando = false;
      if (r.success) tentativa.recibo = r.data.numero;
      if (!r.success && (r.error === 'invalido' || r.error === 'nao_encontrado' || r.error === 'permissao')) {
        tentativas.delete(rota.numero);
      }
      if (!estado.isConnected) {
        if (navigator.onLine && rotaVisivel === rota.numero) mostrar(rota.numero, false);
        return;
      }
      if (!r.success && (r.error === 'sessao' || r.error === 'nao_encontrado' || r.error === 'permissao')) {
        atualizar.disabled = false;
        acompanhar.replaceChildren();
        falha(r.error);
      } else if (!r.success && r.error === 'invalido') {
        atualizar.disabled = false;
        acompanhar.replaceChildren(destinoDaRota(rota), formularioRecebimento(rota, (dados) => void enviar(rota, dados), envio));
        falha(r.error);
      } else {
        // A consulta resolve tanto uma resposta perdida quanto uma confirmação simultânea pelo ADM.
        acompanhar.replaceChildren();
        await carregar();
      }
    }
  }

  function cartaoRota(rota: Rota): HTMLElement {
    const cartao = texto('article', '', 'cartao cartao-rota');
    const acao = botao(`Ver rota nº ${rota.numero}`, 'secundario');
    acao.addEventListener('click', () => abrirRota(rota.numero));
    const identificacao = texto('div', '', 'linha-titulo');
    identificacao.append(texto('p', `Pedido nº ${rota.pedidoNumero}`, 'eyebrow'), seloDaRota(rota));
    cartao.append(identificacao, texto('h2', enderecoDaRota(rota)), acao);
    return cartao;
  }

  return { mostrar, limpar: () => {
    rotaVisivel = null;
    painel.replaceChildren();
  } };
}

function avisoRecibo(numero: number): string {
  return `Recebimento nº ${numero} confirmado. Atualize a rota para consultar os detalhes.`;
}

function seloDaRota(rota: Rota): HTMLElement {
  return rota.estado === 'planejada'
    ? texto('span', 'Planejada', 'selo pendente')
    : texto('span', `Remessa nº ${rota.remessaNumero}`, 'selo confirmado');
}

function enderecoDaRota({ destino, enderecoEntrega }: Rota): string {
  if (!enderecoEntrega) return destino;
  const { logradouro, numero, complemento, bairro, municipio, uf, cep } = enderecoEntrega;
  return [`${logradouro}, ${numero}`, complemento, bairro, `${municipio}/${uf}`, `${cep.slice(0, 5)}-${cep.slice(5)}`]
    .filter(Boolean).join(' · ');
}

function destinoDaRota(rota: Rota, comMapa = true): HTMLElement {
  const cartao = texto('section', '', 'cartao destino-rota tela-pilha');
  const identificacao = texto('div', '', 'linha-titulo');
  identificacao.append(texto('p', `Pedido nº ${rota.pedidoNumero}`, 'eyebrow'), seloDaRota(rota));
  const endereco = enderecoDaRota(rota);
  cartao.append(identificacao, texto('h2', endereco));
  if (rota.enderecoEntrega?.referencia) cartao.append(texto('p', `Referência: ${rota.enderecoEntrega.referencia}`));
  if (!comMapa) return cartao;
  const dados = rota.enderecoEntrega;
  const destino = dados ? `${dados.logradouro}, ${dados.numero}, ${dados.bairro}, ${dados.municipio} - ${dados.uf}, ${dados.cep}` : endereco;
  const mapa = texto('a', '', 'abrir-mapa');
  mapa.href = 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', destination: destino });
  mapa.target = '_blank';
  mapa.rel = 'noopener noreferrer';
  mapa.append(icone('mapa'), 'Abrir no mapa');
  cartao.append(mapa);
  return cartao;
}

function carga(rota: Extract<DetalheRota, { estado: 'despachada' }>): HTMLElement {
  const cartao = texto('section', '', 'cartao tela-pilha');
  cartao.append(texto('h2', 'Itens despachados'), ...rota.itens.map((item) =>
    texto('p', `${item.apresentacao}: ${quantidadeDaRota(item.despachada, item.unidade)}`)));
  return cartao;
}
