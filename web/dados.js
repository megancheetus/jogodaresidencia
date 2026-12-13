// Onde o progresso é guardado: conversa com a API do servidor (/api/...).
// O jogo lê tudo de uma cópia em memória (rápido) e cada mudança é enviada
// ao servidor em segundo plano, na ordem em que aconteceu.
// Cada aparelho guarda um "token" de sessão (localStorage) depois do login.

const CHAVE_TOKEN = "jr:token";
let usuario = null;
let cache = { recordes: {}, erros: {}, lidas: new Set(), estudados: new Set() };
let fila = Promise.resolve();

async function api(metodo, caminho, corpo) {
  const headers = {};
  if (corpo) headers["Content-Type"] = "application/json";
  const token = localStorage.getItem(CHAVE_TOKEN);
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`/api${caminho}`, {
    method: metodo,
    headers,
    body: corpo ? JSON.stringify(corpo) : undefined,
    cache: "no-store",
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(dados.erro || `Erro ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return dados;
}

// ------------------------------------------------------------ conta

export const usuarioAtual = () => usuario;
export const ultimoNome = () => localStorage.getItem("jr:ultimo-nome") || "";

async function iniciarSessao({ token, usuario: u }) {
  localStorage.setItem(CHAVE_TOKEN, token);
  localStorage.setItem("jr:ultimo-nome", u.nome);
  await carregar(u);
}

async function carregar(u) {
  cache = await api("GET", "/eu/progresso");
  cache.lidas = new Set(cache.lidas || []);
  cache.estudados = new Set(cache.estudados || []);
  usuario = u;
}

export const cadastrar = async (nome, senha) => iniciarSessao(await api("POST", "/cadastro", { nome, senha }));
export const entrar = async (nome, senha) => iniciarSessao(await api("POST", "/entrar", { nome, senha }));

/** Se este aparelho já tem uma sessão válida, entra direto. Devolve true se entrou. */
export async function retomarSessao() {
  if (!localStorage.getItem(CHAVE_TOKEN)) return false;
  try {
    await carregar(await api("GET", "/eu"));
    return true;
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem(CHAVE_TOKEN);
      return false;
    }
    throw e;
  }
}

export async function sair() {
  await fila; // termina de salvar o que estiver pendente
  await api("POST", "/sair").catch(() => {});
  localStorage.removeItem(CHAVE_TOKEN);
  usuario = null;
  cache = { recordes: {}, erros: {}, lidas: new Set(), estudados: new Set() };
}

// ------------------------------------------------------------ leitura e gravação

export const recordes = () => cache.recordes;
export const erros = () => cache.erros;

function enviar(caminho, corpo) {
  fila = fila
    .then(() => api("POST", `/eu${caminho}`, corpo))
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

/** Avisos de novidades que o usuário já marcou como lidos (Set de chaves). */
export const novidadesLidas = () => cache.lidas;

export function marcarNovidadesLidas(chaves) {
  for (const c of chaves) cache.lidas.add(c);
  enviar("/lidas", { chaves });
}

/** Temas que o usuário marcou como já estudados (Set de chaves). */
export const estudados = () => cache.estudados;

export function marcarEstudado(chave, estudado) {
  if (estudado) cache.estudados.add(chave);
  else cache.estudados.delete(chave);
  enviar("/estudados", { chave, estudado });
}

function avisarFalha(e) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    document.body.append(t);
  }
  t.textContent = `Não consegui salvar o progresso (${e.message}). Verifique a internet ou entre de novo.`;
  t.classList.add("visivel");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("visivel"), 6000);
}
