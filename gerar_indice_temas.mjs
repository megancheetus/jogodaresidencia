// Roda na Vercel a cada publicação: cria temas/index.json com a lista de temas.
// (No computador o servidor local lista a pasta sozinho, então isto não é necessário lá.)
import { readdirSync, writeFileSync } from "node:fs";

const RESERVADOS = ["index.json", "areas.json", "novidades.json"];
const lista = [];
for (const item of readdirSync("temas", { withFileTypes: true })) {
  if (item.isFile() && item.name.endsWith(".json") && !RESERVADOS.includes(item.name)) lista.push(item.name);
  if (item.isDirectory()) {
    for (const arq of readdirSync(`temas/${item.name}`)) {
      if (arq.endsWith(".json")) lista.push(`${item.name}/${arq}`);
    }
  }
}
lista.sort();
writeFileSync("temas/index.json", JSON.stringify(lista, null, 2));
console.log(`temas/index.json: ${lista.length} tema(s)`);
