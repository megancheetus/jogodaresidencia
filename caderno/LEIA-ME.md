# Caderno de erros

Assuntos que vieram do caderno de erros (questões erradas). Aparecem na página
"Caderno de erros" do jogo, separada da página inicial dos temas gerais.

- Um arquivo por assunto em `caderno/<área>/<arquivo>.json`, com o mesmo formato
  dos temas (ver `temas/ginecologia_obstetricia/vitalidade_fetal_ciur.json`).
- Áreas iguais às de `temas/areas.json`.
- O progresso destes arquivos é salvo com o prefixo `caderno/`, então o nome do
  arquivo só precisa ser único dentro do caderno. Depois de publicado, não renomear.
- `caderno/index.json` é gerado na Vercel. Não criar à mão.
