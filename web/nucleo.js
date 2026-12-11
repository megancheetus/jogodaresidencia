// Peças compartilhadas por todos os modos de jogo:
// montar telas, teclado, perguntas, recordes e lista de erros.

import { recordes, erros, gravarRecorde, gravarErro, usuarioAtual } from "./dados.js";
import { icone } from "./icones.js";
export { icone };

export const ACERTOS_PARA_SAIR = 2; // acertos seguidos para um item sair da lista de erros

// ------------------------------------------------------------ utilidades

/** Cria um elemento: h("div", {class: "x", onclick: fn}, "texto", outroEl) */
export function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const f of filhos.flat()) {
    if (f == null || f === false) continue;
    el.append(f instanceof Node ? f : String(f));
  }
  return el;
}

export function embaralhar(lista) {
  for (let i = lista.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [lista[i], lista[j]] = [lista[j], lista[i]];
  }
  return lista;
}

// ------------------------------------------------------------ teclado e telas

let aoTeclar = null; // quem está esperando uma tecla agora
let aoEsc = null;    // o que o ESC faz na tela atual
let sessao = 0;      // muda quando o jogador sai pro menu: cancela o jogo em andamento

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === "Escape" && aoEsc) {
    e.preventDefault();
    aoEsc();
    return;
  }
  if (aoTeclar) aoTeclar(e);
});

export function novaSessao() {
  sessao++;
  aoTeclar = null;
}

/** Pausa; se o jogador sair pro menu nesse meio-tempo, o jogo não continua. */
export function esperar(ms) {
  const s = sessao;
  return new Promise((ok) => setTimeout(() => s === sessao && ok(), ms));
}

/** Espera um clique ou tecla. opcoes: [{teclas: ["A"], el: botão, valor}] */
export function escolha(opcoes) {
  return new Promise((ok) => {
    let feito = false;
    const fim = (valor) => {
      if (feito) return;
      feito = true;
      aoTeclar = null;
      document.activeElement?.blur?.();
      ok(valor);
    };
    for (const o of opcoes) o.el.addEventListener("click", () => fim(o.valor));
    aoTeclar = (e) => {
      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      const o = opcoes.find((o) => o.teclas.includes(k));
      if (!o) return;
      e.preventDefault();
      o.el.classList.add("apertado");
      setTimeout(() => o.el.classList.remove("apertado"), 120);
      fim(o.valor);
    };
  });
}

/** Limpa a página e monta cabeçalho + área de conteúdo. Devolve a área. */
export function tela({ titulo, sub, voltar, rotuloVoltar = "Voltar", iconeVoltar = "voltar", rotulo }) {
  aoEsc = voltar || null;
  const botao = voltar
    ? h("button", { class: "voltar", onclick: voltar, title: "Esc" }, icone(iconeVoltar), rotuloVoltar)
    : null;
  const u = usuarioAtual();
  const main = h("main", { class: "conteudo" });
  document.getElementById("app").replaceChildren(
    h("div", { class: "barra-app" },
      h("div", { class: "barra-app-in" },
        h("div", { class: "marca" },
          h("span", { class: "marca-logo" }, icone("logo")),
          h("span", { class: "marca-nome" }, "Jogo da Residência")),
        u ? h("div", { class: "chip-usuario", title: "Usuário atual" },
          h("span", { class: "avatar" }, u.nome.trim()[0].toUpperCase()), u.nome) : null)),
    h("div", { class: "pagina" },
      h("header", { class: "topo" },
        h("div", { class: "titulos" },
          rotulo ? h("p", { class: "rotulo" }, rotulo) : null,
          h("h1", {}, titulo),
          sub ? h("p", { class: "sub" }, sub) : null),
        botao),
      main));
  window.scrollTo(0, 0);
  return main;
}

// ------------------------------------------------------------ progresso (recordes e erros)

/** Recorde como {pontos, pct}. Aceita o formato antigo do jogo de terminal (só o número). */
function normalizar(v) {
  if (v == null) return null;
  return typeof v === "number" ? { pontos: v } : v;
}

export function lerRecorde(chave) {
  return normalizar(recordes()[chave]);
}

export function salvarRecorde(chave, pontos, pct) {
  const atual = lerRecorde(chave) || { pontos: 0 };
  const melhor = { pontos: Math.max(pontos, atual.pontos) };
  if (pct != null || atual.pct != null) melhor.pct = Math.max(pct ?? 0, atual.pct ?? 0);
  if (melhor.pontos !== atual.pontos || melhor.pct !== atual.pct) gravarRecorde(chave, melhor);
  return { novo: pontos > atual.pontos, recorde: melhor.pontos };
}

export function estrelas(pct, extra = "") {
  const n = pct === 100 ? 3 : pct >= 70 ? 2 : pct >= 40 ? 1 : 0;
  return h("span", { class: `estrelas ${extra}`, title: `Melhor aproveitamento: ${pct}%` },
    [0, 1, 2].map((i) => icone("estrela", { cheio: true, classe: i < n ? "" : "vazia" })));
}

/** Identificador fixo de um item ou pergunta (igual ao do jogo de terminal). */
export function idObj(obj) {
  // questões de imagem repetem o enunciado ("Qual o diagnóstico?"): a imagem entra no id
  if (obj._tipo === "imagem") return `${obj._bloco}|i|${obj.imagem}|${obj.pergunta}`;
  if ("pergunta" in obj) return `${obj._bloco}|q|${obj.pergunta}`;
  if ("palavra" in obj) return `${obj._bloco}|f|${obj.palavra}`;
  return `${obj._bloco}|c|${obj.texto}`;
}

/** Atualiza a lista de erros. Devolve 'entrou', 'progresso', 'dominado' ou null. */
export function registrar(obj, acertou) {
  const k = idObj(obj);
  const atual = erros()[k];
  if (!acertou) {
    gravarErro(k, 0);
    return atual == null ? "entrou" : null;
  }
  if (atual == null) return null;
  if (atual + 1 >= ACERTOS_PARA_SAIR) {
    gravarErro(k, null);
    return "dominado";
  }
  gravarErro(k, atual + 1);
  return "progresso";
}

export function avisoLista(status, obj) {
  if (status === "dominado") return { tipo: "dominado", texto: "Saiu da sua lista de erros!" };
  if (status === "entrou") return { tipo: "entrou", texto: "Foi para a sua lista “Treinar meus erros”." };
  if (status === "progresso") {
    const n = erros()[idObj(obj)] ?? 0;
    return { tipo: "progresso", texto: `Lista de erros: ${n}/${ACERTOS_PARA_SAIR} acertos seguidos para sair.` };
  }
  return null;
}

/** Itens e perguntas desses blocos que estão na lista de erros: [{bloco, obj}] */
export function pendentes(blocos) {
  const err = erros();
  return blocos.flatMap((b) =>
    [...b.itens, ...b.quiz, ...(b.forca || []), ...(b.imagens || [])].filter((o) => idObj(o) in err).map((obj) => ({ bloco: b, obj })));
}

// ------------------------------------------------------------ peças de jogo

/** Linha com pontos/combo/vidas e barra de progresso. */
export function placar(main, { atual, total, pontos, combo, vidas, vidasMax = 3 }) {
  const partes = [];
  if (vidas != null)
    partes.push(h("span", { class: "vidas", title: `${vidas} vida${vidas === 1 ? "" : "s"}` },
      Array.from({ length: vidasMax }, (_, i) => icone("coracao", { cheio: true, classe: i < vidas ? "" : "vazia" }))));
  if (pontos != null) partes.push(h("span", {}, "Pontos ", h("b", {}, pontos)));
  if (combo > 1) partes.push(h("span", { class: "combo" }, icone("chama"), `Combo x${combo}`));
  if (total) partes.push(h("span", { class: "contagem" }, `${atual}/${total}`));
  main.append(h("div", { class: "placar" }, ...partes));
  if (total)
    main.append(h("div", { class: "barra" }, h("div", { style: `width:${(100 * (atual - 1)) / total}%` })));
}

/** Pergunta de classificação. Devolve {ok, segundos}. */
export async function perguntarItem(main, cats, item) {
  const chaves = Object.keys(cats);
  main.append(h("div", { class: "cartao-item" }, item.texto));
  const botoes = chaves.map((k, i) =>
    h("button", { class: `opcao cat-${i % 6}` }, h("kbd", {}, k), h("span", {}, cats[k])));
  main.append(h("div", { class: "opcoes" }, ...botoes));
  const t0 = performance.now();
  const resp = await escolha(chaves.map((k, i) => ({ teclas: [k.toUpperCase()], el: botoes[i], valor: k })));
  marcar(botoes, chaves, resp, item.cat);
  return { ok: resp === item.cat, segundos: (performance.now() - t0) / 1000 };
}

/**
 * Pergunta de múltipla escolha (opções embaralhadas). Devolve {ok, certa}.
 * Campos opcionais: "imagem" (caminho a partir da raiz do site, ex. "caderno/imagens/x.jpg")
 * e "manter_ordem": true (não embaralha, útil quando as opções são números da figura).
 */
export async function perguntarQuiz(main, q) {
  main.append(h("div", { class: "cartao-item pergunta" }, q.pergunta));
  if (q.imagem) main.append(figura(q.imagem));
  const ordem = q.opcoes.map((_, i) => i);
  if (!q.manter_ordem) embaralhar(ordem);
  const letras = "ABCDEF";
  const botoes = ordem.map((idx, i) =>
    h("button", { class: "opcao" }, h("kbd", {}, letras[i]), h("span", {}, q.opcoes[idx])));
  main.append(h("div", { class: "opcoes lista" }, ...botoes));
  const resp = await escolha(ordem.map((idx, i) => ({ teclas: [letras[i], String(i + 1)], el: botoes[i], valor: idx })));
  marcar(botoes, ordem, resp, q.correta);
  const pos = ordem.indexOf(q.correta);
  return { ok: resp === q.correta, certa: `${letras[pos]}) ${q.opcoes[q.correta]}` };
}

/** Imagem de questão: um clique (ou Enter no botão) abre em tela cheia. */
export function figura(caminho, alt = "Figura da questão") {
  const img = h("img", { class: "quiz-imagem", src: `../${caminho}`, alt, loading: "lazy" });
  return h("button", {
    class: "figura", type: "button", title: "Clique para ampliar",
    onclick: (e) => { e.preventDefault(); ampliar(caminho, alt); },
  }, img, h("span", { class: "figura-zoom" }, icone("lupa"), "Ampliar"));
}

/** Imagem em tela cheia; fecha com clique ou Esc sem sair do jogo. */
function ampliar(caminho, alt) {
  const fechar = () => {
    document.removeEventListener("keydown", tecla, true);
    caixa.remove();
  };
  const tecla = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === "Escape" || e.key === "Enter" || e.key === " ") fechar();
  };
  const caixa = h("div", { class: "figura-cheia", role: "dialog", "aria-label": "Imagem ampliada", onclick: fechar },
    h("img", { src: `../${caminho}`, alt }),
    h("p", {}, "Clique ou aperte Esc para fechar"));
  document.addEventListener("keydown", tecla, true);
  document.body.append(caixa);
}

function marcar(botoes, valores, resp, certa) {
  botoes.forEach((b, i) => {
    b.disabled = true;
    if (valores[i] === certa) b.classList.add("certa");
    else if (valores[i] === resp) b.classList.add("errada");
  });
}

export function feedback(main, { ok, titulo, dica, rotuloDica = "Dica", fonte, aviso }) {
  const caixa = h("div", { class: `feedback ${ok ? "ok" : "erro"}` },
    h("div", { class: "fb-titulo" }, icone(ok ? "certo" : "errado"), h("span", {}, titulo)),
    dica ? h("p", { class: "dica" }, icone("lampada"), h("span", {}, h("b", {}, `${rotuloDica}: `), dica)) : null,
    fonte ? h("p", { class: "fonte" }, icone("fonte"), h("span", {}, fonte)) : null,
    aviso ? h("p", { class: `aviso ${aviso.tipo}` }, aviso.texto) : null);
  main.append(caixa);
  return caixa;
}

export function continuar(main, rotulo = "Continuar") {
  const b = h("button", { class: "principal continuar" }, rotulo, h("kbd", {}, "Enter"));
  main.append(b);
  b.scrollIntoView({ block: "nearest", behavior: "smooth" });
  return escolha([{ teclas: ["Enter", " "], el: b, valor: true }]);
}

/** Tela de fim de jogo. Devolve 'denovo' ou 'voltar'. */
export function resultado(ctx, { titulo = "Resultado", chave, acertos, total, pontos, erros, pctConta = true }) {
  const pct = total ? Math.floor((100 * acertos) / total) : 0;
  const { novo, recorde } = salvarRecorde(chave, pontos, pctConta ? pct : null);
  const main = ctx.tela(titulo);
  const msg = pct === 100 ? "Perfeito! Você domina esse assunto."
    : pct >= 70 ? "Muito bem! Revise os erros abaixo."
    : "Bora revisar e jogar de novo!";
  const numero = (rotulo, valor) => h("div", { class: "numero" }, h("b", {}, valor), h("span", {}, rotulo));
  main.append(h("section", { class: "resultado" },
    novo ? h("div", { class: "novo-recorde" }, icone("trofeu"), "Novo recorde") : null,
    pctConta ? estrelas(pct, "grande") : null,
    h("div", { class: "numeros" },
      numero("acertos", `${acertos}/${total}`),
      numero("aproveitamento", `${pct}%`),
      numero("pontos", pontos),
      numero("recorde", recorde)),
    h("p", { class: "msg" }, msg)));
  if (erros.length) {
    main.append(h("section", { class: "revisar" },
      h("h2", {}, "Para revisar"),
      h("ul", {}, ...erros.map((e) => h("li", {},
        h("div", { class: "r-texto" }, e.texto),
        h("div", { class: "r-resp" }, "→ ", e.resposta),
        e.fonte ? h("div", { class: "fonte" }, icone("fonte"), h("span", {}, e.fonte)) : null))),
      h("p", { class: "sub" }, "Esses itens estão no modo “Treinar meus erros”.")));
  }
  const denovo = h("button", { class: "principal" }, "Jogar de novo", h("kbd", {}, "Enter"));
  const voltar = h("button", {}, "Voltar ao menu", h("kbd", {}, "Esc"));
  main.append(h("div", { class: "acoes" }, denovo, voltar));
  return escolha([
    { teclas: ["Enter", " "], el: denovo, valor: "denovo" },
    { teclas: [], el: voltar, valor: "voltar" },
  ]);
}
