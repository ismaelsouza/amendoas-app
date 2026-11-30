export function texto<K extends keyof HTMLElementTagNameMap>(tag: K, conteudo: string, classe = ''): HTMLElementTagNameMap[K] {
  const elemento = document.createElement(tag);
  elemento.textContent = conteudo;
  if (classe) elemento.className = classe;
  return elemento;
}

export function botao(rotulo: string, classe = ''): HTMLButtonElement {
  const elemento = texto('button', rotulo, classe);
  elemento.type = 'button';
  return elemento;
}

export function icone(nome: string, classe = 'icone'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', classe);
  svg.setAttribute('aria-hidden', 'true');
  const desenho = document.createElementNS(svg.namespaceURI, 'use');
  desenho.setAttribute('href', `#i-${nome}`);
  svg.append(desenho);
  return svg;
}
