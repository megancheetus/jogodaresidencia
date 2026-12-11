import { embaralhar, placar, perguntarQuiz, feedback, continuar, registrar, avisoLista, resultado } from "../nucleo.js";

// Identifique na imagem (sessão iconográfica): a figura do exame aparece com a pergunta.
// No JSON do tema, cada bloco pode ter:
//   "imagens": [{"imagem": "temas/<área>/imagens/<tema>/fig01.jpg", "pergunta": "...",
//                "opcoes": [...], "correta": 0, "explicacao": "...", "fonte": "...", "legenda": "..."}]
// "legenda" (opcional) é o nome da figura na galeria do resumo; sem ela, vale a resposta certa.
// O caminho da imagem parte da raiz do site. Use nomes neutros (fig01.jpg) para o arquivo não entregar a resposta.
export default {
  id: "imagens",
  icone: "imagem",
  nome: "Identifique na imagem",
  desc: "Sessão iconográfica: qual a alteração?",
  disponivel: (b) => (b.imagens || []).length > 0,

  async jogar(ctx) {
    const { bloco } = ctx;
    const rodada = embaralhar([...bloco.imagens]);
    let acertos = 0, pontos = 0;
    const erros = [];

    for (const [i, q] of rodada.entries()) {
      const main = ctx.tela("Identifique na imagem");
      placar(main, { atual: i + 1, total: rodada.length, pontos });
      const { ok, certa } = await perguntarQuiz(main, q);
      if (ok) {
        acertos++;
        pontos += 25;
      } else {
        erros.push({ texto: q.pergunta, resposta: q.opcoes[q.correta], fonte: q.fonte });
      }
      feedback(main, {
        ok,
        titulo: ok ? "Correto! +25" : `Errado. Resposta: ${certa}`,
        dica: q.explicacao,
        rotuloDica: "O que olhar na imagem",
        fonte: q.fonte,
        aviso: avisoLista(registrar(q, ok), q),
      });
      await continuar(main);
    }

    return resultado(ctx, { chave: `${bloco._chave}:imagens`, acertos, total: rodada.length, pontos, erros });
  },
};
