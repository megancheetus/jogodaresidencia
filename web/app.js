// Menus e carregamento dos temas. Os jogos ficam em ./modos/
import { h, tela, escolha, novaSessao, lerRecorde, estrelas, pendentes, icone } from "./nucleo.js";
import { listarUsuarios, criarUsuario, entrar, importar, usuarioAtual, ultimoUsuario } from "./dados.js";
import resumo from "./modos/resumo.js";
import classificar from "./modos/classificar.js";
import quiz from "./modos/quiz.js";
import sobrevivencia from "./modos/sobrevivencia.js";
import treino from "./modos/treino.js";

// Para criar um jogo novo: crie um arquivo em modos/ e adicione aqui.
const MODOS = [resumo, classificar, quiz, sobrevivencia];

const TECLAS = "123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
let temas = [];
let areas = []; // [{pasta, nome, icone, temas}] — cada pasta de temas/ é uma grande área
let avisos = [];
let migrado = true; // o progresso antigo (navegador/terminal) já foi para algum usuário?
let avisoMigracao = null;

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

const RESERVADOS = ["index.json", "areas.json"];

/**
 * Lista os temas: "area/arquivo.json" para os que estão numa pasta de área,
 * "arquivo.json" para os soltos em temas/. Usa temas/index.json se existir.
 */
async function listarTemas() {
  try {
    const lista = await buscar("../temas/index.json");
    if (Array.isArray(lista)) return lista;
  } catch { /* sem índice: lê a listagem das pastas */ }
  const raiz = await listarPasta("../temas/");
  const soltos = raiz.filter((n) => n.endsWith(".json") && !RESERVADOS.includes(n));
  const pastas = raiz.filter((n) => n.endsWith("/"));
  const porPasta = await Promise.all(pastas.map(async (p) =>
    (await listarPasta(`../temas/${encodeURIComponent(p.slice(0, -1))}/`))
      .filter((n) => n.endsWith(".json"))
      .map((n) => `${p}${n}`)));
  return [...soltos, ...porPasta.flat()].sort();
}

/** Grandes áreas na ordem de temas/areas.json; pastas fora da lista entram no fim. */
async function carregarAreas(arquivos) {
  let definidas = [];
  try {
    definidas = (await buscar("../temas/areas.json")) || [];
  } catch (e) {
    avisos.push(`Erro no arquivo areas.json: ${e.message}`);
  }
  const lista = definidas.map((a) => ({ pasta: a.pasta, nome: a.nome, icone: a.icone || "camadas" }));
  for (const arq of arquivos) {
    const pasta = arq.includes("/") ? arq.split("/")[0] : "";
    if (lista.some((a) => a.pasta === pasta)) continue;
    const nome = pasta ? pasta.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Outros temas";
    lista.push({ pasta, nome, icone: "camadas" });
  }
  return lista;
}

function montarTema(arquivo, t) {
  // A chave do progresso usa só o nome do arquivo (sem a pasta da área):
  // mover um tema de área não apaga recordes nem a lista de erros.
  const stem = arquivo.split("/").pop().replace(/\.json$/, "");
  const blocos = t.blocos?.length ? t.blocos : [t];
  const curto = t.titulo.split(" - ")[0];
  blocos.forEach((b, i) => {
    b._chave = `${stem}:${i}`;
    // "★ Assunto (caiu 3x SES-PE)" → nome limpo + selo "Caiu 3x"
    const caiu = b.titulo.match(/\s*\(caiu (\d+)x[^)]*\)\s*$/i);
    b.caiu = caiu ? Number(caiu[1]) : b.titulo.trim().startsWith("★") ? 1 : 0;
    b.titulo = b.titulo.replace(/^\s*★\s*/, "").replace(/\s*\(caiu \d+x[^)]*\)\s*$/i, "");
    b.nomeCurto = b.titulo;
    if (blocos.length > 1) b.titulo = `${curto} › ${b.titulo}`;
    b.categorias ??= {};
    b.itens ??= [];
    b.quiz ??= [];
    for (const o of [...b.itens, ...b.quiz]) o._bloco = b._chave;
  });
  return { titulo: t.titulo, curto, blocos, stem, pasta: arquivo.includes("/") ? arquivo.split("/")[0] : "" };
}

async function carregarTemas() {
  avisos = [];
  const arquivos = await listarTemas();
  const lidos = await Promise.all(arquivos.map(async (arq) => {
    try {
      const url = arq.split("/").map(encodeURIComponent).join("/");
      return montarTema(arq, await buscar(`../temas/${url}`));
    } catch (e) {
      avisos.push(`Erro no arquivo ${arq}: ${e.message}`);
      return null;
    }
  }));
  temas = lidos.filter(Boolean);
  // dois arquivos com o mesmo nome em áreas diferentes dividiriam o mesmo progresso
  const vistos = new Map();
  for (const t of temas) {
    if (vistos.has(t.stem))
      avisos.push(`Há dois temas chamados "${t.stem}.json" (${vistos.get(t.stem) || "temas/"} e ${t.pasta || "temas/"}). Renomeie um deles: eles dividem o mesmo progresso.`);
    else vistos.set(t.stem, t.pasta);
  }
  areas = (await carregarAreas(arquivos)).map((a) => ({ ...a, temas: temas.filter((t) => t.pasta === a.pasta) }));
  for (const t of temas) t.area = areas.find((a) => a.pasta === t.pasta);
}

/** Lê um JSON local; devolve null se não existir. */
async function talvez(url) {
  try {
    return await buscar(url);
  } catch {
    return null;
  }
}

/**
 * Na primeira entrada depois da atualização, leva para o usuário o progresso
 * antigo: o que estava salvo no navegador e o do jogo de terminal.
 */
async function migrarProgressoAntigo() {
  const lerLocal = (k) => {
    try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; }
  };
  const recordes = {};
  for (const fonte of [await talvez("../recordes.json"), lerLocal("jr:recordes")]) {
    for (const [k, v] of Object.entries(fonte || {})) {
      const a = typeof recordes[k] === "number" ? { pontos: recordes[k] } : recordes[k];
      const b = typeof v === "number" ? { pontos: v } : v;
      if (!a) { recordes[k] = b; continue; }
      const m = { pontos: Math.max(a.pontos, b.pontos) };
      if (a.pct != null || b.pct != null) m.pct = Math.max(a.pct ?? 0, b.pct ?? 0);
      recordes[k] = m;
    }
  }
  // a lista do navegador é mais recente que a do terminal: ela tem prioridade
  const erros = { ...(await talvez("../erros.json")), ...lerLocal("jr:erros") };
  const r = await importar({ recordes, erros }, true);
  migrado = true;
  if (r.recordes || r.erros)
    avisoMigracao = `Seu progresso anterior foi trazido para este usuário: ${r.recordes} recorde${r.recordes === 1 ? "" : "s"} e ${r.erros} ${r.erros === 1 ? "item" : "itens"} na lista de erros.`;
}

// ------------------------------------------------------------ menus

/**
 * itens: [{nome, desc, meta, classe, acao}]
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
    lista.append(el);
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

function menuTemas() {
  const rodape = h("footer", { class: "rodape" },
    ...avisos.map((a) => h("p", { class: "aviso entrou" }, a)),
    h("p", { class: "atalhos" }, icone("teclado"), "Números e letras escolhem · Enter continua · Esc volta"));
  if (avisoMigracao) {
    rodape.prepend(h("p", { class: "aviso dominado" }, avisoMigracao));
    avisoMigracao = null;
  }
  menu({
    rotulo: "Painel de estudos",
    titulo: `Olá, ${usuarioAtual().nome.split(" ")[0]}`,
    sub: "Escolha uma grande área ou retome o que precisa de revisão.",
    voltar: telaUsuarios,
    rotuloVoltar: "Trocar usuário",
    iconeVoltar: "sair",
    grade: true,
    tituloLista: "Grandes áreas",
    itens: areas.map((a) => {
      const nQuestoes = a.temas.reduce((s, t) => s + contarQuestoes(t), 0);
      const nErros = pendentes(a.temas.flatMap((t) => t.blocos)).length;
      return {
        nome: a.nome,
        icone: a.icone,
        desc: a.temas.length
          ? [`${a.temas.length} tema${a.temas.length > 1 ? "s" : ""} · ${nQuestoes} questões`,
             nErros ? `${nErros} erro${nErros > 1 ? "s" : ""} pendente${nErros > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")
          : "Nenhum tema ainda",
        classe: a.temas.length ? "" : "vazia",
        acao: () => menuArea(a),
      };
    }),
    rodape,
    extra: cardRevisao(),
  });
}

const contarQuestoes = (t) => t.blocos.reduce((s, b) => s + b.itens.length + b.quiz.length, 0);

function menuArea(area) {
  const voltarAqui = () => menuArea(area);
  const itens = area.temas.map((t) => ({
    nome: t.curto,
    icone: "camadas",
    desc: `${t.blocos.length} bloco${t.blocos.length > 1 ? "s" : ""} · ${contarQuestoes(t)} questões`,
    acao: () => menuTema(t),
  }));
  if (area.temas.length) itens.push(itemTreino(area.temas.flatMap((t) => t.blocos), voltarAqui, area.nome));
  menu({
    rotulo: "Grande área",
    titulo: area.nome,
    sub: area.temas.length ? "Escolha um tema" : null,
    voltar: menuTemas,
    grade: true,
    itens,
    rodape: area.temas.length ? null : h("p", { class: "vazio" },
      `Nenhum tema nesta área ainda. Coloque os arquivos .json na pasta temas/${area.pasta || ""}.`),
  });
}

// ------------------------------------------------------------ precisa de revisão

const LIMITE_FRACO = 70;  // aproveitamento abaixo disso (menos de ★★☆) pede revisão
const MAX_REVISAO = 5;    // quantos blocos aparecem no card

/** Blocos com erros pendentes ou aproveitamento baixo, do mais urgente ao menos. */
function blocosParaRevisar() {
  const lista = [];
  for (const tema of temas) {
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

function cardRevisao() {
  const todos = blocosParaRevisar();
  const lista = todos.slice(0, MAX_REVISAO);
  const card = h("section", { class: "card-revisao" },
    h("h2", {}, h("span", { class: "cr-icone" }, icone("revisar")), "Precisa de revisão"));
  if (!lista.length) {
    card.append(h("p", { class: "cr-vazio" }, temas.some((t) => t.blocos.some((b) => lerRecorde(`${b._chave}:classificar`) || lerRecorde(`${b._chave}:quiz`)))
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
    return { teclas: [tecla], el, valor: () => menuBloco(r.bloco, menuTemas) };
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
    const geral = { titulo: `${tema.curto} › Quiz geral`, _chave: `${blocos[0]._chave}:geral`, quiz: todas, itens: [], categorias: {} };
    itens.push({
      nome: "Quiz geral",
      icone: "embaralhar",
      desc: `Todas as ${todas.length} perguntas misturadas`,
      meta: metaRecorde(`${geral._chave}:quiz`),
      classe: "especial",
      acao: () => jogar(quiz, { bloco: geral, voltar: voltarAqui }),
    });
  }
  itens.push(itemTreino(blocos, voltarAqui, tema.curto));
  menu({ rotulo: tema.area.nome, titulo: tema.curto, sub: `${blocos.length} blocos · escolha por onde começar`, voltar: voltarArea, itens });
}

/** Estrelas de Classificar (C) e Quiz (Q) ao lado do nome do bloco. */
function resumoBloco(b) {
  const partes = [];
  for (const [letra, sufixo] of [["C", "classificar"], ["Q", "quiz"]]) {
    const r = lerRecorde(`${b._chave}:${sufixo}`);
    if (r?.pct != null) partes.push(h("span", { class: "rec", title: letra === "C" ? "Classificar" : "Quiz" }, letra, " ", estrelas(r.pct)));
  }
  return partes.length ? h("span", { class: "recs" }, ...partes) : null;
}

function menuBloco(bloco, voltar) {
  const voltarAqui = () => menuBloco(bloco, voltar);
  const itens = MODOS.filter((m) => m.disponivel(bloco)).map((m) => ({
    nome: m.nome,
    icone: m.icone,
    desc: m.desc,
    meta: m.id === "resumo" ? null : metaRecorde(`${bloco._chave}:${m.id}`),
    acao: () => jogar(m, { bloco, voltar: voltarAqui }),
  }));
  itens.push(itemTreino([bloco], voltarAqui, bloco.titulo));
  const tema = temas.find((t) => t.blocos.includes(bloco));
  menu({ rotulo: tema?.curto, titulo: bloco.nomeCurto, sub: "Escolha como quer estudar", voltar, itens, grade: true });
}

// ------------------------------------------------------------ usuários

async function telaUsuarios() {
  novaSessao();
  let lista;
  try {
    ({ usuarios: lista, migrado } = await listarUsuarios());
  } catch (e) {
    return erroServidor(e);
  }
  if (!lista.length) return telaNovoUsuario(false);
  const ultimo = ultimoUsuario();
  lista.sort((a, b) => (b.id === ultimo) - (a.id === ultimo)); // o último a jogar vem primeiro
  menu({
    rotulo: "Jogo da Residência",
    titulo: "Quem está estudando?",
    sub: "Cada usuário tem seus próprios recordes e lista de erros.",
    itens: [
      ...lista.map((u) => ({
        nome: u.nome,
        icone: "usuario",
        desc: u.id === ultimo ? "Último a jogar" : null,
        acao: () => entrarComo(u),
      })),
      { nome: "Novo usuário", icone: "mais", classe: "especial", acao: () => telaNovoUsuario(true) },
    ],
  });
}

function telaNovoUsuario(temVoltar) {
  novaSessao();
  const main = tela({
    titulo: temVoltar ? "Novo usuário" : "Bem-vindo ao Jogo da Residência",
    sub: temVoltar ? null : "Crie seu usuário para começar. Seus recordes e erros ficam salvos nele.",
    voltar: temVoltar ? telaUsuarios : null,
  });
  const campo = h("input", { class: "campo", maxlength: 30, placeholder: "Seu nome", autocomplete: "off", "aria-label": "Nome" });
  const erro = h("p", { class: "aviso entrou" });
  const botao = h("button", { class: "principal", type: "submit" }, "Criar e jogar");
  main.append(h("form", {
    class: "form-usuario",
    onsubmit: async (e) => {
      e.preventDefault();
      if (!campo.value.trim()) {
        erro.textContent = "Digite um nome.";
        return;
      }
      botao.disabled = true;
      try {
        await entrarComo(await criarUsuario(campo.value.trim()));
      } catch (err) {
        erro.textContent = err.message;
        botao.disabled = false;
      }
    },
  }, campo, botao, erro));
  campo.focus();
}

async function entrarComo(u) {
  novaSessao();
  try {
    await entrar(u);
    if (!migrado) await migrarProgressoAntigo();
  } catch (e) {
    return erroServidor(e);
  }
  menuTemas();
}

function erroServidor(e) {
  const main = tela({ titulo: "Jogo da Residência" });
  main.append(h("div", { class: "feedback erro" },
    h("div", { class: "fb-titulo" }, "Não consegui falar com o servidor do jogo."),
    h("p", {}, "Abra o jogo pelo JOGAR.bat e deixe a janela do servidor aberta enquanto joga."),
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
  if (!temas.length) {
    const main = tela({ titulo: "Jogo da Residência" });
    main.append(h("p", { class: "vazio" }, "Nenhum tema encontrado na pasta temas/."));
    return;
  }
  telaUsuarios();
}

iniciar();
