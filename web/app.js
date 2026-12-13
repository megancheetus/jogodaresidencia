// Menus e carregamento dos temas. Os jogos ficam em ./modos/
import { h, tela, escolha, novaSessao, lerRecorde, estrelas, pendentes, icone } from "./nucleo.js";
import { cadastrar, entrar, sair, retomarSessao, usuarioAtual, ultimoNome, novidadesLidas, marcarNovidadesLidas,
  estudados, marcarEstudado } from "./dados.js";
import resumo from "./modos/resumo.js";
import classificar from "./modos/classificar.js";
import quiz from "./modos/quiz.js";
import sobrevivencia from "./modos/sobrevivencia.js";
import forca from "./modos/forca.js";
import imagens from "./modos/imagens.js";
import treino from "./modos/treino.js";

// Para criar um jogo novo: crie um arquivo em modos/ e adicione aqui.
const MODOS = [resumo, classificar, quiz, sobrevivencia, forca, imagens];

const TECLAS = "123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/**
 * Três coleções de conteúdo, cada uma com a sua página:
 * - temas/     → página inicial (estudo dos temas gerais)
 * - caderno/   → página "Caderno de erros" (assuntos que vieram das questões erradas)
 * - simulados/ → página "Correção de simulados" (questões erradas de cada simulado)
 * Todas usam o mesmo formato de JSON e as mesmas grandes áreas (temas/areas.json).
 * prefixo: entra na chave do progresso, para um arquivo de uma coleção nunca dividir
 * recordes e erros com um arquivo de mesmo nome de outra.
 * As páginas extras (caderno e simulados) têm um card na página inicial (tecla própria)
 * e um endereço (#caderno, #simulados) para recarregar no mesmo lugar.
 */
const COLECOES = {
  temas: { id: "temas", raiz: "temas", nome: "Temas gerais", prefixo: "", temas: [], areas: [],
    icone: "camadas", termo: ["tema", "temas"] },
  caderno: { id: "caderno", raiz: "caderno", nome: "Caderno de erros", prefixo: "caderno/", temas: [], areas: [],
    icone: "caderno", termo: ["assunto", "assuntos"], hash: "#caderno", tecla: "K", classe: "",
    sub: "Os assuntos das questões que você errou, separados por grande área.",
    subVazio: "Os assuntos das questões que você errou vão aparecer aqui, separados por grande área.",
    cardVazio: "Ainda sem assuntos. Eles entram aqui a partir do seu caderno de erros.",
    areaVazia: "Nenhum assunto do caderno de erros nesta área ainda." },
  simulados: { id: "simulados", raiz: "simulados", nome: "Correção de simulados", prefixo: "simulados/", temas: [], areas: [],
    icone: "simulado", termo: ["simulado", "simulados"], hash: "#simulados", tecla: "S", classe: "simulados",
    sub: "As questões que você errou em cada simulado, separadas por grande área.",
    subVazio: "As questões erradas dos seus simulados vão aparecer aqui, separadas por grande área.",
    cardVazio: "Ainda sem simulados. As questões erradas de cada simulado entram aqui.",
    areaVazia: "Nenhuma questão de simulado nesta área ainda." },
};
const PAGINAS_EXTRAS = [COLECOES.caderno, COLECOES.simulados];
const temasGerais = () => COLECOES.temas.temas;
const todosOsTemas = () => Object.values(COLECOES).flatMap((c) => c.temas);
let avisos = [];
let novidades = []; // temas/novidades.json, da mais recente para a mais antiga

// ------------------------------------------------------------ carregar

async function buscar(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) return null;
  return r.json();
}

/** Links de uma listagem de pasta do servidor (arquivos e subpastas terminadas em "/"). */
async function listarPasta(url) {
  const html = await (await fetch(url, { cache: "no-store" })).text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("a")].map((a) => decodeURIComponent(a.getAttribute("href") || ""));
}

const RESERVADOS = ["index.json", "areas.json", "novidades.json"];

/**
 * Lista os arquivos de uma coleção (temas/ ou caderno/): "area/arquivo.json" para os
 * que estão numa pasta de área, "arquivo.json" para os soltos. Usa <raiz>/index.json se existir.
 */
async function listarArquivos(raiz) {
  try {
    const lista = await buscar(`../${raiz}/index.json`);
    if (Array.isArray(lista)) return lista;
  } catch { /* sem índice: lê a listagem das pastas */ }
  const itens = await listarPasta(`../${raiz}/`).catch(() => []);
  const soltos = itens.filter((n) => n.endsWith(".json") && !RESERVADOS.includes(n));
  const pastas = itens.filter((n) => n.endsWith("/") && !n.startsWith("/") && !n.startsWith("."));
  const porPasta = await Promise.all(pastas.map(async (p) =>
    (await listarPasta(`../${raiz}/${encodeURIComponent(p.slice(0, -1))}/`))
      .filter((n) => n.endsWith(".json"))
      .map((n) => `${p}${n}`)));
  return [...soltos, ...porPasta.flat()].sort();
}

/** Grandes áreas na ordem de temas/areas.json; pastas fora da lista entram no fim. */
function montarAreas(definidas, arquivos) {
  const lista = definidas.map((a) => ({ pasta: a.pasta, nome: a.nome, icone: a.icone || "camadas" }));
  for (const arq of arquivos) {
    const pasta = arq.includes("/") ? arq.split("/")[0] : "";
    if (lista.some((a) => a.pasta === pasta)) continue;
    const nome = pasta ? pasta.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Outros";
    lista.push({ pasta, nome, icone: "camadas" });
  }
  return lista;
}

function montarTema(arquivo, t, colecao) {
  // A chave do progresso usa só o nome do arquivo (sem a pasta da área):
  // mover um tema de área não apaga recordes nem a lista de erros.
  // No caderno de erros a chave ganha o prefixo "caderno/".
  const stem = arquivo.split("/").pop().replace(/\.json$/, "");
  const blocos = t.blocos?.length ? t.blocos : [t];
  const curto = t.titulo.split(" - ")[0];
  blocos.forEach((b, i) => {
    b._chave = `${colecao.prefixo}${stem}:${i}`;
    // "★ Assunto (caiu 3x SES-PE)" → nome limpo + selo "Caiu 3x"
    const caiu = b.titulo.match(/\s*\(caiu (\d+)x[^)]*\)\s*$/i);
    b.caiu = caiu ? Number(caiu[1]) : b.titulo.trim().startsWith("★") ? 1 : 0;
    b.titulo = b.titulo.replace(/^\s*★\s*/, "").replace(/\s*\(caiu \d+x[^)]*\)\s*$/i, "");
    b.nomeCurto = b.titulo;
    if (blocos.length > 1) b.titulo = `${curto} › ${b.titulo}`;
    b.categorias ??= {};
    b.itens ??= [];
    b.quiz ??= [];
    b.forca = (b.forca || []).filter((f) => f?.palavra && f?.dica);
    // "imagens": questões com figura (modo Identifique na imagem e Sessão iconográfica)
    b.imagens = (b.imagens || []).filter((q) => q?.imagem && q?.pergunta && Array.isArray(q.opcoes));
    for (const q of b.imagens) q._tipo = "imagem";
    for (const o of [...b.itens, ...b.quiz, ...b.forca, ...b.imagens]) o._bloco = b._chave;
  });
  // "modos" (opcional): quais jogos aparecem no menu de cada bloco, ex. ["resumo", "classificar"].
  // Sem o campo, aparecem todos os que o bloco tiver dados. O Quiz geral do tema não depende disso.
  const modos = Array.isArray(t.modos) ? t.modos : null;
  return { titulo: t.titulo, curto, blocos, stem, modos, colecao, pasta: arquivo.includes("/") ? arquivo.split("/")[0] : "" };
}

async function carregarColecao(colecao, areasDefinidas) {
  const arquivos = await listarArquivos(colecao.raiz);
  const lidos = await Promise.all(arquivos.map(async (arq) => {
    try {
      const url = arq.split("/").map(encodeURIComponent).join("/");
      return montarTema(arq, await buscar(`../${colecao.raiz}/${url}`), colecao);
    } catch (e) {
      avisos.push(`Erro no arquivo ${colecao.raiz}/${arq}: ${e.message}`);
      return null;
    }
  }));
  colecao.temas = lidos.filter(Boolean);
  // dois arquivos com o mesmo nome em áreas diferentes dividiriam o mesmo progresso
  const vistos = new Map();
  for (const t of colecao.temas) {
    if (vistos.has(t.stem))
      avisos.push(`Há dois arquivos chamados "${t.stem}.json" em ${colecao.raiz}/ (${vistos.get(t.stem) || "raiz"} e ${t.pasta || "raiz"}). Renomeie um deles: eles dividem o mesmo progresso.`);
    else vistos.set(t.stem, t.pasta);
  }
  colecao.areas = montarAreas(areasDefinidas, arquivos)
    .map((a) => ({ ...a, colecao, temas: colecao.temas.filter((t) => t.pasta === a.pasta) }));
  for (const t of colecao.temas) t.area = colecao.areas.find((a) => a.pasta === t.pasta);
}

async function carregarTemas() {
  avisos = [];
  let areasDefinidas = [];
  try {
    areasDefinidas = (await buscar("../temas/areas.json")) || [];
  } catch (e) {
    avisos.push(`Erro no arquivo areas.json: ${e.message}`);
  }
  await Promise.all(Object.values(COLECOES).map((c) => carregarColecao(c, areasDefinidas)));
  try {
    const lista = await buscar("../temas/novidades.json");
    novidades = Array.isArray(lista) ? lista.filter((n) => n?.titulo)
      .sort((a, b) => String(b.data || "").localeCompare(String(a.data || ""))) : [];
  } catch (e) {
    avisos.push(`Erro no arquivo novidades.json: ${e.message}`);
  }
}

// ------------------------------------------------------------ menus

/**
 * itens: [{nome, desc, meta, classe, acao, estudado}]
 * estudado (opcional): chave do tema; o card ganha o botão "Marcar como estudado".
 * extra: {el, opcoes} — bloco mostrado antes da lista, com teclas próprias (reservadas).
 */
function menu({ titulo, sub, rotulo, voltar, rotuloVoltar, iconeVoltar, itens, rodape, extra, grade, tituloLista }) {
  novaSessao();
  const main = tela({ titulo, sub, rotulo, voltar, rotuloVoltar, iconeVoltar });
  const reservadas = (extra?.opcoes || []).flatMap((o) => o.teclas);
  const teclas = [...TECLAS].filter((t) => !reservadas.includes(t));
  const lista = h("div", { class: `menu ${grade ? "grade" : ""}` });
  const opcoes = itens.map((it, i) => {
    const el = h("button", { class: `item-menu ${it.classe || ""}` },
      it.icone ? h("span", { class: "im-icone" }, icone(it.icone)) : null,
      h("span", { class: "im-texto" },
        h("span", { class: "im-nome" }, it.nome,
          it.selo ? h("span", { class: "selo", title: "Vezes que o assunto caiu na prova" }, it.selo) : null),
        it.desc ? h("span", { class: "im-desc" }, it.desc) : null),
      it.meta ? h("span", { class: "im-meta" }, it.meta) : null,
      h("kbd", {}, teclas[i]));
    lista.append(it.estudado ? cardComEstudado(el, it) : el);
    return { teclas: [teclas[i]], el, valor: it.acao };
  });
  if (extra) {
    main.append(extra.el);
    opcoes.push(...extra.opcoes);
  }
  if (tituloLista) main.append(h("h2", { class: "titulo-secao" }, tituloLista));
  main.append(lista);
  if (rodape) main.append(rodape);
  if (voltar) opcoes.push({ teclas: ["0"], el: h("span"), valor: voltar });
  escolha(opcoes).then((acao) => acao());
}

/** Chave de um tema na lista de "já estudados" (mesmo prefixo do progresso). */
const chaveTema = (t) => `${t.colecao.prefixo}${t.stem}`;

/**
 * Envolve o card de um tema com o botão de marcar como estudado. O botão fica fora
 * do card (botão dentro de botão não vale em HTML), posicionado no canto de baixo.
 */
function cardComEstudado(el, it) {
  const chave = it.estudado;
  const marca = h("button", { type: "button", class: "marca-estudado" });
  const pintar = () => {
    const sim = estudados().has(chave);
    el.classList.toggle("estudado", sim);
    marca.classList.toggle("ativo", sim);
    marca.setAttribute("aria-pressed", String(sim));
    marca.title = sim ? "Desmarcar: ainda não estudei" : "Marcar este tema como já estudado";
    marca.setAttribute("aria-label", `${sim ? "Desmarcar" : "Marcar"} como estudado: ${it.nome}`);
    marca.replaceChildren(icone(sim ? "certo" : "circulo"), sim ? "Estudado" : "Marcar como estudado");
  };
  marca.addEventListener("click", (e) => {
    e.stopPropagation();
    marcarEstudado(chave, !estudados().has(chave));
    pintar();
  });
  pintar();
  return h("div", { class: "item-com-estudado" }, el, marca);
}

function metaRecorde(chave) {
  const r = lerRecorde(chave);
  if (!r) return null;
  return h("span", { class: "rec" }, r.pct != null ? estrelas(r.pct) : null, h("span", { class: "pts" }, `${r.pontos} pts`));
}

function itemTreino(blocos, voltar, titulo) {
  const n = pendentes(blocos).length;
  return {
    nome: treino.nome,
    icone: treino.icone,
    desc: n ? `${n} pendente${n > 1 ? "s" : ""}` : "Nenhum erro pendente",
    classe: `treino ${n ? "tem" : ""}`,
    acao: () => jogar(treino, { blocos, bloco: { titulo }, voltar }),
  };
}

/** Roda um modo; "Jogar de novo" repete, qualquer saída volta ao menu. */
async function jogar(modo, { bloco, blocos = [bloco], voltar }) {
  novaSessao();
  const ctx = {
    bloco,
    blocos,
    voltar,
    tela: (nomeModo) => tela({ titulo: nomeModo, sub: bloco.titulo, voltar, rotuloVoltar: "Sair", iconeVoltar: "fechar" }),
  };
  while ((await modo.jogar(ctx)) === "denovo");
  voltar();
}

/** Cartões das grandes áreas de uma coleção (temas gerais, caderno de erros ou simulados). */
function itensAreas(colecao) {
  const nomeTema = colecao.termo;
  const vazio = `Nenhum ${nomeTema[0]} ainda`;
  return colecao.areas.map((a) => {
    const nQuestoes = a.temas.reduce((s, t) => s + contarQuestoes(t), 0);
    const nErros = pendentes(a.temas.flatMap((t) => t.blocos)).length;
    const nEstudados = a.temas.filter((t) => estudados().has(chaveTema(t))).length;
    return {
      nome: a.nome,
      icone: a.icone,
      desc: a.temas.length
        ? [`${a.temas.length} ${nomeTema[a.temas.length > 1 ? 1 : 0]} · ${nQuestoes} questões`,
           nEstudados ? `${nEstudados} de ${a.temas.length} estudado${a.temas.length > 1 ? "s" : ""}` : null,
           nErros ? `${nErros} erro${nErros > 1 ? "s" : ""} pendente${nErros > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")
        : vazio,
      classe: a.temas.length ? "" : "vazia",
      acao: () => menuArea(a),
    };
  });
}

function rodapeInicio() {
  return h("footer", { class: "rodape" },
    ...avisos.map((a) => h("p", { class: "aviso entrou" }, a)),
    h("p", { class: "atalhos" }, icone("teclado"), "Números e letras escolhem · Enter continua · Esc volta"));
}

/** Guarda a página atual no endereço (#caderno, #simulados), para recarregar no mesmo lugar. */
function marcarPagina(hash) {
  if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
}

/** Página inicial: estudo dos temas gerais. */
function menuTemas() {
  marcarPagina("");
  menu({
    rotulo: "Painel de estudos",
    titulo: `Olá, ${usuarioAtual().nome.split(" ")[0]}`,
    sub: "Escolha uma grande área ou retome o que precisa de revisão.",
    voltar: sairDaConta,
    rotuloVoltar: "Sair",
    iconeVoltar: "sair",
    grade: true,
    tituloLista: "Grandes áreas",
    itens: itensAreas(COLECOES.temas),
    rodape: rodapeInicio(),
    extra: juntarExtras(cardNovidades(), ...PAGINAS_EXTRAS.map(cardColecao), cardRevisao(COLECOES.temas)),
  });
}

/** Página de uma coleção extra (caderno de erros ou simulados), nas mesmas grandes áreas. */
function menuColecao(c) {
  marcarPagina(c.hash);
  menu({
    rotulo: c.nome,
    titulo: c.nome,
    sub: c.temas.length ? c.sub : c.subVazio,
    voltar: menuTemas,
    rotuloVoltar: "Início",
    grade: true,
    tituloLista: "Grandes áreas",
    itens: itensAreas(c),
    rodape: rodapeInicio(),
    extra: c.temas.length ? juntarExtras(cardRevisao(c)) : null,
  });
}

/** Card da página inicial que leva a uma coleção extra (caderno de erros ou simulados). */
function cardColecao(c) {
  const nQuestoes = c.temas.reduce((s, t) => s + contarQuestoes(t), 0);
  const nErros = pendentes(c.temas.flatMap((t) => t.blocos)).length;
  const desc = c.temas.length
    ? [`${c.temas.length} ${c.termo[c.temas.length > 1 ? 1 : 0]} · ${nQuestoes} questões`,
       nErros ? `${nErros} erro${nErros > 1 ? "s" : ""} pendente${nErros > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")
    : c.cardVazio;
  const el = h("button", { class: "item-caderno" },
    h("span", { class: "cc-icone" }, icone(c.icone)),
    h("span", { class: "im-texto" },
      h("span", { class: "im-nome" }, c.nome),
      h("span", { class: "im-desc" }, desc)),
    h("span", { class: "cc-seta" }, icone("seta")),
    h("kbd", {}, c.tecla));
  return { el: h("section", { class: `card-caderno ${c.classe}` }, el), opcoes: [{ teclas: [c.tecla], el, valor: () => menuColecao(c) }] };
}

/** Vários blocos "extra" (cards) acima da lista do menu, cada um com suas teclas. */
function juntarExtras(...extras) {
  const presentes = extras.filter(Boolean);
  return {
    el: h("div", { class: "cards-inicio" }, ...presentes.map((x) => x.el)),
    opcoes: presentes.flatMap((x) => x.opcoes),
  };
}

// ------------------------------------------------------------ novidades

/** Chave de um aviso (fica salva na conta quando ele é marcado como lido). */
const idNovidade = (n) => n.id || `${n.data || ""}|${n.titulo}`;

function formatarData(data) {
  const [a, m, d] = String(data || "").split("-");
  return d ? `${d}/${m}/${a}` : "";
}

/**
 * Card de avisos (temas novos e mudanças na plataforma). Mostra só os que a
 * pessoa ainda não marcou como lidos; quando não sobra nenhum, o card some.
 */
function cardNovidades() {
  const lidas = novidadesLidas();
  const pendentesNv = novidades.filter((n) => !lidas.has(idNovidade(n)));
  if (!pendentesNv.length) return null;

  const contador = h("span", { class: "cn-contador" });
  const todas = h("button", { type: "button", class: "nv-todas", title: "Marcar todos os avisos como lidos" },
    icone("certo"), "Marcar todas como lidas");
  const lista = h("ul", { class: "nv-lista" });
  const card = h("section", { class: "card-novidades", "aria-live": "polite" },
    h("h2", {}, h("span", { class: "cn-icone" }, icone("sino")), "Novidades", contador, todas),
    lista);

  const restantes = () => lista.querySelectorAll(".novidade:not(.saindo)").length;
  const atualizar = () => {
    const n = restantes();
    contador.textContent = `${n} nova${n > 1 ? "s" : ""}`;
    todas.hidden = n < 2;
  };
  /** Tira os itens da tela com uma animação curta; sem itens, tira o card. */
  const remover = (itens) => {
    marcarNovidadesLidas(itens.map((li) => li.dataset.id));
    for (const li of itens) li.classList.add("saindo");
    const alvo = restantes() ? itens : [card];
    if (alvo[0] === card) card.classList.add("saindo");
    setTimeout(() => alvo.forEach((el) => el.remove()), 220);
    atualizar();
  };

  for (const n of pendentesNv) {
    const area = n.area != null ? COLECOES.temas.areas.find((a) => a.pasta === n.area) : null;
    const li = h("li", { class: "novidade", "data-id": idNovidade(n) },
      h("div", { class: "nv-corpo" },
        h("div", { class: "nv-topo" },
          area ? h("span", { class: "nv-area" }, icone(area.icone), area.nome) : null,
          n.data ? h("time", { class: "nv-data", datetime: n.data }, formatarData(n.data)) : null),
        h("p", { class: "nv-titulo" }, n.titulo),
        n.texto ? h("p", { class: "nv-texto" }, n.texto) : null),
      h("button", { type: "button", class: "nv-check", title: "Marcar como lida", "aria-label": `Marcar como lida: ${n.titulo}`,
        onclick: () => remover([li]) }, icone("certo")));
    lista.append(li);
  }
  todas.addEventListener("click", () => remover([...lista.querySelectorAll(".novidade:not(.saindo)")]));
  atualizar();
  return { el: card, opcoes: [] };
}

const contarQuestoes = (t) => t.blocos.reduce((s, b) => s + b.itens.length + b.quiz.length + b.forca.length + b.imagens.length, 0);

/** Página de onde a coleção começa: inicial (temas), caderno de erros ou simulados. */
const inicioDa = (colecao) => (colecao.hash ? () => menuColecao(colecao) : menuTemas);

function menuArea(area) {
  const voltarAqui = () => menuArea(area);
  const itens = area.temas.map((t) => ({
    nome: t.curto,
    icone: area.colecao.icone,
    desc: `${t.blocos.length} bloco${t.blocos.length > 1 ? "s" : ""} · ${contarQuestoes(t)} questões`,
    estudado: chaveTema(t),
    acao: () => menuTema(t),
  }));
  if (area.temas.length) itens.push(itemTreino(area.temas.flatMap((t) => t.blocos), voltarAqui, area.nome));
  menu({
    rotulo: area.colecao.hash ? area.colecao.nome : "Grande área",
    titulo: area.nome,
    sub: area.temas.length ? `Escolha um ${area.colecao.termo[0]}` : null,
    voltar: inicioDa(area.colecao),
    grade: true,
    itens,
    rodape: area.temas.length ? null : h("p", { class: "vazio" },
      area.colecao.hash
        ? area.colecao.areaVazia
        : `Nenhum tema nesta área ainda. Coloque os arquivos .json na pasta temas/${area.pasta || ""}.`),
  });
}

// ------------------------------------------------------------ precisa de revisão

const LIMITE_FRACO = 70;  // aproveitamento abaixo disso (menos de ★★☆) pede revisão
const MAX_REVISAO = 5;    // quantos blocos aparecem no card

/** Blocos com erros pendentes ou aproveitamento baixo, do mais urgente ao menos. */
function blocosParaRevisar(colecao) {
  const lista = [];
  for (const tema of colecao.temas) {
    for (const bloco of tema.blocos) {
      const nErros = pendentes([bloco]).length;
      const fracos = [["Classificar", "classificar"], ["Quiz", "quiz"]]
        .map(([nome, sufixo]) => ({ nome, pct: lerRecorde(`${bloco._chave}:${sufixo}`)?.pct }))
        .filter((f) => f.pct != null && f.pct < LIMITE_FRACO);
      if (!nErros && !fracos.length) continue;
      lista.push({ tema, bloco, nErros, fracos, pior: Math.min(100, ...fracos.map((f) => f.pct)) });
    }
  }
  return lista.sort((a, b) => b.nErros - a.nErros || a.pior - b.pior);
}

function cardRevisao(colecao) {
  const todos = blocosParaRevisar(colecao);
  const lista = todos.slice(0, MAX_REVISAO);
  const card = h("section", { class: "card-revisao" },
    h("h2", {}, h("span", { class: "cr-icone" }, icone("revisar")), "Precisa de revisão"));
  if (!lista.length) {
    card.append(h("p", { class: "cr-vazio" }, colecao.temas.some((t) => t.blocos.some((b) => lerRecorde(`${b._chave}:classificar`) || lerRecorde(`${b._chave}:quiz`)))
      ? "Nada pendente. Tudo em dia!"
      : "Jogue alguns blocos: o que precisar de revisão aparece aqui."));
    return { el: card, opcoes: [] };
  }
  const opcoes = lista.map((r, i) => {
    const tecla = "ABCDE"[i];
    const nome = r.tema.blocos.length > 1 ? `${r.tema.curto} › ${r.bloco.nomeCurto}` : r.tema.curto;
    const motivos = [
      r.nErros ? `${r.nErros} erro${r.nErros > 1 ? "s" : ""} pendente${r.nErros > 1 ? "s" : ""}` : null,
      ...r.fracos.map((f) => `${f.nome}: ${f.pct}%`),
    ].filter(Boolean).join(" · ");
    const el = h("button", { class: "item-revisao" },
      h("span", { class: "im-texto" },
        h("span", { class: "im-nome" }, nome),
        h("span", { class: "im-desc" }, motivos)),
      h("span", { class: "im-meta cr-meta" },
        r.fracos.length ? estrelas(r.pior) : null,
        r.nErros ? h("span", { class: "cr-selo", title: "Erros pendentes" }, r.nErros) : null),
      h("kbd", {}, tecla));
    card.append(el);
    return { teclas: [tecla], el, valor: () => menuBloco(r.bloco, inicioDa(colecao)) };
  });
  if (todos.length > lista.length)
    card.append(h("p", { class: "cr-vazio" }, `+ ${todos.length - lista.length} outro${todos.length - lista.length > 1 ? "s" : ""} bloco${todos.length - lista.length > 1 ? "s" : ""} para revisar`));
  return { el: card, opcoes };
}

function menuTema(tema) {
  const voltarArea = () => menuArea(tema.area);
  if (tema.blocos.length === 1) return menuBloco(tema.blocos[0], voltarArea);
  const voltarAqui = () => menuTema(tema);
  const blocos = tema.blocos;
  const itens = blocos.map((b) => ({
    nome: b.nomeCurto,
    selo: b.caiu ? (b.caiu > 1 ? `Caiu ${b.caiu}x` : "Caiu na prova") : null,
    meta: resumoBloco(b),
    acao: () => menuBloco(b, voltarAqui),
  }));
  const todas = blocos.flatMap((b) => b.quiz);
  if (todas.length) {
    const geral = { titulo: `${tema.curto} › Quiz geral`, _chave: `${blocos[0]._chave}:geral`, quiz: todas, itens: [], forca: [], imagens: [], categorias: {} };
    itens.push({
      nome: "Quiz geral",
      icone: "embaralhar",
      desc: `Todas as ${todas.length} perguntas misturadas`,
      meta: metaRecorde(`${geral._chave}:quiz`),
      classe: "especial",
      acao: () => jogar(quiz, { bloco: geral, voltar: voltarAqui }),
    });
  }
  const figuras = blocos.flatMap((b) => b.imagens);
  if (figuras.length) {
    const sessao = { titulo: `${tema.curto} › Sessão iconográfica`, _chave: `${blocos[0]._chave}:iconografia`, imagens: figuras, quiz: [], itens: [], forca: [], categorias: {} };
    itens.push({
      nome: "Sessão iconográfica",
      icone: "imagem",
      desc: `Todas as ${figuras.length} imagens do tema misturadas`,
      meta: metaRecorde(`${sessao._chave}:imagens`),
      classe: "especial",
      acao: () => jogar(imagens, { bloco: sessao, voltar: voltarAqui }),
    });
  }
  itens.push(itemTreino(blocos, voltarAqui, tema.curto));
  menu({ rotulo: tema.area.nome, titulo: tema.curto, sub: `${blocos.length} blocos · escolha por onde começar`, voltar: voltarArea, itens });
}

/** Estrelas de Classificar (C) e Quiz (Q) ao lado do nome do bloco. */
function resumoBloco(b) {
  const partes = [];
  for (const [letra, sufixo, nome] of [["C", "classificar", "Classificar"], ["Q", "quiz", "Quiz"], ["I", "imagens", "Identifique na imagem"]]) {
    const r = lerRecorde(`${b._chave}:${sufixo}`);
    if (r?.pct != null) partes.push(h("span", { class: "rec", title: nome }, letra, " ", estrelas(r.pct)));
  }
  return partes.length ? h("span", { class: "recs" }, ...partes) : null;
}

function menuBloco(bloco, voltar) {
  const voltarAqui = () => menuBloco(bloco, voltar);
  const tema = todosOsTemas().find((t) => t.blocos.includes(bloco));
  const itens = MODOS.filter((m) => m.disponivel(bloco) && (!tema?.modos || tema.modos.includes(m.id))).map((m) => ({
    nome: m.nome,
    icone: m.icone,
    desc: m.desc,
    meta: m.id === "resumo" ? null : metaRecorde(`${bloco._chave}:${m.id}`),
    acao: () => jogar(m, { bloco, voltar: voltarAqui }),
  }));
  itens.push(itemTreino([bloco], voltarAqui, bloco.titulo));
  menu({ rotulo: tema?.curto, titulo: bloco.nomeCurto, sub: "Escolha como quer estudar", voltar, itens, grade: true });
}

// ------------------------------------------------------------ conta

/** Formulário de conta: campos + botão principal + link para a outra tela. */
function formConta({ titulo, sub, campos, rotuloBotao, enviar, outra }) {
  novaSessao();
  const main = tela({ rotulo: "Jogo da Residência", titulo, sub });
  const erro = h("p", { class: "aviso entrou", role: "alert" });
  const botao = h("button", { class: "principal", type: "submit" }, rotuloBotao);
  const form = h("form", {
    class: "form-usuario",
    onsubmit: async (e) => {
      e.preventDefault();
      erro.textContent = "";
      const valores = campos.map((c) => c.value);
      const problema = enviar.validar(valores);
      if (problema) {
        erro.textContent = problema;
        return;
      }
      botao.disabled = true;
      botao.textContent = "Aguarde…";
      try {
        await enviar.acao(valores);
      } catch (err) {
        erro.textContent = err.status ? err.message : `Não consegui falar com o servidor (${err.message}).`;
        botao.disabled = false;
        botao.textContent = rotuloBotao;
        return;
      }
      menuTemas();
    },
  }, ...campos, botao, erro,
  h("p", { class: "troca-conta" }, outra.texto, " ",
    h("button", { type: "button", class: "link", onclick: outra.acao }, outra.link)));
  main.append(form);
  (campos.find((c) => !c.value) || campos[0]).focus();
}

const campoNome = (valor = "") => h("input", {
  class: "campo", name: "nome", maxlength: 30, placeholder: "Nome de usuário", value: valor,
  autocomplete: "username", autocapitalize: "words", "aria-label": "Nome de usuário",
});
const campoSenha = (placeholder, autocomplete) => h("input", {
  class: "campo", type: "password", maxlength: 200, placeholder, autocomplete, "aria-label": placeholder,
});

function telaEntrar() {
  formConta({
    titulo: "Entrar",
    sub: "Entre com seu nome de usuário e senha para continuar de onde parou.",
    campos: [campoNome(ultimoNome()), campoSenha("Senha", "current-password")],
    rotuloBotao: "Entrar",
    enviar: {
      validar: ([nome, senha]) => (!nome.trim() ? "Digite seu nome de usuário." : !senha ? "Digite sua senha." : null),
      acao: ([nome, senha]) => entrar(nome.trim(), senha),
    },
    outra: { texto: "Ainda não tem conta?", link: "Criar conta", acao: telaCadastro },
  });
}

function telaCadastro() {
  formConta({
    titulo: "Criar conta",
    sub: "Escolha um nome de usuário e uma senha. Seus recordes e sua lista de erros ficam salvos na sua conta.",
    campos: [campoNome(), campoSenha("Senha (mínimo 6 caracteres)", "new-password"),
      campoSenha("Repita a senha", "new-password")],
    rotuloBotao: "Criar conta e jogar",
    enviar: {
      validar: ([nome, senha, repetida]) => {
        if (!nome.trim()) return "Escolha um nome de usuário.";
        if (senha.length < 6) return "A senha precisa ter pelo menos 6 caracteres.";
        if (senha !== repetida) return "As duas senhas não são iguais.";
        return null;
      },
      acao: ([nome, senha]) => cadastrar(nome.trim(), senha),
    },
    outra: { texto: "Já tem conta?", link: "Entrar", acao: telaEntrar },
  });
}

async function sairDaConta() {
  if (!confirm("Sair da sua conta neste aparelho?")) return;
  await sair();
  telaEntrar();
}

function erroServidor(e) {
  const main = tela({ titulo: "Jogo da Residência" });
  main.append(h("div", { class: "feedback erro" },
    h("div", { class: "fb-titulo" }, "Não consegui falar com o servidor do jogo."),
    h("p", {}, "Verifique sua internet e recarregue a página. No computador, abra o jogo pelo JOGAR.bat."),
    h("p", { class: "fonte" }, String(e.message || e))));
}

// ------------------------------------------------------------ início

async function iniciar() {
  try {
    await carregarTemas();
  } catch (e) {
    const main = tela({ titulo: "Jogo da Residência" });
    main.append(h("div", { class: "feedback erro" },
      h("div", { class: "fb-titulo" }, "Não consegui carregar os temas."),
      h("p", {}, "Abra o jogo pelo JOGAR.bat (ele liga o servidor local). Abrir o index.html direto não funciona."),
      h("p", { class: "fonte" }, String(e))));
    return;
  }
  if (!temasGerais().length) {
    const main = tela({ titulo: "Jogo da Residência" });
    main.append(h("p", { class: "vazio" }, "Nenhum tema encontrado na pasta temas/."));
    return;
  }
  try {
    if (await retomarSessao()) {
      const extra = PAGINAS_EXTRAS.find((c) => c.hash === location.hash);
      return extra ? menuColecao(extra) : menuTemas();
    }
  } catch (e) {
    return erroServidor(e);
  }
  telaEntrar();
}

iniciar();
