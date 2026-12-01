"""Define (ou troca) a senha de um usuário — no site (Turso) e no jogo local (dados.db).

Uso, no terminal desta pasta:
    python definir_senha.py Edvaldo

A senha é digitada sem aparecer na tela e nunca é gravada em texto puro.
Trocar a senha também desconecta esse usuário de todos os aparelhos.
Para o site, as credenciais do Turso são lidas do arquivo .env.turso.
"""
import getpass
import os
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

PASTA = Path(__file__).resolve().parent
sys.path.insert(0, str(PASTA / "api"))
from _logica import ErroApi, gerar_hash_senha, limpar_nome, preparar_banco, validar_senha  # noqa: E402
from _turso import ConexaoTurso  # noqa: E402


def ler_env_turso():
    arq = PASTA / ".env.turso"
    if not arq.exists():
        return False
    for linha in arq.read_text(encoding="utf-8").splitlines():
        if "=" in linha and not linha.lstrip().startswith("#"):
            k, v = linha.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())
    return True


def aplicar(con, nome, hash_senha, onde):
    preparar_banco(con)
    u = con.execute("SELECT id FROM usuarios WHERE nome = ?", (nome,)).fetchone()
    if not u:
        print(f"  {onde}: não existe usuário '{nome}' (nada mudou).")
        return
    con.execute("UPDATE usuarios SET senha = ? WHERE id = ?", (hash_senha, u["id"]))
    con.execute("DELETE FROM sessoes WHERE usuario_id = ?", (u["id"],))
    print(f"  {onde}: senha definida.")


def main():
    if len(sys.argv) < 2:
        sys.exit("Uso: python definir_senha.py NOME")
    try:
        nome = limpar_nome(" ".join(sys.argv[1:]))
        senha = validar_senha(getpass.getpass(f"Nova senha para {nome}: "))
    except ErroApi as e:
        sys.exit(str(e))
    if getpass.getpass("Repita a senha: ") != senha:
        sys.exit("As senhas não conferem. Nada foi mudado.")
    hash_senha = gerar_hash_senha(senha)

    if ler_env_turso():
        aplicar(ConexaoTurso(), nome, hash_senha, "Site (Turso)")
    else:
        print("  Site (Turso): arquivo .env.turso não encontrado, pulei.")

    banco = PASTA / "dados.db"
    if banco.exists():
        with closing(sqlite3.connect(banco)) as con, con:
            con.row_factory = sqlite3.Row
            aplicar(con, nome, hash_senha, "Jogo local (dados.db)")


if __name__ == "__main__":
    main()
