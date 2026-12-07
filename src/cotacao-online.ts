import type { CatalogoCliente, criarAcompanhamento } from './tracking.js';

export type EstadoCotacao = 'offline' | 'consultando' | 'validada' | 'indisponivel' | 'cadastro';
type Consulta = ReturnType<ReturnType<typeof criarAcompanhamento>['consultarPrecosDoCliente']>;

export function acompanharCotacao({
  online, consultar, aplicar, estado, semSessao,
}: {
  online(): boolean;
  consultar(sinal: AbortSignal): Consulta;
  aplicar(catalogo: CatalogoCliente): void;
  estado(atual: EstadoCotacao): void;
  semSessao(): void;
}): { atualizar(): Promise<boolean>; mudouConexao(): void; encerrar(): void } {
  let ativo = true;
  let consulta: { controle: AbortController; resultado: Promise<boolean> } | undefined;
  let retentativa: ReturnType<typeof setTimeout> | undefined;
  let atraso = 2000;

  function cancelar() {
    clearTimeout(retentativa);
    const anterior = consulta;
    consulta = undefined;
    anterior?.controle.abort();
  }

  function atualizar(): Promise<boolean> {
    if (!ativo || !online()) return Promise.resolve(false);
    if (consulta) return consulta.resultado;
    clearTimeout(retentativa);
    estado('consultando');
    const controle = new AbortController();
    const resultado = Promise.resolve().then(() => conferir(controle));
    consulta = { controle, resultado };
    return resultado;
  }

  async function conferir(controle: AbortController): Promise<boolean> {
    if (controle.signal.aborted) return false;
    try {
      const r = await consultar(controle.signal);
      if (!ativo || !online() || consulta?.controle !== controle) return false;
      if (r.success) {
        aplicar(r.data);
        atraso = 2000;
        estado('validada');
        return true;
      }
      if (r.error === 'sessao') {
        semSessao();
        return false;
      }
      if (r.error === 'nao_encontrado' || r.error === 'invalido') {
        estado('cadastro');
        return false;
      }
    } catch {
      if (!ativo || !online() || consulta?.controle !== controle) return false;
    } finally {
      if (consulta?.controle === controle) consulta = undefined;
    }
    estado('indisponivel');
    retentativa = setTimeout(() => void atualizar(), atraso);
    atraso = Math.min(atraso * 2, 30_000);
    return false;
  }

  return {
    atualizar,
    mudouConexao() {
      if (online()) {
        atraso = 2000;
        void atualizar();
      } else {
        cancelar();
        estado('offline');
      }
    },
    encerrar() {
      ativo = false;
      cancelar();
    },
  };
}
