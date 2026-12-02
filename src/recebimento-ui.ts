import { botao, texto } from './field-ui.js';
import type { ConferenciaRemessa, DetalheRota } from './tracking.js';

type Remessa = Extract<DetalheRota, { estado: 'despachada' }>;
type Item = Remessa['itens'][number];
type Conferencia = ConferenciaRemessa['itens'][number];
const hora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Belem' });

export function quantidadeDaRota(valor: string, unidade: Item['unidade']): string {
  const sufixo = unidade !== 'kg' && Number(valor) !== 1 ? 's' : '';
  return `${valor.replace('.', ',')} ${unidade}${sufixo}`;
}

export function mostrarRecebimento(rota: Remessa, registro: NonNullable<Remessa['recebimento']>): HTMLElement {
  const cartao = texto('section', '', 'cartao recibo-rota tela-pilha');
  cartao.append(texto('p', `Recebimento nº ${registro.numero}`, 'eyebrow'),
    texto('h2', 'Recebimento confirmado'), texto('p', hora.format(new Date(registro.confirmadoEm))));
  for (const item of rota.itens) {
    const conferencia = registro.itens.find(({ apresentacaoId }) => apresentacaoId === item.apresentacaoId);
    if (!conferencia) continue;
    const detalhe = texto('div', '', 'item-recibo');
    detalhe.append(texto('h3', item.apresentacao), texto('p', `Recebido: ${quantidadeDaRota(conferencia.recebida, item.unidade)}`),
      texto('p', `Recusado: ${quantidadeDaRota(conferencia.recusada, item.unidade)}`));
    if (conferencia.motivo) detalhe.append(texto('p', `Motivo: ${conferencia.motivo}`));
    if (conferencia.repor) detalhe.append(texto('p', 'Reposição solicitada'));
    cartao.append(detalhe);
  }
  return cartao;
}

export function formularioRecebimento(
  rota: Remessa, enviar: (dados: ConferenciaRemessa) => void, anterior?: ConferenciaRemessa,
): HTMLFormElement {
  const form = texto('form', '', 'tela-pilha');
  form.append(texto('h2', 'Conferir recebimento'),
    texto('p', 'Informe o que o cliente aceitou e recusou em cada item.', 'texto-secundario'));
  const lerItens = rota.itens.map((item) => {
    const salvo = anterior?.itens.find(({ apresentacaoId }) => apresentacaoId === item.apresentacaoId);
    const campo = texto('fieldset', '', 'cartao conferencia-item');
    campo.append(texto('legend', item.apresentacao), texto('p', `Despachado: ${quantidadeDaRota(item.despachada, item.unidade)}`));
    const linha = texto('div', '', 'conferencia-quantidades');
    const recebida = entrada('Recebido', salvo?.recebida ?? item.despachada);
    const recusada = entrada('Recusado', salvo?.recusada ?? '0');
    const recusa = texto('div', '', 'campos-recusa');
    const motivo = texto('textarea', '');
    motivo.maxLength = 240;
    motivo.rows = 2;
    motivo.value = salvo?.motivo ?? '';
    const rotuloMotivo = texto('label', 'Motivo da recusa');
    rotuloMotivo.append(motivo);
    const repor = texto('input', '');
    repor.type = 'checkbox';
    repor.checked = salvo?.repor ?? false;
    const rotuloReposicao = texto('label', '', 'opcao');
    rotuloReposicao.append(repor, ' Cliente solicita reposição');
    recusa.append(rotuloMotivo, rotuloReposicao);
    const erro = texto('p', '', 'erro-conferencia');
    erro.setAttribute('role', 'alert');
    campo.append(linha, recusa, erro);
    form.append(campo);

    function entrada(rotulo: string, valor: string) {
      const label = texto('label', rotulo);
      const input = texto('input', '');
      input.inputMode = item.unidade === 'kg' ? 'decimal' : 'numeric';
      input.maxLength = 10;
      input.value = valor.replace('.', ',');
      label.append(input);
      linha.append(label);
      return input;
    }

    function mostrarRecusa() {
      recusa.hidden = !(Number(recusada.value.replace(',', '.')) > 0);
    }
    recusada.addEventListener('input', mostrarRecusa);
    mostrarRecusa();

    return (): Conferencia | null => {
      const aceito = recebida.value.trim().replace(',', '.');
      const recusado = recusada.value.trim().replace(',', '.');
      const formato = item.unidade === 'kg' ? /^\d{1,6}(?:\.\d{1,3})?$/ : /^\d{1,6}$/;
      const houveRecusa = Number(recusado) > 0;
      erro.textContent = '';
      if (!formato.test(aceito) || !formato.test(recusado)) {
        erro.textContent = item.unidade === 'kg' ? 'Use quantidades com até três casas decimais.' : 'Use quantidades inteiras.';
      } else if (milesimos(aceito) + milesimos(recusado) !== milesimos(item.despachada)) {
        erro.textContent = 'O total recebido e recusado deve ser igual ao despachado.';
      } else if (houveRecusa && !motivo.value.trim()) {
        erro.textContent = 'Informe o motivo da recusa.';
      }
      return erro.textContent ? null : {
        apresentacaoId: item.apresentacaoId, recebida: aceito, recusada: recusado,
        ...(houveRecusa && { motivo: motivo.value.trim(), repor: repor.checked }),
      };
    };
  });
  const confirmar = botao('Confirmar recebimento');
  confirmar.type = 'submit';
  form.append(confirmar);
  form.addEventListener('submit', (evento) => {
    evento.preventDefault();
    const itens = lerItens.map((ler) => ler()).filter((item) => item !== null);
    if (itens.length === lerItens.length) enviar({ recebimentoId: crypto.randomUUID(), itens });
  });
  return form;
}

function milesimos(valor: string): number {
  return Math.round(Number(valor) * 1000);
}
