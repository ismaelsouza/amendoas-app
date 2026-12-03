import { armazenamentoNoAparelho, sincronizarAoRetomar } from './mobile.js';
import { criarEnvioPedidos, PedidosOffline } from './order-sync.js';
import type { DadosRascunho, PedidoLocal, RascunhoLocal } from './order-sync.js';
import { guardarCatalogoGeral, guardarClientes, guardarCotacao, lerCatalogoGeral, lerClientes, lerCotacao } from './browser-drafts.js';
import type { ItemRascunho, Precos } from './sale-draft.js';
import { compararPrecosDoRascunho, conferirRascunho } from './sale-draft.js';
import type { CatalogoCliente, ClienteDeCampo, Vendedor, criarAcompanhamento } from './tracking.js';
import { formularioNovoCliente } from './field-customer-ui.js';
import { montarBuscaCliente } from './field-client-search-ui.js';
import { botao, icone, texto } from './field-ui.js';
import { acompanharCotacao } from './cotacao-online.js';
import type { EstadoCotacao } from './cotacao-online.js';

type Simplificada = Pick<ReturnType<typeof criarAcompanhamento>,
  'consultarCliente' | 'consultarPrecosDoCliente' | 'listarClientes' | 'catalogoGeral' | 'cadastrarCliente'>;
type CatalogoRascunho = Omit<CatalogoCliente, 'cliente'> & Pick<DadosRascunho, 'cliente'>;
type Apresentacao = CatalogoRascunho['apresentacoes'][number];
type ClienteVinculado = CatalogoCliente['cliente'];
type InterfaceRascunhos = {
  editor: HTMLElement; previaRascunhos: HTMLElement; previaPendentes: HTMLElement;
  listaRascunhos: HTMLElement; listaPendentes: HTMLElement; enviadosLocais: HTMLElement;
  totalRascunhos: HTMLElement; totalPendentes: HTMLElement;
  sincronizar: HTMLButtonElement; tentar: HTMLButtonElement; statusFila: HTMLElement;
  abrirEditor(vendaId?: string): void; sairDoEditor(): void; aoEnviar(): void;
  entrarParaRetomar(vendaId: string): void;
};
const avisoSemPrecos = 'Conecte-se e consulte os preços deste cliente antes de enviar.';
const mensagensCotacao: Record<EstadoCotacao, string> = {
  offline: 'Sem internet. O rascunho continua salvo no aparelho.',
  consultando: 'Conferindo os preços com o administrativo…',
  validada: '',
  indisponivel: 'Não foi possível consultar os preços. O envio aguarda o administrativo voltar.',
  cadastro: 'Não foi possível confirmar este cadastro. Confira o cliente antes de enviar.',
};

function precosDo(catalogo: CatalogoRascunho): Precos {
  if (catalogo.cliente.id === null) return { padrao: {}, cliente: {} };
  return {
    padrao: Object.fromEntries(catalogo.apresentacoes.map((a) => [a.id, a.precoPadraoCentavos])),
    cliente: Object.fromEntries(catalogo.apresentacoes.flatMap((a) => a.precoNegociadoCentavos === null ? [] : [[a.id, a.precoNegociadoCentavos]])),
  };
}

export function iniciarRascunhos(
  telas: InterfaceRascunhos, api: Simplificada, usuario: Vendedor, token: string | null, base: string,
  semSessao: () => void, aoConfirmar: () => void,
): {
  encerrar(): void; novoPedido(restaurando?: boolean): void; cancelarNavegacao(): void;
  abrirRascunho(vendaId: string): Promise<'indisponivel' | void>;
  mudouConexao(): void; ocultarEditor(): void;
} {
  const encerrar = new AbortController();
  const locais = new PedidosOffline({
    vendedorId: usuario.id, armazenamento: armazenamentoNoAparelho(localStorage, 'homologacao'),
    gerarId: () => crypto.randomUUID(), enviar: criarEnvioPedidos(base, fetch, encerrar.signal),
  });
  let ativo = true;
  let sincronizando = false;
  let repetir = false;
  let navegacao = 0;
  let editandoId = '';
  let cotacaoEditor: ReturnType<typeof acompanharCotacao> | undefined;
  let conferirEditor: (() => void) | undefined;
  let geral = lerCatalogoGeral(usuario.id);
  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const datas = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Belem' });
  const { editor: caixa, statusFila, tentar } = telas;
  const estado = document.createElement('p');
  estado.className = 'mensagem';
  estado.setAttribute('role', 'status');
  const area = document.createElement('div');
  area.className = 'editor-rascunho';
  const novo = botao('Anotar nome e criar rascunho', 'secundario');
  novo.disabled = !geral?.apresentacoes.length;
  const titulo = texto('h1', 'Novo pedido · Escolher cliente');
  titulo.tabIndex = -1;
  const nomeProvisorio = document.createElement('input');
  nomeProvisorio.id = 'nome-provisorio';
  nomeProvisorio.maxLength = 120;
  nomeProvisorio.placeholder = 'Ex.: Mercadinho da Serra';
  const rotuloNome = texto('label', 'Nome provisório do supermercado');
  rotuloNome.htmlFor = nomeProvisorio.id;
  const caixaNovo = texto('div', '', 'cartao opcao-rascunho');
  const avisoCatalogo = texto('p', '', 'mensagem');
  if (novo.disabled) avisoCatalogo.textContent = 'Carregue o catálogo com internet para criar um rascunho.';
  const tituloNovo = texto('div', '', 'linha-titulo');
  tituloNovo.append(icone('loja'), texto('h2', 'Supermercado não listado?'));
  caixaNovo.append(tituloNovo, texto('p', 'Anote o nome para montar o pedido sem internet. Vincule o cadastro quando puder conferir os preços.'),
    rotuloNome, nomeProvisorio, novo, avisoCatalogo);
  const buscaClientes = montarBuscaCliente(
    (cliente) => void selecionarCliente(cliente),
    token ? (termo, documento) => void iniciarCadastro(termo, documento, token) : null,
    encerrar.signal,
  );
  const clientesSalvos = lerClientes(usuario.id);
  if (clientesSalvos) buscaClientes.atualizar(clientesSalvos);
  buscaClientes.elemento.hidden = !token && !clientesSalvos;
  const escolhaCliente = texto('div', '', 'escolha-cliente tela-pilha');
  escolhaCliente.append(texto('p', 'Passo 1 de 2', 'eyebrow'), titulo,
    texto('p', 'Busque o supermercado para consultar as condições da venda.', 'texto-secundario'), buscaClientes.elemento, caixaNovo);
  caixa.replaceChildren(escolhaCliente, estado, area);

  function ocultarEditor() {
    cotacaoEditor?.encerrar();
    cotacaoEditor = undefined;
    conferirEditor = undefined;
  }

  function mostrarEscolha() {
    ocultarEditor();
    escolhaCliente.hidden = false;
    area.replaceChildren();
    telas.abrirEditor();
  }

  function mostrarEdicao(...conteudo: HTMLElement[]) {
    ocultarEditor();
    escolhaCliente.hidden = true;
    area.replaceChildren(...conteudo);
    telas.abrirEditor(editandoId || undefined);
  }

  function novoPedido(restaurando = false) {
    if (buscaClientes.ocupada && !restaurando) return;
    ++navegacao;
    editandoId = '';
    estado.textContent = '';
    nomeProvisorio.value = '';
    buscaClientes.limpar();
    mostrarEscolha();
  }

  function erroLocal() {
    if (ativo) estado.textContent = 'Não foi possível abrir ou salvar o rascunho no navegador.';
  }

  async function abrirRascunho(vendaId: string): Promise<'indisponivel' | void> {
    const tentativa = ++navegacao;
    const atualizando = () => ativo && tentativa === navegacao;
    try {
      const atual = (await locais.listar()).find((item) => item.vendaId === vendaId);
      if (!atualizando()) return;
      if (atual?.estado !== 'rascunho') return 'indisponivel';
      editandoId = atual.vendaId;
      estado.textContent = '';
      mostrarEdicao(texto('p', 'Abrindo rascunho…'));
      const cliente = atual.cliente;
      if (cliente.id === null) {
        if (geral) editar(atual.vendaId, { ...geral, cliente }, atual.itens);
        else estado.textContent = 'O catálogo ainda não está salvo. Conecte-se e abra o rascunho novamente.';
        return;
      }
      const cotacao = lerCotacao(usuario.id, atual.vendaId, cliente.id);
      if (cotacao) editar(atual.vendaId, cotacao.atual, atual.itens, { anterior: cotacao.anterior });
      else editarSemCotacao(atual);
    } catch { erroLocal(); }
  }

  async function mostrarFila() {
    const pedidos = (await locais.listar()).sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    if (!ativo) return;
    const rascunhos = pedidos.filter((p) => p.estado === 'rascunho');
    const pendentes = pedidos.filter((p) => p.estado === 'aguardando_confirmacao');
    const enviados = pedidos.filter((p) => p.estado === 'confirmado');
    tentar.hidden = !token || !navigator.onLine || !pendentes.length;
    telas.listaPendentes.dataset.vazia = String(!pendentes.length);
    telas.totalRascunhos.textContent = String(rascunhos.length);
    telas.totalPendentes.textContent = String(pendentes.length);
    mostrarCartoes(telas.previaRascunhos, rascunhos.slice(0, 2), 'Nenhum rascunho no aparelho.');
    mostrarCartoes(telas.previaPendentes, pendentes.slice(0, 2), 'Nenhum pedido aguardando sincronização.');
    mostrarCartoes(telas.listaRascunhos, rascunhos, 'Nenhum rascunho no aparelho.');
    mostrarCartoes(telas.listaPendentes, pendentes, 'Nenhum pedido aguardando sincronização.');
    mostrarCartoes(telas.enviadosLocais, enviados, 'Nenhum pedido enviado salvo no aparelho.');
  }

  function mostrarCartoes(destino: HTMLElement, pedidos: PedidoLocal[], vazio: string) {
    const focado = document.activeElement?.closest<HTMLElement>('[data-venda]')?.dataset.venda;
    const ids = new Set([...destino.querySelectorAll<HTMLDetailsElement>('details[open]')]
      .map((detalhe) => detalhe.closest<HTMLElement>('[data-venda]')?.dataset.venda));
    const cartoes = pedidos.map((pedido) => cartaoLocal(pedido, ids.has(pedido.vendaId)));
    const recuperarFoco = destino.contains(document.activeElement);
    destino.replaceChildren(...(cartoes.length ? cartoes : [texto('p', vazio, 'cartao texto-secundario')]));
    if (recuperarFoco) cartoes.find((card) => card.dataset.venda === focado)?.querySelector<HTMLElement>('button, summary')?.focus();
  }

  function cartaoLocal(pedido: PedidoLocal, expandido: boolean) {
    const card = texto('article', '', 'pedido-local');
    card.dataset.venda = pedido.vendaId;
    const data = texto('time', datas.format(new Date(pedido.atualizadoEm)));
    data.dateTime = pedido.atualizadoEm;
    if (pedido.estado === 'rascunho') {
      const titulo = texto('div', '', 'linha-titulo');
      titulo.append(texto('h3', pedido.cliente.nome || 'Cliente não informado'), data);
      const abrir = botao('Abrir rascunho', 'secundario');
      abrir.addEventListener('click', () => void abrirRascunho(pedido.vendaId));
      const rodape = texto('div', '', 'linha-titulo');
      const cotacao = pedido.cliente.id === null ? null : lerCotacao(usuario.id, pedido.vendaId, pedido.cliente.id);
      const total = cotacao ? conferirRascunho(pedido.itens, precosDo(cotacao.atual)).totalCentavos : null;
      rodape.append(texto('span', total === null ? 'Rascunho no aparelho' : moeda.format(total / 100),
        total === null ? 'selo' : 'valor'), abrir);
      card.append(titulo, rodape);
      return card;
    }
    const pendente = pedido.estado === 'aguardando_confirmacao';
    if (pendente) card.classList.add('aguardando');
    const topo = texto('div', '', 'linha-titulo');
    topo.append(texto('span', pedido.estado === 'confirmado' ? `Pedido nº ${pedido.numero}` : 'Aguardando sincronização',
      pendente ? 'selo pendente' : 'eyebrow'), data);
    const detalhes = document.createElement('details');
    detalhes.open = expandido;
    detalhes.append(texto('summary', 'Ver resumo do envio'));
    const itens = document.createElement('ul');
    const catalogo = lerCotacao(usuario.id, pedido.vendaId, pedido.envio.clienteId)?.atual ?? geral;
    for (const item of pedido.envio.itens) {
      const produto = catalogo?.apresentacoes.find(({ id }) => item.apresentacaoId === id);
      itens.append(texto('li', `${produto?.apresentacao ?? `Apresentação ${item.apresentacaoId}`}: `
        + `${item.quantidade.replace('.', ',')} × ${moeda.format(item.precoUnitarioCentavos / 100)}`));
    }
    if (!pendente) detalhes.append(texto('p', 'Itens do envio original. Consulte os dados vigentes com internet.'));
    detalhes.append(itens);
    card.append(topo, texto('h3', pedido.clienteNome));
    if (!pendente) card.append(texto('p', 'Enviado. Consulte a situação com internet.', 'texto-secundario'));
    card.append(detalhes);
    return card;
  }

  async function sincronizar() {
    if (sincronizando || !ativo) return;
    sincronizando = tentar.disabled = telas.sincronizar.disabled = true;
    try {
      do {
        repetir = false;
        await mostrarFila();
        if (!ativo || !token || !navigator.onLine) return;
        const resultados = await locais.sincronizar({ vendedorId: usuario.id, token });
        if (!ativo) return;
        const numeros = resultados.flatMap((r) => r.estado === 'confirmado' ? [r.numero] : []);
        const expirou = resultados.some((r) => r.estado === 'pendente' && r.motivo === 'http' && [401, 403].includes(r.status));
        if (expirou) { semSessao(); return; }
        const falhou = resultados.some((r) => r.estado === 'pendente');
        if (falhou) statusFila.textContent = 'A sincronização não terminou. O envio continua salvo no aparelho.';
        else if (numeros.length) statusFila.textContent = `Enviado ao administrativo: pedido nº ${numeros.join(', ')}.`;
        await mostrarFila();
        if (numeros.length) aoConfirmar();
      } while (ativo && repetir);
    } catch { erroLocal(); }
    finally {
      sincronizando = tentar.disabled = false;
      telas.sincronizar.disabled = !token || !navigator.onLine;
    }
  }

  function editar(
    identificador: string, catalogo: CatalogoRascunho, itensSalvos: readonly ItemRascunho[],
    { anterior = null, precosPendentes = false }: {
      anterior?: CatalogoCliente | null; precosPendentes?: boolean;
    } = {},
  ) {
    editandoId = identificador;
    const clienteId = catalogo.cliente.id;
    const vinculado = clienteId !== null;
    let temCotacao = vinculado && !precosPendentes;
    let validacao: EstadoCotacao = navigator.onLine ? 'consultando' : 'offline';
    let precos = temCotacao ? precosDo(catalogo) : { padrao: {}, cliente: {} };
    let precosAnteriores = anterior && precosDo(anterior);
    const controles = new Map<number, {
      campo: HTMLInputElement; subtotal: HTMLElement; mudanca: HTMLElement; remover: HTMLButtonElement;
      card: HTMLElement; apresentacao: Apresentacao; atualizar(atual: Apresentacao | null): void;
    }>();
    const produtos = document.createElement('fieldset');
    produtos.className = 'itens-rascunho';
    const legenda = texto('legend', 'Itens do pedido');
    const selecionados = document.createElement('div');
    const catalogoRestante = document.createElement('details');
    catalogoRestante.className = 'catalogo-pedido';
    const disponiveis = document.createElement('div');
    catalogoRestante.append(texto('summary', itensSalvos.length ? 'Adicionar mais' : 'Apresentações disponíveis'), disponiveis);
    catalogoRestante.open = !itensSalvos.length;
    produtos.append(legenda, selecionados, catalogoRestante);

    const resumoCliente = texto('div', '', 'resumo-cliente cartao');
    const tituloCliente = texto('h1', vinculado ? catalogo.cliente.nome : 'Rascunho sem cadastro');
    tituloCliente.tabIndex = -1;
    const linhaCliente = texto('div', '', 'linha-titulo');
    linhaCliente.append(tituloCliente, icone('loja', 'icone item-icone'));
    const escolher = botao(vinculado ? 'Voltar para a busca' : 'Vincular cliente', 'texto-acao');
    escolher.addEventListener('click', () => {
      if (buscaClientes.ocupada || gravacoes) return;
      if (vinculado) editandoId = '';
      estado.textContent = '';
      mostrarEscolha();
    });
    resumoCliente.append(texto('p', vinculado ? 'Cliente selecionado · Passo 2 de 2' : 'Venda sem vínculo · Passo 2 de 2', 'eyebrow'),
      linhaCliente, escolher);

    const nomeCliente = document.createElement('input');
    if (!vinculado) {
      const rotulo = texto('label', 'Nome do supermercado');
      nomeCliente.maxLength = 120;
      nomeCliente.value = catalogo.cliente.nome;
      rotulo.append(nomeCliente);
      resumoCliente.insertBefore(rotulo, escolher);
    }
    const regra = texto('div', '', 'aviso-operacional');
    regra.append(texto('strong', 'Regras do pedido'),
      texto('p', 'Estoque insuficiente não bloqueia a venda. Quantidades em kg aceitam até três casas decimais.'));
    const total = document.createElement('p');
    total.className = 'total-rascunho';
    const gravacao = document.createElement('p');
    gravacao.className = 'gravacao';
    gravacao.setAttribute('role', 'status');
    const avisoCotacao = texto('p', '', 'aviso-rede');
    avisoCotacao.setAttribute('role', 'status');
    const consultar = botao('Consultar preços', 'secundario');
    const entrar = botao('Entrar para retomar o rascunho', 'secundario');
    entrar.addEventListener('click', () => telas.entrarParaRetomar(identificador));
    const enviar = botao('Enviar pedido');
    const totalNaBarra = texto('span', '');
    totalNaBarra.setAttribute('aria-hidden', 'true');
    enviar.append(totalNaBarra);
    const sair = botao('Salvar rascunho e sair', 'secundario');
    sair.addEventListener('click', () => telas.sairDoEditor());
    const finalizacao = texto('div', '', 'finalizar-pedido');
    const resumoValores = texto('div', '', 'resumo-valores');
    const linhasValores = document.createElement('ul');
    resumoValores.append(linhasValores, total);
    const revisar = document.createElement('label');
    revisar.className = 'opcao';
    const revisado = document.createElement('input');
    revisado.type = 'checkbox';
    revisar.append(revisado, 'Conferi os novos preços com o cliente');
    const formatar = (centavos: number | null) => centavos === null ? 'indisponível' : moeda.format(centavos / 100);
    let gravacoes = 0;
    let fechando = false;
    let falhou = false;
    function adicionarApresentacao(a: Apresentacao, valor: string, disponivel = true) {
      let unidade = a.unidade;
      const card = texto('article', '', 'item-rascunho');
      const cabecalho = texto('div', '', 'item-identificacao');
      const identificacao = document.createElement('div');
      const nome = texto('h3', a.apresentacao);
      const embalagem = texto('small', a.unidade, 'selo');
      const tipo = texto('small', '', 'selo');
      identificacao.append(nome, embalagem, tipo);
      cabecalho.append(icone('caixa', 'icone item-icone'), identificacao);

      const quantidade = document.createElement('input');
      quantidade.id = `quantidade-${a.id}`;
      quantidade.maxLength = 10;
      quantidade.placeholder = '0';
      quantidade.value = valor;
      const rotulo = texto('label', `${a.apresentacao} (${a.unidade})`, 'apenas-leitor');
      rotulo.htmlFor = quantidade.id;
      const medidor = texto('div', '', 'medidor');
      const remover = botao('×', 'botao-icone remover-item');
      remover.setAttribute('aria-label', `Remover ${a.apresentacao} do pedido`);
      remover.addEventListener('click', () => {
        quantidade.value = '';
        quantidade.dispatchEvent(new Event('input', { bubbles: true }));
        if (card.parentElement === selecionados) {
          disponiveis.append(card);
          catalogoRestante.hidden = false;
          catalogoRestante.querySelector('summary')?.focus();
        } else quantidade.focus();
      });
      cabecalho.append(remover);
      const diminuir = botao('−');
      const aumentar = botao('+');
      diminuir.setAttribute('aria-label', `Diminuir quantidade de ${a.apresentacao}`);
      aumentar.setAttribute('aria-label', `Aumentar quantidade de ${a.apresentacao}`);
      const ajustar = (passo: number) => {
        const valor = quantidade.value.replace(',', '.');
        const formato = unidade === 'kg' ? /^\d{1,6}(\.\d{1,3})?$/ : /^\d{1,6}$/;
        if (valor && !formato.test(valor)) { quantidade.focus(); return; }
        const escala = unidade === 'kg' ? 1000 : 1;
        const proximo = Math.round(Number(valor) * escala) + passo * escala;
        if (proximo >= 1e6 * escala || (!valor && proximo <= 0)) return;
        quantidade.value = proximo <= 0 ? '' : String(proximo / escala).replace('.', ',');
        quantidade.dispatchEvent(new Event('input', { bubbles: true }));
      };
      diminuir.addEventListener('click', () => ajustar(-1));
      aumentar.addEventListener('click', () => ajustar(1));
      medidor.append(diminuir, rotulo, quantidade, aumentar);

      const valores = texto('div', '', 'item-valores');
      const preco = texto('small', '');
      const subtotal = document.createElement('output');
      const mudanca = texto('small', '', 'mudanca-preco');
      valores.append(preco, subtotal);
      card.append(cabecalho, mudanca, valores, medidor);
      (quantidade.value ? selecionados : disponiveis).append(card);
      const controle = { campo: quantidade, subtotal, mudanca, remover, card, apresentacao: a, atualizar };
      controles.set(a.id, controle);
      atualizar(disponivel ? a : null);

      function atualizar(atual: Apresentacao | null) {
        const apresentacao = atual ?? controle.apresentacao;
        controle.apresentacao = apresentacao;
        unidade = apresentacao.unidade;
        nome.textContent = apresentacao.apresentacao;
        embalagem.textContent = unidade;
        quantidade.inputMode = unidade === 'kg' ? 'decimal' : 'numeric';
        rotulo.textContent = `${apresentacao.apresentacao} (${unidade})`;
        remover.setAttribute('aria-label', `Remover ${apresentacao.apresentacao} do pedido`);
        diminuir.disabled = aumentar.disabled = quantidade.disabled = !atual;
        const negociado = apresentacao.precoNegociadoCentavos !== null;
        tipo.hidden = !atual || !temCotacao;
        tipo.className = negociado ? 'selo confirmado' : 'selo';
        tipo.textContent = negociado ? 'Preço negociado' : 'Preço padrão';
        preco.hidden = Boolean(atual) && !temCotacao;
        preco.textContent = atual
          ? `${moeda.format((atual.precoNegociadoCentavos ?? atual.precoPadraoCentavos) / 100)} por ${unidade}`
          : 'Apresentação indisponível. Remova o item para enviar.';
      }
    }

    for (const a of catalogo.apresentacoes) {
      adicionarApresentacao(a, itensSalvos.find((item) => item.apresentacaoId === a.id)?.quantidade ?? '');
    }
    for (const item of itensSalvos) {
      if (controles.has(item.apresentacaoId)) continue;
      adicionarApresentacao({
        id: item.apresentacaoId, apresentacao: `Apresentação nº ${item.apresentacaoId}`, unidade: item.unidade,
        precoPadraoCentavos: 0, precoNegociadoCentavos: null,
      }, item.quantidade, false);
    }
    catalogoRestante.hidden = !disponiveis.childElementCount;
    catalogoRestante.addEventListener('toggle', () => {
      if (catalogoRestante.open) return;
      for (const item of disponiveis.querySelectorAll<HTMLElement>('.item-rascunho')) {
        if (item.querySelector('input')?.value.trim()) selecionados.append(item);
      }
      catalogoRestante.hidden = !disponiveis.childElementCount;
    });

    function itensDoEditor(): ItemRascunho[] {
      return [...controles.values()].flatMap(({ campo, apresentacao: { id, unidade } }) => {
        const quantidade = campo.value.trim();
        return quantidade ? [{ apresentacaoId: id, unidade, quantidade }] : [];
      });
    }

    function conferir() {
      const itens = itensDoEditor();
      const resultado = conferirRascunho(itens, precos);
      const alteracoes = precosAnteriores ? compararPrecosDoRascunho(itens, precosAnteriores, precos) : [];
      for (const [id, { subtotal, mudanca, remover }] of controles) {
        const item = resultado.itens.find((linha) => linha.apresentacaoId === id);
        remover.hidden = !item;
        subtotal.textContent = !item || !temCotacao ? '' : item.subtotalCentavos === null
          ? 'Confira a quantidade e o preço.' : `Subtotal: ${moeda.format(item.subtotalCentavos / 100)}`;
        const alteracao = alteracoes.find((linha) => linha.apresentacaoId === id);
        mudanca.hidden = !alteracao || !item;
        if (alteracao && item) {
          const linha = (texto: string, valor: typeof alteracao.atual) => {
            const p = document.createElement('span');
            p.textContent = `${texto}: ${formatar(valor.precoUnitarioCentavos)} por ${item.unidade} · subtotal ${formatar(valor.subtotalCentavos)}`;
            return p;
          };
          mudanca.replaceChildren(linha('Antes', alteracao.anterior), linha('Agora', alteracao.atual));
        }
      }
      linhasValores.replaceChildren(...resultado.itens.flatMap((item) => {
        const controle = controles.get(item.apresentacaoId);
        if (!controle || item.subtotalCentavos === null) return [];
        const linha = document.createElement('li');
        linha.append(texto('span', controle.apresentacao.apresentacao), texto('strong', moeda.format(item.subtotalCentavos / 100)));
        return [linha];
      }));
      revisar.hidden = !alteracoes.length;
      total.textContent = !vinculado ? 'Vincule o cliente para conferir os preços e enviar.'
        : !temCotacao ? avisoSemPrecos
          : resultado.totalCentavos === null ? 'Total ainda indisponível.' : `Total: ${moeda.format(resultado.totalCentavos / 100)}`;
      totalNaBarra.textContent = vinculado && resultado.totalCentavos !== null ? moeda.format(resultado.totalCentavos / 100) : '';
      avisoCotacao.textContent = !navigator.onLine ? mensagensCotacao.offline
        : !token ? 'Entre com a mesma conta para conferir os preços e enviar.' : !vinculado ? ''
          : mensagensCotacao[validacao];
      entrar.hidden = Boolean(token) || !navigator.onLine;
      entrar.disabled = gravacoes > 0 || falhou;
      consultar.hidden = !token || !vinculado || validacao !== 'indisponivel';
      enviar.disabled = !vinculado || !token || !navigator.onLine || validacao !== 'validada' || resultado.totalCentavos === null || itens.length > 100
        || gravacoes > 0 || fechando || falhou || (alteracoes.length > 0 && !revisado.checked);
      sair.disabled = gravacoes > 0 || fechando || falhou;
    }
    conferir();
    gravacao.textContent = 'Rascunho salvo no aparelho.';
    function dadosDoRascunho(): DadosRascunho {
      const cliente = clienteId === null ? { id: null, nome: nomeCliente.value.trim() }
        : { id: clienteId, nome: tituloCliente.textContent ?? catalogo.cliente.nome };
      return { cliente, itens: itensDoEditor() };
    }

    async function gravar() {
      if (!ativo || fechando) return;
      gravacoes++;
      revisado.checked = false;
      gravacao.textContent = '';
      conferir();
      try {
        await locais.salvarRascunho(identificador, dadosDoRascunho());
        falhou = false;
        if (ativo) gravacao.textContent = 'Rascunho salvo no aparelho.';
        await mostrarFila();
      } catch { falhou = true; erroLocal(); }
      finally { gravacoes--; conferir(); }
    }
    produtos.addEventListener('input', () => void gravar());
    nomeCliente.addEventListener('input', () => void gravar());
    revisado.addEventListener('change', conferir);
    enviar.addEventListener('click', async () => {
      const cotacao = cotacaoEditor;
      if (!ativo || !navigator.onLine || enviar.disabled || buscaClientes.ocupada || !cotacao) return;
      fechando = produtos.disabled = buscaClientes.ocupada = true;
      conferir();
      try {
        const valida = await cotacao.atualizar();
        if (!valida || !ativo || cotacaoEditor !== cotacao) return;
        fechando = false;
        conferir();
        if (enviar.disabled) return;
        fechando = true;
        conferir();
        const precosConferidos = precos;
        await locais.salvarRascunho(identificador, dadosDoRascunho());
        if (!ativo || !navigator.onLine || cotacaoEditor !== cotacao
          || validacao !== 'validada' || precos !== precosConferidos) return;
        await locais.prepararEnvio(identificador, precosConferidos);
        if (!ativo) return;
        statusFila.textContent = 'Pedido salvo no aparelho para envio.';
        if (cotacaoEditor === cotacao) {
          ocultarEditor();
          if (editandoId === identificador) editandoId = '';
          area.replaceChildren();
          telas.aoEnviar();
        }
        await agendarSincronizacao();
      } catch { erroLocal(); }
      finally { fechando = produtos.disabled = buscaClientes.ocupada = false; conferir(); }
    });
    finalizacao.append(avisoCotacao, resumoValores, revisar, gravacao, consultar, entrar, sair);
    const editor = texto('div', '', 'tela-pilha');
    const barraEnvio = texto('div', '', 'barra-envio');
    barraEnvio.append(enviar);
    editor.append(resumoCliente, regra, produtos, finalizacao, barraEnvio);
    mostrarEdicao(editor);
    conferirEditor = conferir;
    if (token && clienteId !== null) {
      const cotacao = acompanharCotacao({
        online: () => navigator.onLine,
        consultar: (sinal) => api.consultarPrecosDoCliente(token, clienteId, sinal),
        aplicar: aplicarCotacao,
        estado(atual) { validacao = atual; conferir(); },
        semSessao,
      });
      cotacaoEditor = cotacao;
      consultar.addEventListener('click', () => void cotacao.atualizar());
      cotacao.mudouConexao();
    }

    function aplicarCotacao(atual: CatalogoCliente) {
      const salvo = guardarCotacao(usuario.id, identificador, atual);
      const tabela = precosDo(atual);
      if (temCotacao && compararPrecosDoRascunho(itensDoEditor(), precos, tabela).length) {
        precosAnteriores = revisado.checked ? precos : (precosAnteriores ?? precos);
        revisado.checked = false;
      } else if (!temCotacao) {
        precosAnteriores = salvo.anterior && precosDo(salvo.anterior);
      }
      precos = tabela;
      temCotacao = true;
      tituloCliente.textContent = atual.cliente.nome;
      const apresentacoes = new Map(atual.apresentacoes.map((a) => [a.id, a]));
      for (const [id, controle] of controles) {
        const apresentacao = apresentacoes.get(id);
        if (!apresentacao && !controle.campo.value.trim()) {
          controle.card.remove();
          controles.delete(id);
        } else {
          controle.atualizar(apresentacao ?? null);
        }
      }
      for (const a of atual.apresentacoes) {
        if (!controles.has(a.id)) adicionarApresentacao(a, '');
      }
      catalogoRestante.hidden = !disponiveis.childElementCount;
    }
  }

  function editarSemCotacao(rascunho: RascunhoLocal) {
    editar(rascunho.vendaId, { cliente: rascunho.cliente, apresentacoes: geral?.apresentacoes ?? [] }, rascunho.itens,
      { precosPendentes: true });
  }
  async function rascunhosCompativeis(clienteId: number | null): Promise<RascunhoLocal[]> {
    return (await locais.listar()).filter((p) => p.estado === 'rascunho')
      .filter((p) => p.cliente.id === null || p.cliente.id === clienteId);
  }

  function escolherRascunho(rascunhos: RascunhoLocal[], selecionado = '') {
    const rotulo = document.createElement('label');
    rotulo.textContent = 'Rascunho que vai receber o cadastro';
    const alvo = document.createElement('select');
    alvo.add(new Option('Novo rascunho', ''));
    for (const p of rascunhos) alvo.add(new Option(`${p.cliente.nome || 'Sem vínculo'} · ${datas.format(new Date(p.atualizadoEm))}`, p.vendaId));
    if (rascunhos.some((r) => r.vendaId === selecionado)) alvo.value = selecionado;
    rotulo.append(alvo);
    return { rotulo, alvo };
  }

  async function vincularRascunho(cliente: ClienteVinculado, catalogo: CatalogoCliente | null, alvo: string, tentativa: number) {
    const existente = alvo ? (await rascunhosCompativeis(cliente.id)).find((p) => p.vendaId === alvo) : undefined;
    if (!ativo || tentativa !== navegacao) return;
    if (alvo && !existente) throw new Error('O rascunho não está mais disponível para vincular.');
    const dados = { cliente, itens: existente?.itens ?? [] };
    const rascunho = existente ? await locais.salvarRascunho(existente.vendaId, dados) : await locais.criarRascunho(dados);
    if (ativo && tentativa === navegacao) {
      const cotacao = catalogo ? guardarCotacao(usuario.id, rascunho.vendaId, catalogo)
        : lerCotacao(usuario.id, rascunho.vendaId, cliente.id);
      if (cotacao) editar(rascunho.vendaId, cotacao.atual, rascunho.itens, { anterior: cotacao.anterior });
      else editarSemCotacao(rascunho);
    }
    await mostrarFila();
  }

  function oferecerVinculo(cliente: ClienteVinculado, catalogo: CatalogoCliente | null, rascunhos: RascunhoLocal[], selecionado = '') {
    editandoId = '';
    const escolha = escolherRascunho(rascunhos, selecionado);
    const vincular = document.createElement('button');
    vincular.textContent = 'Vincular cliente e editar';
    vincular.type = 'button';
    vincular.addEventListener('click', async () => {
      if (buscaClientes.ocupada) return;
      const tentativa = ++navegacao;
      vincular.disabled = buscaClientes.ocupada = true;
      try { await vincularRascunho(cliente, catalogo, escolha.alvo.value, tentativa); }
      catch { erroLocal(); }
      finally { vincular.disabled = buscaClientes.ocupada = false; }
    });
    const cartao = texto('div', '', 'cartao');
    const titulo = texto('h1', 'Vincular cliente ao rascunho');
    titulo.tabIndex = -1;
    cartao.append(titulo, texto('p', cliente.nome), escolha.rotulo, vincular);
    mostrarEdicao(cartao);
  }

  async function abrirCadastroEncontrado(cliente: ClienteVinculado, catalogo: CatalogoCliente | null, alvo: string, tentativa: number) {
    const rascunhos = await rascunhosCompativeis(cliente.id);
    if (!ativo || tentativa !== navegacao) return;
    estado.textContent = `Cadastro encontrado: ${cliente.nome}.`;
    if (!rascunhos.length || rascunhos.some((p) => p.vendaId === alvo)) {
      await vincularRascunho(cliente, catalogo, rascunhos.length ? alvo : '', tentativa);
    } else oferecerVinculo(cliente, catalogo, rascunhos);
  }

  async function selecionarCliente(cliente: ClienteDeCampo) {
    if (!ativo || buscaClientes.ocupada) return;
    const tentativa = ++navegacao;
    const alvo = editandoId;
    buscaClientes.ocupada = true;
    try {
      await abrirCadastroEncontrado({ id: cliente.id, nome: cliente.nome }, null, alvo, tentativa);
    } catch { erroLocal(); }
    finally { buscaClientes.ocupada = false; }
  }

  function oferecerCadastro(
    sugestao: { cnpj: string; cnpjConsultado: boolean; nome: string },
    rascunhos: RascunhoLocal[], alvo: string, tentativa: number, tokenAtual: string,
  ) {
    editandoId = '';
    const conferindo = () => ativo && tentativa === navegacao;
    async function usarCadastroExistente(catalogo: CatalogoCliente, vendaId: string) {
      const compativeis = await rascunhosCompativeis(catalogo.cliente.id);
      if (!conferindo()) return;
      estado.textContent = `CNPJ já cadastrado: ${catalogo.cliente.nome}. Confira o vínculo com o rascunho.`;
      void atualizarClientes();
      oferecerVinculo(catalogo.cliente, catalogo, compativeis, vendaId);
    }
    const formulario = formularioNovoCliente({
      cnpj: sugestao.cnpj, cnpjConsultado: sugestao.cnpjConsultado, escolha: escolherRascunho(rascunhos, alvo),
      sugerirNome: (id) => sugestao.nome || rascunhos.find((p) => p.vendaId === id)?.cliente.nome || '',
      async cadastrar(dados, vendaId) {
        if (!conferindo() || buscaClientes.ocupada) return;
        if (!navigator.onLine) return 'Conecte-se à internet para cadastrar o supermercado.';
        buscaClientes.ocupada = true;
        try {
          if (!sugestao.cnpjConsultado) {
            const consulta = await api.consultarCliente(tokenAtual, dados.cnpj);
            if (!conferindo()) return;
            if (consulta.success) {
              await usarCadastroExistente(consulta.data, vendaId);
              return;
            }
            if (consulta.error === 'sessao') { semSessao(); return; }
            if (consulta.error === 'invalido') return 'Confira o CNPJ informado.';
            if (consulta.error !== 'nao_encontrado') return 'Não foi possível verificar o CNPJ. Tente novamente.';
          }
          const r = await api.cadastrarCliente(tokenAtual, dados);
          if (!conferindo()) return;
          if (r.success) {
            buscaClientes.limpar();
            estado.textContent = 'Supermercado cadastrado e enviado para conferência no administrativo. Confira as quantidades e os preços antes de enviar o pedido.';
            void atualizarClientes();
            try { await vincularRascunho(r.data.cliente, r.data, vendaId, tentativa); }
            catch { return 'O cadastro foi salvo, mas o rascunho não pôde ser vinculado. Busque o CNPJ para retomar.'; }
            return;
          }
          if (r.error === 'sessao') { semSessao(); return; }
          if (r.error === 'conflito') {
            const existente = await api.consultarCliente(tokenAtual, dados.cnpj);
            if (!conferindo()) return;
            if (!existente.success) {
              if (existente.error === 'sessao') semSessao();
              else return 'O CNPJ já está cadastrado. Busque o CNPJ para usar o cadastro existente.';
              return;
            }
            await usarCadastroExistente(existente.data, vendaId);
            return;
          }
          return r.error === 'invalido' ? 'Confira o nome, o endereço e o telefone com DDD.'
            : 'Não foi possível confirmar o cadastro. Tente de novo ou busque o mesmo CNPJ.';
        } catch { return 'Não foi possível concluir o vínculo. Busque o CNPJ para continuar.'; }
        finally { buscaClientes.ocupada = false; }
      },
    });
    formulario.className = 'cartao';
    const titulo = texto('h1', 'Cadastrar supermercado');
    titulo.tabIndex = -1;
    const voltar = botao('Voltar para a busca', 'texto-acao');
    voltar.addEventListener('click', () => {
      if (buscaClientes.ocupada) return;
      ++navegacao;
      editandoId = alvo;
      estado.textContent = '';
      mostrarEscolha();
    });
    mostrarEdicao(titulo, formulario, voltar);
  }

  async function iniciarCadastro(termo: string, documento: string | null, tokenAtual: string) {
    if (!ativo || !navigator.onLine || buscaClientes.ocupada) return;
    const tentativa = ++navegacao;
    const alvo = editandoId;
    buscaClientes.ocupada = true;
    estado.textContent = '';
    try {
      let cnpjConsultado = false;
      const pareceCnpj = documento !== null || (/^[0-9A-Z./-]+$/i.test(termo) && /[\d./]/.test(termo));
      if (documento !== null) {
        estado.textContent = 'Consultando cadastro…';
        const r = await api.consultarCliente(tokenAtual, documento);
        if (!ativo || tentativa !== navegacao) return;
        if (r.success) {
          buscaClientes.limpar();
          void atualizarClientes();
          await abrirCadastroEncontrado(r.data.cliente, r.data, alvo, tentativa);
          return;
        }
        if (r.error === 'sessao') { semSessao(); return; }
        if (r.error !== 'nao_encontrado' && r.error !== 'invalido') {
          estado.textContent = 'Não foi possível consultar o cliente.';
          return;
        }
        cnpjConsultado = r.error === 'nao_encontrado';
        estado.textContent = cnpjConsultado ? 'CNPJ não cadastrado no Essentials. Preencha os dados do supermercado.' : 'Confira o CNPJ informado.';
      }
      const rascunhos = await rascunhosCompativeis(null);
      if (!ativo || tentativa !== navegacao) return;
      const cnpj = documento ?? (pareceCnpj ? termo.slice(0, 18) : '');
      oferecerCadastro({ cnpj, cnpjConsultado, nome: pareceCnpj ? '' : termo }, rascunhos, alvo, tentativa, tokenAtual);
    } catch { erroLocal(); }
    finally { buscaClientes.ocupada = false; }
  }
  novo.addEventListener('click', async () => {
    const catalogo = geral;
    if (!ativo || !catalogo || novo.disabled || buscaClientes.ocupada) return;
    const tentativa = ++navegacao;
    novo.disabled = true;
    try {
      const cliente = { id: null, nome: nomeProvisorio.value.trim() };
      const rascunho = await locais.criarRascunho({ cliente, itens: [] });
      if (ativo && tentativa === navegacao) editar(rascunho.vendaId, { ...catalogo, cliente }, rascunho.itens);
      await mostrarFila();
    } catch { erroLocal(); }
    finally { novo.disabled = false; }
  });
  let atualizandoCatalogo = false;
  async function atualizarCatalogo() {
    if (!token || !navigator.onLine || !ativo || atualizandoCatalogo) return;
    atualizandoCatalogo = true;
    try {
      const r = await api.catalogoGeral(token);
      if (!ativo || !r.success) return;
      guardarCatalogoGeral(usuario.id, r.data);
      geral = r.data;
      novo.disabled = !geral.apresentacoes.length;
      avisoCatalogo.textContent = novo.disabled ? 'Ainda não há apresentações no catálogo.' : '';
    } catch { erroLocal(); }
    finally { atualizandoCatalogo = false; }
  }
  let atualizandoClientes = false;
  async function atualizarClientes() {
    if (!token || !navigator.onLine || !ativo || atualizandoClientes) return;
    atualizandoClientes = true;
    try {
      const r = await api.listarClientes(token);
      if (!ativo || !r.success) return;
      buscaClientes.atualizar(r.data.clientes);
      try { guardarClientes(usuario.id, r.data.clientes); } catch { /* A busca com a sessão aberta continua disponível. */ }
    } finally { atualizandoClientes = false; }
  }
  async function agendarSincronizacao() {
    if (sincronizando) repetir = true;
    else await sincronizar();
  }
  async function retomar() {
    await Promise.all([agendarSincronizacao(), atualizarCatalogo(), atualizarClientes(), cotacaoEditor?.atualizar()]);
  }
  const voltouAoApp = () => { if (document.visibilityState === 'visible') void retomar(); };
  telas.sincronizar.addEventListener('click', () => void retomar(), { signal: encerrar.signal });
  tentar.addEventListener('click', () => void sincronizar(), { signal: encerrar.signal });
  const parar = sincronizarAoRetomar(window, retomar);
  document.addEventListener('visibilitychange', voltouAoApp);
  return {
    novoPedido,
    abrirRascunho,
    ocultarEditor,
    mudouConexao() {
      if (cotacaoEditor) cotacaoEditor.mudouConexao();
      else conferirEditor?.();
    },
    cancelarNavegacao() { ++navegacao; },
    encerrar() {
      ativo = false;
      ocultarEditor();
      parar();
      document.removeEventListener('visibilitychange', voltouAoApp);
      encerrar.abort();
      caixa.replaceChildren();
      telas.previaRascunhos.replaceChildren();
      telas.previaPendentes.replaceChildren();
      telas.listaRascunhos.replaceChildren();
      telas.listaPendentes.replaceChildren();
      telas.enviadosLocais.replaceChildren();
      telas.totalRascunhos.textContent = '0';
      telas.totalPendentes.textContent = '0';
      statusFila.textContent = '';
    },
  };
}
