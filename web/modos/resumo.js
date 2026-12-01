import { h, continuar } from "../nucleo.js";

export default {
  id: "resumo",
  icone: "livro",
  nome: "Ver resumo",
  desc: "Estudar antes de jogar",
  disponivel: (b) => b.itens.length > 0,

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
    await continuar(main, "Voltar ao menu");
    return "voltar";
  },
};
