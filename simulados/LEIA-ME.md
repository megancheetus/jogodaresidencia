# Correção de simulados

Questões erradas de cada simulado. Aparecem na página "Correção de simulados"
do jogo (`/web/#simulados`), separada da página inicial e do caderno de erros.

- Um arquivo por simulado e por área em `simulados/<área>/<arquivo>.json`, com o
  mesmo formato dos temas (ver `temas/ginecologia_obstetricia/vitalidade_fetal_ciur.json`).
  Ex.: `simulados/pediatria/autoral_novembro_pediatria.json`.
- Título: `Simulado <nome> - <Área> (correção)`. Na lista da área aparece só a
  parte antes do " - ".
- Um ou mais blocos por questão errada, com o título começando pelo número da
  questão: `Q63 · Bradicardia com pulso no lactente (PALS)`.
- Áreas iguais às de `temas/areas.json`.
- O progresso destes arquivos é salvo com o prefixo `simulados/`, então o nome do
  arquivo só precisa ser único dentro de `simulados/`. Depois de publicado, não renomear.
- `simulados/index.json` é gerado na Vercel. Não criar à mão.
