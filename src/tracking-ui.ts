import { criarAcompanhamento } from './tracking.js';
import type { Acompanhamento, PaginaVendas, Vendedor } from './tracking.js';
import { iniciarRascunhos } from './field-draft-ui.js';
import { controlesDeCorrecao } from './corrections-ui.js';
import { perfilOffline, permitirAcessoOffline } from './browser-drafts.js';
import { botao, icone, texto } from './field-ui.js';

function porId<T extends HTMLElement>(id: string, tipo: { new(): T }): T {
  const elemento = document.getElementById(id);
  if (!(elemento instanceof tipo)) throw new Error(`Elemento inválido: ${id}`);
  return elemento;
}
const acesso = porId('acesso', HTMLElement);
const form = porId('entrar', HTMLFormElement);
const login = porId('login', HTMLInputElement);
const senha = porId('senha', HTMLInputElement);
const entrar = porId('botao-entrar', HTMLButtonElement);
const mostrarSenha = porId('mostrar-senha', HTMLButtonElement);
const permitirOffline = porId('permitir-offline', HTMLInputElement);
const retomada = porId('retomada-offline', HTMLElement);
const abrirOffline = porId('abrir-offline', HTMLButtonElement);
const fecharOffline = porId('fechar-offline', HTMLButtonElement);
const appCampo = porId('app-campo', HTMLElement);
const barraApp = porId('barra-app', HTMLElement);
const telaAtual = porId('tela-atual', HTMLElement);
const navegacao = porId('navegacao', HTMLElement);
const voltarPedidos = porId('voltar-pedidos', HTMLButtonElement);
const sincronizar = porId('sincronizar', HTMLButtonElement);
const telas = {
  inicio: porId('inicio', HTMLElement),
  novo: porId('painel-rascunhos', HTMLElement),
  rascunhos: porId('rascunhos-salvos', HTMLElement),
  pedidos: porId('painel', HTMLElement),
  detalhe: porId('detalhe-pedido', HTMLElement),
};
type Tela = keyof typeof telas;
const rotulos: Record<Tela, string> = {
  inicio: 'Painel', novo: 'Novo pedido', rascunhos: 'Rascunhos', pedidos: 'Meus pedidos', detalhe: 'Detalhes do pedido',
};
const botoesNav = navegacao.querySelectorAll<HTMLButtonElement>('button[data-ir]');
const nome = porId('vendedor', HTMLElement);
const tituloInicio = porId('titulo-inicio', HTMLElement);
const lista = porId('lista-vendas', HTMLElement);
const listaFiltradaVazia = porId('lista-filtrada-vazia', HTMLElement);
const mais = porId('mais', HTMLButtonElement);
const atualizar = porId('atualizar', HTMLButtonElement);
const sair = porId('sair', HTMLButtonElement);
const status = porId('status', HTMLElement);
const erro = porId('erro', HTMLElement);
const totalConfirmados = porId('total-confirmados', HTMLElement);
const ultimaConsulta = porId('ultima-consulta', HTMLElement);
const seloRede = porId('selo-rede', HTMLElement);
const resumoRede = porId('resumo-rede', HTMLElement);
const estadoConexao = porId('estado-conexao', HTMLElement);
const pedidosLocais = porId('pedidos-locais', HTMLElement);
const estadoFila = porId('estado-fila', HTMLElement);
const enviadosLocais = porId('enviados-locais', HTMLElement);
const pedidosOnline = porId('pedidos-online', HTMLElement);
const filtros = document.querySelectorAll<HTMLButtonElement>('button[data-filtro-pedidos]');
const base = location.origin + '/api-amendoas-adm';
const api = criarAcompanhamento(base);
const instalacaoSegura = location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost';
const avisoAmbiente = porId('aviso-ambiente', HTMLElement);
const host = location.hostname;
if (/(?:^|\.)[^.]*-dsv\./i.test(host)) {
  avisoAmbiente.textContent = 'Ambiente de desenvolvimento (DSV) · dados de teste';
  avisoAmbiente.hidden = false;
  document.title = `[DSV] ${document.title}`;
} else if (host === 'app-amendoas-hml.homologacao-app.com.br' || host === 'homologacao-app.com.br') {
  avisoAmbiente.textContent = 'Ambiente de homologação (HML)';
  avisoAmbiente.classList.add('aviso-ambiente-hml');
  avisoAmbiente.hidden = false;
  document.title = `[HML] ${document.title}`;
}

const hora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Belem' });
const situacoes: Record<Acompanhamento['situacao'], string> = {
  aguardando_despacho: 'Aguardando despacho', em_entrega: 'Em entrega', entrega_parcial: 'Entrega parcial',
  entregue: 'Entregue', sem_aceite: 'Recebimento sem aceite',
  finalizado_entrega_parcial: 'Finalizado com entrega parcial', cancelado: 'Cancelado',
};
const modalidades: Record<Acompanhamento['remessas'][number]['modalidade'], string> = {
  frota_propria: 'Frota própria', transportadora: 'Transportadora', retirada: 'Retirada',
};
const erros = {
  rede: 'Não foi possível conectar. Confira a rede e tente novamente.',
  sessao: 'Login inválido ou sessão encerrada. Entre de novo.',
  nao_encontrado: 'Pedido não encontrado.',
  invalido: 'Confira os dados informados.',
  resposta: 'O administrativo retornou dados inesperados.',
  servidor: 'O administrativo não pôde concluir a consulta.',
  conflito: 'O pedido mudou. Atualize a consulta.',
};
type Falha = keyof typeof erros;
type Filtro = 'todos' | 'envios' | 'pendentes' | 'confirmados';
type PedidoEnviado = PaginaVendas['pedidos'][number];
let sessao: Vendedor | null = null;
let cursor: number | null = null;
let listagem = 0;
let rascunhos: ReturnType<typeof iniciarRascunhos> | undefined;
let filtroAtual: Filtro = 'todos';
let origemDetalhe: HTMLElement | null = null;

function aplicarFiltro(filtro = filtroAtual) {
  filtroAtual = filtro;
  const soLocais = !sessao || !navigator.onLine;
  pedidosLocais.hidden = filtro !== 'todos' && filtro !== 'envios';
  pedidosLocais.dataset.filtro = filtro;
  enviadosLocais.hidden = !soLocais || filtro !== 'todos';
  pedidosOnline.hidden = soLocais || filtro === 'envios';
  for (const cartao of lista.children) {
    if (cartao instanceof HTMLElement) {
      cartao.hidden = filtro !== 'todos' && cartao.dataset.filtro !== filtro;
    }
  }
  listaFiltradaVazia.hidden = !ultimaConsulta.textContent || filtro === 'todos' || filtro === 'envios'
    || lista.querySelector(':scope > :not([hidden])') !== null;
  for (const item of filtros) item.setAttribute('aria-pressed', String(item.dataset.filtroPedidos === filtro));
}

function mostrarConexao() {
  const conectado = navigator.onLine;
  seloRede.textContent = conectado ? 'Online' : 'Offline';
  seloRede.classList.toggle('sem-rede', !conectado);
  resumoRede.textContent = conectado ? 'Conexão ativa' : 'Sem conexão';
  estadoConexao.textContent = !sessao ? 'Acesso no aparelho. Entre com a mesma conta para sincronizar e consultar entregas.'
    : conectado ? '' : 'Sem conexão. Use os pedidos salvos neste aparelho.';
  sincronizar.disabled = !sessao || !conectado;
  aplicarFiltro();
}

function mostrarTela(tela: Tela, focar = true) {
  const destino = telas[tela];
  const mudou = destino.hidden;
  for (const bloco of Object.values(telas)) bloco.hidden = bloco !== destino;
  if (tela !== 'detalhe') telas.detalhe.replaceChildren();
  telaAtual.textContent = rotulos[tela];
  estadoFila.hidden = tela !== 'inicio' && tela !== 'pedidos';
  voltarPedidos.hidden = tela !== 'detalhe';
  navegacao.hidden = tela === 'detalhe';
  document.body.classList.toggle('com-navegacao', !navegacao.hidden);
  for (const botao of botoesNav) {
    if (botao.dataset.ir === tela) botao.setAttribute('aria-current', 'page');
    else botao.removeAttribute('aria-current');
  }
  if (mudou) window.scrollTo(0, 0);
  if (focar) destino.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
}

function limparSessao() {
  rascunhos?.encerrar();
  rascunhos = undefined;
  sessao = null;
  cursor = null;
  origemDetalhe = null;
  appCampo.hidden = barraApp.hidden = navegacao.hidden = true;
  acesso.hidden = false;
  document.body.classList.remove('com-navegacao', 'na-area-vendedor');
  for (const tela of Object.values(telas)) tela.hidden = true;
  telas.detalhe.replaceChildren();
  lista.replaceChildren();
  status.textContent = ultimaConsulta.textContent = '';
  totalConfirmados.textContent = '—';
  mais.hidden = true;
  retomada.hidden = !perfilOffline();
}

function falha(codigo: Falha) {
  if (codigo === 'sessao' && sessao) limparSessao();
  erro.textContent = erros[codigo];
}

function abrirAreaVendedor(usuario: Vendedor['usuario'], token: string | null) {
  try {
    rascunhos = iniciarRascunhos({
      editor: telas.novo,
      previaRascunhos: porId('previa-rascunhos', HTMLElement),
      previaPendentes: porId('previa-pendentes', HTMLElement),
      listaRascunhos: porId('lista-rascunhos', HTMLElement),
      listaPendentes: porId('lista-pendentes', HTMLElement),
      enviadosLocais,
      totalRascunhos: porId('total-rascunhos', HTMLElement),
      totalPendentes: porId('total-pendentes', HTMLElement),
      sincronizar,
      tentar: porId('tentar-sincronizar', HTMLButtonElement),
      statusFila: estadoFila,
      abrirEditor: () => mostrarTela('novo'),
      sairDoEditor: () => mostrarTela('rascunhos'),
      aoEnviar: () => { aplicarFiltro('todos'); mostrarTela('pedidos'); },
    }, api, usuario, token, base, () => falha('sessao'), () => void listar());
  } catch {
    erro.textContent = 'Rascunhos indisponíveis neste navegador.';
  }
  tituloInicio.textContent = `Olá, ${usuario.nome}`;
  nome.textContent = usuario.nome;
  fecharOffline.hidden = Boolean(token);
  sair.hidden = atualizar.hidden = !token;
  acesso.hidden = true;
  appCampo.hidden = barraApp.hidden = false;
  document.body.classList.add('na-area-vendedor');
  aplicarFiltro('todos');
  mostrarConexao();
  mostrarTela('inicio');
  if (token) void listar();
}

function qtd(valor: string, unidade: Acompanhamento['itens'][number]['unidade']): string {
  const sufixo = unidade !== 'kg' && Number(valor) !== 1 ? 's' : '';
  return `${valor.replace('.', ',')} ${unidade}${sufixo}`;
}

function renderEntregas(pedido: Acompanhamento): DocumentFragment {
  const resultado = document.createDocumentFragment();
  if (pedido.aguardaConfirmacao && pedido.situacao === 'aguardando_despacho') {
    resultado.append(texto('p', 'Aguardando confirmação', 'selo pendente'),
      texto('p', 'O administrativo recebeu o pedido. O despacho pode ser feito após a confirmação.'));
  } else {
    resultado.append(texto('p', situacoes[pedido.situacao], `selo ${pedido.situacao}`));
  }
  for (const item of pedido.itens) {
    const cartao = texto('section', '', 'cartao');
    const titulo = texto('div', '', 'linha-titulo');
    titulo.append(texto('h3', item.apresentacao), icone('caixa', 'icone item-icone'));
    const recebido = Math.min(100, Math.round(100 * Number(item.recebida) / (Number(item.pedida) || 1)));
    const linhaProgresso = texto('div', '', 'linha-progresso');
    const progresso = document.createElement('progress');
    progresso.max = 100;
    progresso.value = recebido;
    progresso.setAttribute('aria-label', `Recebido de ${item.apresentacao}`);
    linhaProgresso.append(progresso, texto('span', `${recebido}% recebido`));
    const medidas: [string, string][] = [
      ['Pedido', item.pedida], ['Despachado', item.despachada], ['Recebido', item.recebida],
      ['Em trânsito', item.emTransito], ['Recusado', item.recusada],
      ['A despachar', item.pendenteDespacho], ['A receber', item.pendenteRecebimento],
    ];
    if (Number(item.cancelada) > 0) medidas.push(['Cancelado', item.cancelada]);
    const resumo = texto('dl', '', 'quantidades-entrega');
    for (const [rotulo, valor] of medidas) {
      const par = document.createElement('div');
      par.append(texto('dt', rotulo), texto('dd', qtd(valor, item.unidade)));
      resumo.append(par);
    }
    cartao.append(titulo, linhaProgresso, resumo);
    resultado.append(cartao);
  }
  const historico = texto('section', '', 'tela-pilha');
  historico.append(texto('h2', 'Linha do tempo de remessas'));
  if (!pedido.remessas.length) historico.append(texto('p', 'Nenhuma remessa despachada.', 'cartao texto-secundario'));
  else {
    const linha = texto('div', '', 'timeline');
    for (const remessa of pedido.remessas) {
      const bloco = texto('article', '', 'remessa');
      const registro = remessa.recebimento;
      bloco.append(texto('h3', `Remessa nº ${remessa.numero}`), texto('p', modalidades[remessa.modalidade]),
        texto('span', registro ? 'Recebimento confirmado' : 'Aguardando recebimento', registro ? 'selo confirmado' : 'selo pendente'));
      if (registro) bloco.append(texto('p', `Confirmado em ${hora.format(new Date(registro.confirmadoEm))}`));
      const itens = document.createElement('ul');
      for (const item of remessa.itens) {
        const rec = registro?.itens.find(({ apresentacaoId }) => apresentacaoId === item.apresentacaoId);
        itens.append(texto('li', `${item.apresentacao}. Despachado: ${qtd(item.despachada, item.unidade)}.`
          + (rec ? ` Recebido: ${qtd(rec.recebida, item.unidade)}. Recusado: ${qtd(rec.recusada, item.unidade)}.` : '')));
      }
      bloco.append(itens);
      linha.append(bloco);
    }
    historico.append(linha);
  }
  resultado.append(historico);
  return resultado;
}

function abrirDetalhe(pedido: PedidoEnviado, origem: HTMLElement, abrirCorrecoes = false) {
  const atual = sessao;
  if (!atual) return;
  origemDetalhe = origem;
  const topo = texto('div', '', 'cartao');
  const titulo = texto('h1', pedido.cliente);
  titulo.id = 'titulo-detalhe';
  titulo.tabIndex = -1;
  topo.append(texto('p', `Pedido nº ${pedido.numero}`, 'eyebrow'), titulo, texto('p', hora.format(new Date(pedido.fechadoEm))));
  const detalhes = texto('div', '', 'tela-pilha');
  detalhes.setAttribute('aria-live', 'polite');
  const atualizarEntregas = botao('Atualizar situação', 'secundario');
  const correcoes = texto('section', '', 'cartao');
  correcoes.id = 'correcoes-detalhe';
  const controles = controlesDeCorrecao({
    api, numero: pedido.numero, sessaoAtual: () => sessao?.token ?? null, semSessao: () => falha('sessao'),
  });
  correcoes.append(texto('h2', 'Solicitação de correções'),
    texto('p', 'Alterações de quantidade ou preço exigem aprovação antes da primeira saída.'), controles);
  telas.detalhe.replaceChildren(topo, detalhes, atualizarEntregas, correcoes);
  mostrarTela('detalhe');

  async function carregarEntregas() {
    if (atualizarEntregas.disabled || !atual) return;
    atualizarEntregas.disabled = true;
    detalhes.textContent = 'Consultando situação…';
    const r = await api.entregas(atual.token, pedido.numero);
    if (atual !== sessao || !detalhes.isConnected) return;
    atualizarEntregas.disabled = false;
    if (r.success) detalhes.replaceChildren(renderEntregas(r.data));
    else if (r.error === 'sessao') falha(r.error);
    else detalhes.replaceChildren(texto('p', erros[r.error], 'mensagem'));
  }
  atualizarEntregas.addEventListener('click', () => void carregarEntregas());
  void carregarEntregas();
  if (abrirCorrecoes) controles.querySelector('button')?.click();
}

function vendaCard(pedido: PedidoEnviado) {
  const card = texto('article', '', 'pedido-confirmado');
  const aguarda = pedido.aguardaConfirmacao;
  if (aguarda !== undefined) card.dataset.filtro = aguarda ? 'pendentes' : 'confirmados';
  const topo = texto('div', '', 'linha-titulo');
  const data = texto('time', hora.format(new Date(pedido.fechadoEm)));
  data.dateTime = pedido.fechadoEm;
  topo.append(texto('span', `Pedido nº ${pedido.numero}`, 'eyebrow'), data);
  const acoes = texto('div', '', 'acoes-pedido');
  const entregas = botao(aguarda ? 'Ver pedido' : 'Ver entregas');
  const correcoes = botao('Correções', 'secundario');
  entregas.addEventListener('click', () => abrirDetalhe(pedido, entregas));
  correcoes.addEventListener('click', () => abrirDetalhe(pedido, correcoes, true));
  acoes.append(entregas, correcoes);
  const situacao = aguarda ? 'Aguardando confirmação'
    : aguarda === false ? 'Confirmado pelo administrativo' : 'Enviado ao administrativo';
  const estilo = aguarda ? 'selo pendente' : aguarda === false ? 'selo confirmado' : 'selo';
  card.append(topo, texto('h3', pedido.cliente), texto('span', situacao, estilo), acoes);
  return card;
}

async function listar(continuar = false) {
  const atual = sessao;
  if (!atual || !navigator.onLine || (continuar && cursor === null)) return;
  const consulta = ++listagem;
  mais.disabled = atualizar.disabled = true;
  status.textContent = 'Consultando pedidos…';
  const r = await api.listar(atual.token, continuar ? cursor ?? undefined : undefined);
  if (atual !== sessao || consulta !== listagem) return;
  mais.disabled = atualizar.disabled = false;
  status.textContent = '';
  if (!r.success) {
    if (r.error === 'sessao') falha(r.error);
    else status.textContent = erros[r.error];
    return;
  }
  cursor = r.data.proximoAntesDe;
  if (!continuar) lista.replaceChildren();
  lista.append(...r.data.pedidos.map(vendaCard));
  totalConfirmados.textContent = String(lista.querySelectorAll('[data-filtro="confirmados"]').length);
  ultimaConsulta.textContent = `Atualizado em ${hora.format(new Date())}`;
  aplicarFiltro();
  if (!continuar && !r.data.pedidos.length && filtroAtual === 'todos') {
    status.textContent = 'Nenhum pedido recebido pelo administrativo.';
  }
  mais.hidden = cursor === null;
}

mostrarSenha.addEventListener('click', () => {
  const visivel = senha.type === 'password';
  senha.type = visivel ? 'text' : 'password';
  mostrarSenha.setAttribute('aria-pressed', String(visivel));
});
form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!instalacaoSegura || entrar.disabled) return;
  entrar.disabled = true;
  entrar.textContent = 'Entrando…';
  erro.textContent = '';
  const r = await api.entrar(login.value.trim(), senha.value);
  senha.value = '';
  senha.type = 'password';
  mostrarSenha.setAttribute('aria-pressed', 'false');
  entrar.disabled = false;
  entrar.textContent = 'Entrar';
  if (!r.success) { falha(r.error); return; }
  sessao = r.data;
  try {
    permitirAcessoOffline(permitirOffline.checked ? r.data.usuario : null);
  } catch {
    erro.textContent = 'O navegador não conseguiu salvar a preferência de acesso offline.';
  }
  abrirAreaVendedor(r.data.usuario, r.data.token);
});
abrirOffline.addEventListener('click', () => {
  const perfil = perfilOffline();
  if (!perfil || sessao || entrar.disabled) return;
  erro.textContent = '';
  abrirAreaVendedor(perfil, null);
});
fecharOffline.addEventListener('click', limparSessao);
voltarPedidos.addEventListener('click', () => {
  mostrarTela('pedidos', !origemDetalhe?.isConnected);
  origemDetalhe?.focus();
  origemDetalhe = null;
});
for (const item of document.querySelectorAll<HTMLButtonElement>('button[data-ir]')) {
  item.addEventListener('click', () => {
    switch (item.dataset.ir) {
      case 'novo': rascunhos?.novoPedido(); break;
      case 'inicio': case 'rascunhos':
        rascunhos?.cancelarNavegacao();
        mostrarTela(item.dataset.ir);
        break;
      case 'pedidos':
        rascunhos?.cancelarNavegacao();
        const filtro = item.dataset.filtro;
        aplicarFiltro(filtro === 'envios' || filtro === 'pendentes' || filtro === 'confirmados' ? filtro : 'todos');
        mostrarTela('pedidos');
        if (filtro !== 'envios') void listar();
        break;
    }
  });
}
for (const item of filtros) {
  item.addEventListener('click', () => {
    const valor = item.dataset.filtroPedidos;
    if (valor === 'todos' || valor === 'envios' || valor === 'pendentes' || valor === 'confirmados') aplicarFiltro(valor);
  });
}
mais.addEventListener('click', () => void listar(true));
atualizar.addEventListener('click', () => void listar());
sair.addEventListener('click', () => {
  const antes = sessao;
  erro.textContent = '';
  try { permitirAcessoOffline(null); }
  catch { erro.textContent = 'Não foi possível desativar o acesso offline. Limpe os dados deste site no navegador.'; }
  permitirOffline.checked = false;
  limparSessao();
  if (antes) void api.sair(antes.token);
});
window.addEventListener('online', () => { mostrarConexao(); void listar(); });
window.addEventListener('offline', mostrarConexao);
if (!instalacaoSegura) {
  entrar.disabled = true;
  erro.textContent = 'Abra o aplicativo por HTTPS antes de informar sua senha.';
} else {
  retomada.hidden = !perfilOffline();
  if (!document.documentElement.hasAttribute('data-android-embarcado') && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      porId('aviso-offline', HTMLElement).textContent = 'O navegador não preparou a abertura sem internet.';
    });
  }
}
