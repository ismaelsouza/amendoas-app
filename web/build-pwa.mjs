import { createHash } from 'node:crypto';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { carregarInterface } from './recursos.mjs';

const saida = new URL('../dist/acompanhamento-web/', import.meta.url);
const arquivos = ['index.html', 'mobile.css', 'acompanhamento.js', 'manifest.webmanifest', 'icone-192.png', 'icone-512.png'];
const { html, css } = await carregarInterface();
await Promise.all([
  writeFile(new URL('index.html', saida), html),
  writeFile(new URL('mobile.css', saida), css),
  copyFile(new URL('manifest.webmanifest', import.meta.url), new URL('manifest.webmanifest', saida)),
  ...['icone-192.png', 'icone-512.png'].map((nome) => copyFile(new URL(`marca/${nome}`, import.meta.url), new URL(nome, saida))),
]);
const worker = await readFile(new URL('sw.js', import.meta.url), 'utf8');
const hash = createHash('sha256').update(worker);
for (const arquivo of arquivos) hash.update(await readFile(new URL(arquivo, saida)));
await writeFile(new URL('sw.js', saida), worker.replace('__REVISAO__', hash.digest('hex').slice(0, 16)));
