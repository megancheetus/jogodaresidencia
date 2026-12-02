import { h, embaralhar, placar, perguntarItem, perguntarQuiz, feedback, continuar, registrar, avisoLista, pendentes, ACERTOS_PARA_SAIR } from "../nucleo.js";
import { jogarPalavra } from "./forca.js";

// Repassa só o que você errou. Cada item sai da lista após acertar algumas vezes seguidas.
// Diferente dos outros modos, recebe vários blocos (ctx.blocos): pode ser um bloco ou o tema inteiro.
export default {
  id: "treino",
  icone: "alvo",
  nome: "Treinar meus erros",

  async jogar(ctx) {
    const lista = embaralhar(pendentes(ctx.blocos));
    if (!lista.length) {
      const main = ctx.tela("Treinar meus erros");
      main.append(h("p", { class: "vazio" }, "Nenhum erro pendente aqui."));
      await continuar(main, "Voltar ao menu");
      return "voltar";
    }

    let acertos = 0, dominados = 0;
    for (const [i, { bloco, obj }] of lista.entries()) {
      const novaTela = () => {
        const m = ctx.tela("Treinar meus erros");
        placar(m, { atual: i + 1, total: lista.length });
        if (ctx.blocos.length > 1) m.append(h("p", { class: "origem" }, bloco.nomeCurto));
        return m;
      };
      let main = novaTela();

      let ok, certa, dica, rotuloDica;
      if ("palavra" in obj) {
        ({ ok, main } = await jogarPalavra(novaTela, obj));
        certa = obj.palavra;
        dica = obj.explicacao;
        rotuloDica = "Explicação";
      } else if ("pergunta" in obj) {
        ({ ok, certa } = await perguntarQuiz(main, obj));
        dica = obj.explicacao;
        rotuloDica = "Explicação";
      } else {
        ({ ok } = await perguntarItem(main, bloco.categorias, obj));
        certa = bloco.categorias[obj.cat];
        dica = obj.dica;
        rotuloDica = "Dica";
      }
      if (ok) acertos++;
      const status = registrar(obj, ok);
      if (status === "dominado") dominados++;
      feedback(main, {
        ok,
        titulo: ok ? "Correto!" : `Errado. Resposta: ${certa}`,
        dica, rotuloDica, fonte: obj.fonte,
        aviso: avisoLista(status, obj),
      });
      await continuar(main);
    }

    const main = ctx.tela("Treino concluído");
    const restam = pendentes(ctx.blocos).length;
    const numero = (rotulo, valor) => h("div", { class: "numero" }, h("b", {}, valor), h("span", {}, rotulo));
    main.append(h("section", { class: "resultado" },
      h("div", { class: "numeros" },
        numero("acertos", `${acertos}/${lista.length}`),
        numero("saíram da lista", dominados),
        numero("ainda na lista", restam)),
      h("p", { class: "msg" }, restam
        ? `Cada item sai depois de ${ACERTOS_PARA_SAIR} acertos seguidos. Volte amanhã para treinar de novo!`
        : "Lista zerada. Nenhum erro pendente!")));
    await continuar(main, "Voltar ao menu");
    return "voltar";
  },
};
