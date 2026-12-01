"""Regras da API, iguais no servidor local (SQLite) e na Vercel (Turso).

`con` pode ser uma conexão sqlite3 ou uma ConexaoTurso (api/_turso.py):
as duas têm execute(), linhas acessíveis por nome e o atributo IntegrityError.

Rotas (tudo em JSON):
  GET  /api/usuarios                      -> {usuarios: [{id, nome}], migrado}
  POST /api/usuarios            {nome}    -> {id, nome}
  GET  /api/usuarios/<id>/progresso       -> {recordes: {chave: {pontos, pct}}, erros: {chave: acertos}}
  POST /api/usuarios/<id>/recordes {chave, pontos, pct}   (fica com o maior)
  POST /api/usuarios/<id>/erros    {chave, acertos}       (acertos null = remove)
  POST /api/usuarios/<id>/importar {recordes, erros, marcarMigrado}
"""
import json
import re

ESQUEMA = """
CREATE TABLE IF NOT EXISTS usuarios (
    id        INTEGER PRIMARY KEY,
    nome      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE TABLE IF NOT EXISTS recordes (
    usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    chave         TEXT NOT NULL,
    pontos        INTEGER NOT NULL,
    pct           INTEGER,
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (usuario_id, chave)
);
CREATE TABLE IF NOT EXISTS erros (
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    chave      TEXT NOT NULL,
    acertos    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (usuario_id, chave)
);
CREATE TABLE IF NOT EXISTS meta (
    chave TEXT PRIMARY KEY,
    valor TEXT
);
"""

# Guarda o maior recorde: pontos e aproveitamento são comparados separadamente.
SQL_RECORDE = """
INSERT INTO recordes (usuario_id, chave, pontos, pct) VALUES (?, ?, ?, ?)
ON CONFLICT (usuario_id, chave) DO UPDATE SET
    pontos = MAX(pontos, excluded.pontos),
    pct = CASE WHEN excluded.pct IS NULL THEN pct
               WHEN pct IS NULL THEN excluded.pct
               ELSE MAX(pct, excluded.pct) END,
    atualizado_em = datetime('now', 'localtime')
"""

LIMITE_CORPO = 2_000_000


class ErroApi(Exception):
    def __init__(self, status, mensagem):
        super().__init__(mensagem)
        self.status = status


# ------------------------------------------------------------ validação

def texto(valor, campo, maximo):
    if not isinstance(valor, str) or not valor.strip():
        raise ErroApi(400, f"Campo '{campo}' é obrigatório.")
    if len(valor) > maximo:
        raise ErroApi(400, f"Campo '{campo}' muito longo (máx. {maximo}).")
    return valor


def inteiro(valor, campo, opcional=False):
    if valor is None and opcional:
        return None
    if not isinstance(valor, int) or isinstance(valor, bool) or valor < 0:
        raise ErroApi(400, f"Campo '{campo}' deve ser um número inteiro.")
    return valor


def executar_lote(con, comandos):
    """Vários comandos de uma vez. No Turso vira uma só ida ao banco, numa transação."""
    if hasattr(con, "lote"):
        con.lote(comandos)
    else:
        for sql, params in comandos:
            con.execute(sql, params)


# ------------------------------------------------------------ rotas

ROTA_USUARIO = re.compile(r"^/api/usuarios/(\d+)/(progresso|recordes|erros|importar)$")


def rotear(con, metodo, caminho, corpo):
    if caminho == "/api/usuarios":
        if metodo == "GET":
            usuarios = [{"id": r["id"], "nome": r["nome"]}
                        for r in con.execute("SELECT id, nome FROM usuarios ORDER BY nome")]
            migrado = con.execute("SELECT 1 FROM meta WHERE chave = 'migrado'").fetchone() is not None
            return 200, {"usuarios": usuarios, "migrado": migrado}
        if metodo == "POST":
            nome = " ".join(texto(corpo.get("nome"), "nome", 30).split())
            try:
                cur = con.execute("INSERT INTO usuarios (nome) VALUES (?)", (nome,))
            except con.IntegrityError:
                raise ErroApi(409, "Já existe um usuário com esse nome.")
            return 201, {"id": cur.lastrowid, "nome": nome}

    m = ROTA_USUARIO.match(caminho)
    if m:
        uid, acao = int(m[1]), m[2]
        if not con.execute("SELECT 1 FROM usuarios WHERE id = ?", (uid,)).fetchone():
            raise ErroApi(404, "Usuário não encontrado.")

        if acao == "progresso" and metodo == "GET":
            recordes = {
                r["chave"]: {"pontos": r["pontos"], **({"pct": r["pct"]} if r["pct"] is not None else {})}
                for r in con.execute("SELECT chave, pontos, pct FROM recordes WHERE usuario_id = ?", (uid,))
            }
            erros = {r["chave"]: r["acertos"]
                     for r in con.execute("SELECT chave, acertos FROM erros WHERE usuario_id = ?", (uid,))}
            return 200, {"recordes": recordes, "erros": erros}

        if acao == "recordes" and metodo == "POST":
            con.execute(SQL_RECORDE, (uid, texto(corpo.get("chave"), "chave", 500),
                                      inteiro(corpo.get("pontos"), "pontos"),
                                      inteiro(corpo.get("pct"), "pct", opcional=True)))
            return 200, {"ok": True}

        if acao == "erros" and metodo == "POST":
            chave = texto(corpo.get("chave"), "chave", 1000)
            acertos = inteiro(corpo.get("acertos"), "acertos", opcional=True)
            if acertos is None:
                con.execute("DELETE FROM erros WHERE usuario_id = ? AND chave = ?", (uid, chave))
            else:
                con.execute("INSERT INTO erros (usuario_id, chave, acertos) VALUES (?, ?, ?) "
                            "ON CONFLICT (usuario_id, chave) DO UPDATE SET acertos = excluded.acertos",
                            (uid, chave, acertos))
            return 200, {"ok": True}

        if acao == "importar" and metodo == "POST":
            recordes = corpo.get("recordes") or {}
            erros = corpo.get("erros") or {}
            if not isinstance(recordes, dict) or not isinstance(erros, dict):
                raise ErroApi(400, "JSON inválido.")
            comandos = []  # valida tudo antes de gravar qualquer coisa
            for chave, v in recordes.items():
                v = {"pontos": v} if isinstance(v, int) else v
                if not isinstance(v, dict):
                    raise ErroApi(400, "Recorde inválido.")
                comandos.append((SQL_RECORDE, (uid, texto(chave, "chave", 500), inteiro(v.get("pontos"), "pontos"),
                                               inteiro(v.get("pct"), "pct", opcional=True))))
            for chave, acertos in erros.items():  # não sobrescreve o que já existe
                comandos.append(("INSERT OR IGNORE INTO erros (usuario_id, chave, acertos) VALUES (?, ?, ?)",
                                 (uid, texto(chave, "chave", 1000), inteiro(acertos, "acertos"))))
            if corpo.get("marcarMigrado"):
                comandos.append(("INSERT OR REPLACE INTO meta (chave, valor) VALUES ('migrado', ?)", (str(uid),)))
            executar_lote(con, comandos)
            return 200, {"recordes": len(recordes), "erros": len(erros)}

    raise ErroApi(404, "Rota não encontrada.")


def ler_corpo(metodo, tamanho, ler):
    """Lê e valida o JSON do pedido. `ler(n)` devolve os bytes do corpo."""
    if metodo != "POST":
        return {}
    if tamanho > LIMITE_CORPO:
        raise ErroApi(413, "Dados grandes demais.")
    try:
        corpo = json.loads(ler(tamanho) or b"{}")
    except ValueError:
        raise ErroApi(400, "JSON inválido.")
    if not isinstance(corpo, dict):
        raise ErroApi(400, "JSON inválido.")
    return corpo


def responder_json(dados):
    return json.dumps(dados, ensure_ascii=False).encode("utf-8")
