import type { ClienteDeCampo } from './tracking.js';
import { icone, texto } from './field-ui.js';

const limite = 8;
const nomeBusca = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const documentoBusca = (valor: string) => valor.toUpperCase().replace(/[./\s-]/g, '');
const exibirCnpj = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');

export function montarBuscaCliente(
  escolher: (cliente: ClienteDeCampo) => void,
  verificarCadastro: ((cnpj: string) => void) | null,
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
  const verificar = document.createElement('button');
  verificar.type = 'button';
  verificar.className = 'secundario';
  verificar.textContent = 'Verificar para cadastrar';
  verificar.hidden = true;
  elemento.append(rotulo, lista, aviso, verificar);
  let clientes: ClienteDeCampo[] | null = null;

  function mostrar() {
    const termo = nomeBusca(campo.value);
    const documento = documentoBusca(campo.value);
    lista.replaceChildren();
    aviso.textContent = '';
    verificar.hidden = true;
    if (!termo) return;
    const encontrados = (clientes ?? []).filter(({ nome, cnpj }) => nomeBusca(nome).includes(termo)
      || (documento && cnpj?.includes(documento)));
    const podeVerificar = verificarCadastro !== null && navigator.onLine;
    const cnpjCompleto = /^[0-9A-Z]{12}[0-9]{2}$/.test(documento);
    verificar.hidden = !podeVerificar || !cnpjCompleto || encontrados.some(({ cnpj }) => cnpj === documento);
    if (!verificar.hidden) aviso.textContent = 'Confira se esse CNPJ já está cadastrado antes de criar um supermercado.';
    else if (!encontrados.length) {
      const situacao = clientes ? 'Nenhum cliente encontrado na lista.' : 'A lista de clientes ainda não está disponível neste aparelho.';
      const instrucao = podeVerificar ? 'Digite o CNPJ completo para verificar um novo cadastro.'
        : 'Para cadastrar, conecte-se à internet e entre na sua conta.';
      aviso.textContent = `${situacao} ${instrucao}`;
    } else if (encontrados.length > limite) aviso.textContent = 'Digite mais para limitar os resultados.';
    else aviso.textContent = `${encontrados.length} ${encontrados.length === 1 ? 'cliente encontrado' : 'clientes encontrados'}.`;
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

  verificar.addEventListener('click', () => {
    if (!verificar.hidden && !verificar.disabled) verificarCadastro?.(documentoBusca(campo.value));
  });
  campo.addEventListener('input', mostrar);
  window.addEventListener('online', mostrar, { signal: sinal });
  window.addEventListener('offline', mostrar, { signal: sinal });
  return {
    elemento, limpar,
    atualizar(dados) { clientes = dados; mostrar(); },
    get ocupada() { return campo.disabled; },
    set ocupada(ocupada) {
      campo.disabled = verificar.disabled = ocupada;
      for (const botao of lista.querySelectorAll('button')) botao.disabled = ocupada;
    },
  };
}
