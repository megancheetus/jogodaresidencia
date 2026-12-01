import { placar, perguntarItem, feedback, continuar, esperar, registrar, avisoLista, resultado } from "../nucleo.js";

const VIDAS = 3;

export default {
  id: "sobrevivencia",
  icone: "coracao",
  nome: "Sobrevivência",
  desc: `${VIDAS} vidas, até errar`,
  disponivel: (b) => b.itens.length > 0,

  async jogar(ctx) {
    const { bloco } = ctx;
    const cats = bloco.categorias;
    let vidas = VIDAS, pontos = 0, rodadas = 0;
    const erros = [];

    while (vidas > 0) {
      rodadas++;
      const item = bloco.itens[Math.floor(Math.random() * bloco.itens.length)];
      const main = ctx.tela("Sobrevivência");
      placar(main, { pontos, vidas, vidasMax: VIDAS });
      const { ok } = await perguntarItem(main, cats, item);
      const aviso = avisoLista(registrar(item, ok), item);
      if (ok) {
        pontos += 10;
        feedback(main, { ok, titulo: "Correto! +10", aviso });
        await esperar(aviso ? 1200 : 600);
      } else {
        vidas--;
        erros.push({ texto: item.texto, resposta: cats[item.cat], fonte: item.fonte });
        feedback(main, { ok, titulo: `Errado. A resposta é ${cats[item.cat]}`, dica: item.dica, fonte: item.fonte, aviso });
        await continuar(main);
      }
    }

    return resultado(ctx, {
      titulo: "Game over",
      chave: `${bloco._chave}:sobrevivencia`,
      acertos: rodadas - erros.length,
      total: rodadas,
      pontos,
      erros,
      pctConta: false,
    });
  },
};
