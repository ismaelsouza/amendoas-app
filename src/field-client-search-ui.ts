import type { ClienteDeCampo } from './tracking.js';
import { icone, texto } from './field-ui.js';

const limite = 8;
const nomeBusca = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const documentoBusca = (valor: string) => valor.toUpperCase().replace(/[./\s-]/g, '');
const exibirCnpj = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');

export function montarBuscaCliente(
  escolher: (cliente: ClienteDeCampo) => void,
  iniciarCadastro: ((termo: string, cnpjCompleto: string | null) => void) | null,
  sinal: AbortSignal,
): {
  elemento: HTMLElement; ocupada: boolean; atualizar(clientes: ClienteDeCampo[]): void; limpar(): void;
} {
  const elemento = document.createElement('div');
  elemento.className = 'cartao busca-cliente';
  const rotulo = document.createElement('label');
  rotulo.textContent = 'Buscar cliente por nome ou CNPJ';
  const campo = document.createElement('input');
  campo.type = 'search';
  campo.autocomplete = 'off';
  campo.maxLength = 120;
  campo.placeholder = 'Digite o nome ou CNPJ';
  campo.setAttribute('aria-controls', 'clientes-encontrados');
  rotulo.append(campo, icone('buscar'));
  const lista = document.createElement('ul');
  lista.id = 'clientes-encontrados';
  lista.className = 'sugestoes-clientes';
  lista.setAttribute('aria-label', 'Clientes encontrados');
  const aviso = document.createElement('p');
  aviso.setAttribute('role', 'status');
  const cadastrar = document.createElement('button');
  cadastrar.type = 'button';
  cadastrar.className = 'secundario';
  cadastrar.textContent = 'Cadastrar cliente';
  cadastrar.hidden = true;
  elemento.append(rotulo, lista, aviso, cadastrar);
  let clientes: ClienteDeCampo[] | null = null;
  let cnpjCompleto: string | null = null;

  function podeCadastrar() {
    return iniciarCadastro !== null && navigator.onLine;
  }

  function mostrar() {
    const consulta = campo.value.trim();
    const termo = nomeBusca(consulta);
    const documento = documentoBusca(consulta);
    lista.replaceChildren();
    aviso.textContent = '';
    cadastrar.hidden = true;
    cadastrar.disabled = campo.disabled || !podeCadastrar();
    cnpjCompleto = !/\s/.test(consulta) && /^[0-9A-Z]{12}[0-9]{2}$/.test(documento) ? documento : null;
    if (!termo) return;
    const encontrados = (clientes ?? []).filter(({ nome, cnpj }) => nomeBusca(nome).includes(termo)
      || (documento && cnpj?.includes(documento)));
    const cnpjNaoListado = cnpjCompleto !== null && !encontrados.some(({ cnpj }) => cnpj === cnpjCompleto);
    cadastrar.hidden = encontrados.length > 0 && !cnpjNaoListado;
    if (!encontrados.length) {
      const situacao = clientes ? 'Nenhum cliente encontrado na lista.' : 'A lista de clientes ainda não está disponível neste aparelho.';
      aviso.textContent = situacao;
    } else if (cnpjNaoListado) aviso.textContent = 'O CNPJ informado não aparece na lista.';
    else if (encontrados.length > limite) aviso.textContent = 'Digite mais para limitar os resultados.';
    else aviso.textContent = `${encontrados.length} ${encontrados.length === 1 ? 'cliente encontrado' : 'clientes encontrados'}.`;
    if (!cadastrar.hidden && !podeCadastrar()) {
      aviso.textContent += ' Para cadastrar, conecte-se à internet e entre na sua conta.';
    }
    for (const cliente of encontrados.slice(0, limite)) {
      const item = document.createElement('li');
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'secundario';
      botao.disabled = campo.disabled;
      const nome = document.createElement('span');
      nome.append(texto('strong', cliente.nome), texto('small', cliente.cnpj ? exibirCnpj(cliente.cnpj) : 'Sem CNPJ no cadastro'));
      botao.append(nome, icone('seta-curta'));
      botao.addEventListener('click', () => {
        limpar();
        escolher(cliente);
      });
      item.append(botao);
      lista.append(item);
    }
  }

  function limpar() {
    campo.value = '';
    mostrar();
  }

  cadastrar.addEventListener('click', () => {
    if (!cadastrar.hidden && !cadastrar.disabled) iniciarCadastro?.(campo.value.trim(), cnpjCompleto);
  });
  campo.addEventListener('input', mostrar);
  window.addEventListener('online', mostrar, { signal: sinal });
  window.addEventListener('offline', mostrar, { signal: sinal });
  return {
    elemento, limpar,
    atualizar(dados) { clientes = dados; mostrar(); },
    get ocupada() { return campo.disabled; },
    set ocupada(ocupada) {
      campo.disabled = ocupada;
      cadastrar.disabled = ocupada || !podeCadastrar();
      for (const botao of lista.querySelectorAll('button')) botao.disabled = ocupada;
    },
  };
}
