import { h, embaralhar, placar, escolha, feedback, continuar, registrar, avisoLista, resultado } from "../nucleo.js";

// Jogo da forca: adivinhe o termo letra por letra a partir da dica.
// No JSON do tema, cada bloco pode ter:
//   "forca": [{"palavra": "Colecistite", "dica": "Inflamação da vesícula...", "explicacao": "...", "fonte": "..."}]
// Acentos e cedilha não contam (a tecla A revela A, Á, Ã...). Espaços, hífens e números já aparecem abertos.

const CHANCES = 6;
const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** "Ação" → "ACAO": letra base, sem acento, maiúscula. */
const base = (c) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const ehLetra = (c) => LETRAS.includes(base(c)) && base(c).length === 1;

/** Boneco da forca em SVG; erros = quantas partes desenhar. */
function desenho(erros) {
  const partes = [
    '<circle cx="140" cy="62" r="16"/>',  // cabeça
    '<path d="M140 78v52"/>',             // corpo
    '<path d="M140 92l-22 20"/>',         // braço esq.
    '<path d="M140 92l22 20"/>',          // braço dir.
    '<path d="M140 130l-20 30"/>',        // perna esq.
    '<path d="M140 130l20 30"/>',         // perna dir.
  ];
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 200 190");
  svg.setAttribute("class", `fc-desenho ${erros >= CHANCES ? "perdeu" : ""}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${erros} de ${CHANCES} erros`);
  svg.innerHTML = `<g class="fc-forca"><path d="M20 180h100M50 180V12h90v34"/></g>`
    + `<g class="fc-boneco">${partes.slice(0, erros).join("")}</g>`;
  return svg;
}

/** Quadradinhos da palavra; palavras não quebram no meio. */
function quadros(palavra, abertas, revelarTudo = false) {
  return h("div", { class: "fc-palavra", "aria-label": "Palavra" },
    palavra.split(" ").map((p) => h("span", { class: "fc-termo" },
      [...p].map((c) => {
        if (!ehLetra(c)) return h("span", { class: "fc-letra simbolo" }, c);
        const aberta = abertas.has(base(c));
        return h("span", { class: `fc-letra ${aberta ? "aberta" : revelarTudo ? "faltou" : ""}` },
          aberta || revelarTudo ? c.toUpperCase() : "");
      }))));
}

/**
 * Joga uma palavra. novaTela() monta a tela (com placar etc.) e devolve a área de conteúdo;
 * a cada letra só o jogo é redesenhado. Devolve {ok, errosAqui, main} com a palavra revelada.
 */
export async function jogarPalavra(novaTela, item) {
  const precisa = new Set([...item.palavra].filter(ehLetra).map(base));
  const abertas = new Set();
  const tentadas = new Set();
  let errosAqui = 0;
  const painel = (revelar) => h("div", { class: "fc-jogo" },
    desenho(errosAqui),
    h("div", { class: "fc-lado" },
      h("p", { class: "fc-dica" }, h("b", {}, "Dica: "), item.dica),
      quadros(item.palavra, abertas, revelar),
      revelar ? null : h("p", { class: "fc-chances" }, `${CHANCES - errosAqui} chance${CHANCES - errosAqui === 1 ? "" : "s"}`)));

  const main = novaTela();
  const area = h("div", { class: "fc-area" });
  main.append(area);

  while (errosAqui < CHANCES && [...precisa].some((l) => !abertas.has(l))) {
    const botoes = [...LETRAS].map((l) => {
      const usada = tentadas.has(l);
      return h("button", {
        class: `fc-tecla ${usada ? (precisa.has(l) ? "certa" : "errada") : ""}`,
        disabled: usada, "aria-label": `Letra ${l}`,
      }, l);
    });
    area.replaceChildren(painel(false), h("div", { class: "fc-teclado" }, ...botoes));
    const letra = await escolha([...LETRAS].map((l, k) => ({ teclas: [l], el: botoes[k], valor: l }))
      .filter((o) => !tentadas.has(o.valor)));
    tentadas.add(letra);
    if (precisa.has(letra)) abertas.add(letra);
    else errosAqui++;
  }

  area.replaceChildren(painel(true));
  return { ok: errosAqui < CHANCES, errosAqui, main };
}

export default {
  id: "forca",
  icone: "forca",
  nome: "Jogo da forca",
  desc: `Adivinhe o termo pela dica · ${CHANCES} chances`,
  disponivel: (b) => b.forca.length > 0,

  async jogar(ctx) {
    const { bloco } = ctx;
    const rodada = embaralhar([...bloco.forca]);
    let acertos = 0, pontos = 0;
    const erros = [];

    for (const [i, item] of rodada.entries()) {
      const novaTela = () => {
        const m = ctx.tela("Forca");
        placar(m, { atual: i + 1, total: rodada.length, pontos });
        return m;
      };
      const { ok, errosAqui, main } = await jogarPalavra(novaTela, item);
      const ganho = ok ? 10 + 5 * (CHANCES - errosAqui) : 0;
      if (ok) acertos++;
      else erros.push({ texto: item.dica, resposta: item.palavra, fonte: item.fonte });
      pontos += ganho;
      feedback(main, {
        ok,
        titulo: ok
          ? `${errosAqui ? "Acertou" : "Perfeito, sem erros"}! +${ganho}`
          : `Enforcado! A resposta era ${item.palavra}`,
        dica: item.explicacao,
        rotuloDica: "Explicação",
        fonte: item.fonte,
        aviso: avisoLista(registrar(item, ok), item),
      });
      await continuar(main);
    }

    return resultado(ctx, { chave: `${bloco._chave}:forca`, acertos, total: rodada.length, pontos, erros });
  },
};
