// Roda na Vercel a cada publicação: cria temas/index.json e caderno/index.json
// com a lista de arquivos de cada coleção (temas gerais e caderno de erros).
// (No computador o servidor local lista a pasta sozinho, então isto não é necessário lá.)
import { existsSync, readdirSync, writeFileSync } from "node:fs";

const RESERVADOS = ["index.json", "areas.json", "novidades.json"];

for (const raiz of ["temas", "caderno"]) {
  const lista = [];
  if (existsSync(raiz)) {
    for (const item of readdirSync(raiz, { withFileTypes: true })) {
      if (item.isFile() && item.name.endsWith(".json") && !RESERVADOS.includes(item.name)) lista.push(item.name);
      if (item.isDirectory()) {
        for (const arq of readdirSync(`${raiz}/${item.name}`)) {
          if (arq.endsWith(".json")) lista.push(`${item.name}/${arq}`);
        }
      }
    }
  }
  lista.sort();
  if (existsSync(raiz)) writeFileSync(`${raiz}/index.json`, JSON.stringify(lista, null, 2));
  console.log(`${raiz}/index.json: ${lista.length} arquivo(s)`);
}
