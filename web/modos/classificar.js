import { embaralhar, placar, perguntarItem, feedback, continuar, registrar, avisoLista, resultado } from "../nucleo.js";

export default {
  id: "classificar",
  icone: "grade",
  nome: "Classificar características",
  desc: "Rodada completa com todos os itens",
  disponivel: (b) => b.itens.length > 0,

  async jogar(ctx) {
    const { bloco } = ctx;
    const cats = bloco.categorias;
    const itens = embaralhar([...bloco.itens]);
    let acertos = 0, pontos = 0, combo = 0;
    const erros = [];

    for (const [i, item] of itens.entries()) {
      const main = ctx.tela("Classificar");
      placar(main, { atual: i + 1, total: itens.length, pontos, combo });
      const { ok, segundos } = await perguntarItem(main, cats, item);
      let titulo;
      if (ok) {
        combo++;
        const bonus = segundos < 4 ? 5 : 0;
        const ganho = 10 + bonus + 2 * (combo - 1);
        pontos += ganho;
        acertos++;
        titulo = `Correto! +${ganho}${bonus ? " · bônus de rapidez" : ""}`;
      } else {
        combo = 0;
        titulo = `Errado. A resposta é ${cats[item.cat]}`;
        erros.push({ texto: item.texto, resposta: cats[item.cat], fonte: item.fonte });
      }
      feedback(main, { ok, titulo, dica: item.dica, fonte: item.fonte, aviso: avisoLista(registrar(item, ok), item) });
      await continuar(main);
    }

    return resultado(ctx, { chave: `${bloco._chave}:classificar`, acertos, total: itens.length, pontos, erros });
  },
};
