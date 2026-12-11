import { h, continuar, figura } from "../nucleo.js";

export default {
  id: "resumo",
  icone: "livro",
  nome: "Ver resumo",
  desc: "Estudar antes de jogar",
  disponivel: (b) => b.itens.length > 0 || (b.imagens || []).length > 0,

  async jogar(ctx) {
    const { bloco } = ctx;
    const main = ctx.tela("Resumo");
    const grade = h("div", { class: "resumo" });
    Object.entries(bloco.categorias).forEach(([k, nome], i) => {
      const itens = bloco.itens.filter((it) => it.cat === k);
      grade.append(h("section", { class: `coluna cat-${i % 6}` },
        h("h2", {}, h("kbd", {}, k), nome),
        h("ul", {}, ...itens.map((it) => h("li", {},
          it.texto,
          it.dica ? h("small", {}, it.dica) : null)))));
    });
    main.append(grade);

    // Galeria: cada imagem do bloco com a resposta e o que olhar
    // uma figura por imagem, mesmo que ela tenha várias questões; "legenda" opcional no JSON
    const vistas = new Map();
    for (const q of bloco.imagens || []) if (!vistas.has(q.imagem) || (q.legenda && !vistas.get(q.imagem).legenda)) vistas.set(q.imagem, q);
    const figs = [...vistas.values()];
    if (figs.length) {
      main.append(h("h2", { class: "galeria-titulo" }, "Imagens do bloco"),
        h("div", { class: "galeria" }, ...figs.map((q) => h("figure", { class: "galeria-item" },
          figura(q.imagem, q.legenda || q.opcoes[q.correta]),
          h("figcaption", {},
            h("b", {}, q.legenda || q.opcoes[q.correta]),
            q.explicacao ? h("small", {}, q.explicacao) : null)))));
    }
    await continuar(main, "Voltar ao menu");
    return "voltar";
  },
};
