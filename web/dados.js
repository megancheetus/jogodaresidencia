// Onde o progresso é guardado: conversa com a API do servidor (/api/...).
// O jogo lê tudo de uma cópia em memória (rápido) e cada mudança é enviada
// ao servidor em segundo plano, na ordem em que aconteceu.
// Para publicar online, só a API muda de lugar; este arquivo continua igual.

let usuario = null;
let cache = { recordes: {}, erros: {} };
let fila = Promise.resolve();

async function api(metodo, caminho, corpo) {
  const r = await fetch(`/api${caminho}`, {
    method: metodo,
    headers: corpo ? { "Content-Type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
    cache: "no-store",
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
  return dados;
}

// ------------------------------------------------------------ usuários

/** {usuarios: [{id, nome}], migrado} */
export const listarUsuarios = () => api("GET", "/usuarios");
export const criarUsuario = (nome) => api("POST", "/usuarios", { nome });
export const usuarioAtual = () => usuario;
export const ultimoUsuario = () => Number(localStorage.getItem("jr:ultimo-usuario")) || null;

/** Carrega o progresso do usuário e passa a salvar nele. */
export async function entrar(u) {
  await fila; // termina de salvar o que estiver pendente do usuário anterior
  cache = await api("GET", `/usuarios/${u.id}/progresso`);
  usuario = u;
  localStorage.setItem("jr:ultimo-usuario", u.id);
}

/** Junta progresso de fora (navegador / jogo de terminal) no usuário atual. */
export async function importar({ recordes, erros }, marcarMigrado) {
  const r = await api("POST", `/usuarios/${usuario.id}/importar`, { recordes, erros, marcarMigrado });
  await entrar(usuario);
  return r;
}

// ------------------------------------------------------------ leitura e gravação

export const recordes = () => cache.recordes;
export const erros = () => cache.erros;

function enviar(caminho, corpo) {
  const id = usuario.id;
  fila = fila
    .then(() => api("POST", `/usuarios/${id}${caminho}`, corpo))
    .catch((e) => avisarFalha(e));
}

export function gravarRecorde(chave, { pontos, pct }) {
  cache.recordes[chave] = pct == null ? { pontos } : { pontos, pct };
  enviar("/recordes", { chave, pontos, pct: pct ?? null });
}

/** acertos = null tira o item da lista de erros. */
export function gravarErro(chave, acertos) {
  if (acertos == null) delete cache.erros[chave];
  else cache.erros[chave] = acertos;
  enviar("/erros", { chave, acertos });
}

function avisarFalha(e) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    document.body.append(t);
  }
  t.textContent = `Não consegui salvar o progresso (${e.message}). O servidor está aberto?`;
  t.classList.add("visivel");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("visivel"), 6000);
}
