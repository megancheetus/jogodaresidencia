"""Copia usuários e progresso do dados.db (local) para o banco Turso da versão online.

Uso (no terminal, nesta pasta):
    set TURSO_DATABASE_URL=libsql://....turso.io
    set TURSO_AUTH_TOKEN=....
    python migrar_para_turso.py              -> cria as tabelas e copia (só se o Turso estiver vazio)
    python migrar_para_turso.py --substituir -> apaga o que houver no Turso e copia de novo

O dados.db só é lido, nunca alterado.
"""
import sqlite3
import sys
from pathlib import Path

PASTA = Path(__file__).resolve().parent
sys.path.insert(0, str(PASTA / "api"))
from _logica import preparar_banco  # noqa: E402
from _turso import ConexaoTurso  # noqa: E402

TABELAS = {  # na ordem certa por causa das chaves estrangeiras
    "usuarios": ("id", "nome", "senha", "criado_em"),
    "recordes": ("usuario_id", "chave", "pontos", "pct", "atualizado_em"),
    "erros": ("usuario_id", "chave", "acertos"),
    "meta": ("chave", "valor"),
}


def main():
    turso = ConexaoTurso()
    preparar_banco(turso)
    existentes = turso.execute("SELECT COUNT(*) AS n FROM usuarios").fetchone()["n"]
    if existentes and "--substituir" not in sys.argv:
        sys.exit(f"O Turso já tem {existentes} usuário(s). Use --substituir para apagar e copiar de novo.")

    local = sqlite3.connect(f"file:{PASTA / 'dados.db'}?mode=ro", uri=True)
    if not local.execute("SELECT 1 FROM pragma_table_info('usuarios') WHERE name = 'senha'").fetchone():
        sys.exit("Abra o jogo local (JOGAR.bat) uma vez antes, para o dados.db ganhar a coluna de senha.")
    comandos = [(f"DELETE FROM {t}", ()) for t in ("sessoes", *reversed(TABELAS))]
    for tabela, colunas in TABELAS.items():
        lista = ", ".join(colunas)
        marcas = ", ".join("?" * len(colunas))
        for linha in local.execute(f"SELECT {lista} FROM {tabela}"):
            comandos.append((f"INSERT INTO {tabela} ({lista}) VALUES ({marcas})", linha))
    turso.lote(comandos)  # tudo numa transação: ou copia tudo, ou nada

    for tabela in TABELAS:
        a = local.execute(f"SELECT COUNT(*) FROM {tabela}").fetchone()[0]
        b = turso.execute(f"SELECT COUNT(*) AS n FROM {tabela}").fetchone()["n"]
        print(f"{tabela:9} local={a:4}  turso={b:4}  {'ok' if a == b else 'DIFERENTE!'}")


if __name__ == "__main__":
    main()
