import { embaralhar, placar, perguntarQuiz, feedback, continuar, registrar, avisoLista, resultado } from "../nucleo.js";

export default {
  id: "quiz",
  icone: "quiz",
  nome: "Quiz de múltipla escolha",
  desc: "Opções embaralhadas a cada rodada",
  disponivel: (b) => b.quiz.length > 0,

  async jogar(ctx) {
    const { bloco } = ctx;
    const perguntas = embaralhar([...bloco.quiz]);
    let acertos = 0, pontos = 0;
    const erros = [];

    for (const [i, q] of perguntas.entries()) {
      const main = ctx.tela("Quiz");
      placar(main, { atual: i + 1, total: perguntas.length, pontos });
      const { ok, certa } = await perguntarQuiz(main, q);
      if (ok) {
        acertos++;
        pontos += 20;
      } else {
        erros.push({ texto: q.pergunta, resposta: q.opcoes[q.correta], fonte: q.fonte });
      }
      feedback(main, {
        ok,
        titulo: ok ? "Correto! +20" : `Errado. Resposta: ${certa}`,
        dica: q.explicacao,
        rotuloDica: "Explicação",
        fonte: q.fonte,
        aviso: avisoLista(registrar(q, ok), q),
      });
      await continuar(main);
    }

    return resultado(ctx, { chave: `${bloco._chave}:quiz`, acertos, total: perguntas.length, pontos, erros });
  },
};
