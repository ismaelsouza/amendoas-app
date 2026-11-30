import { readFile } from 'node:fs/promises';

const ler = (caminho) => readFile(new URL(caminho, import.meta.url));

export async function carregarInterface() {
  const [html, css, logotipo, icone, domine, jakarta, licencaDomine, licencaJakarta] = await Promise.all([
    ler('index.html'), ler('mobile.css'), ler('marca/logotipo.png'), ler('marca/icone-192.png'),
    ler('../node_modules/@fontsource-variable/domine/files/domine-latin-wght-normal.woff2'),
    ler('../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2'),
    ler('../node_modules/@fontsource-variable/domine/LICENSE'),
    ler('../node_modules/@fontsource-variable/plus-jakarta-sans/LICENSE'),
  ]);
  const imagem = (png) => `data:image/png;base64,${png.toString('base64')}`;
  const fonte = (woff2) => `data:font/woff2;base64,${woff2.toString('base64')}`;
  return {
    html: html.toString().replace('__LOGOTIPO__', imagem(logotipo)).replace('__SIMBOLO__', imagem(icone)),
    css: `/*\n${licencaDomine}\n${licencaJakarta}\n*/\n`
      + css.toString().replace('__DOMINE__', fonte(domine)).replace('__JAKARTA__', fonte(jakarta)),
  };
}
