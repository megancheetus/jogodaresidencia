"""Regras da API, iguais no servidor local (SQLite) e na Vercel (Turso).

`con` pode ser uma conexão sqlite3 ou uma ConexaoTurso (api/_turso.py):
as duas têm execute(), linhas acessíveis por nome e o atributo IntegrityError.

Rotas (tudo em JSON). As de /api/eu exigem "Authorization: Bearer <token>":
  POST /api/cadastro {nome, senha}  -> {token, usuario: {id, nome}}
  POST /api/entrar   {nome, senha}  -> {token, usuario: {id, nome}}
  POST /api/sair                    -> {ok}   (encerra a sessão deste aparelho)
  GET  /api/eu                      -> {id, nome}
  GET  /api/eu/progresso            -> {recordes: {chave: {pontos, pct}}, erros: {chave: acertos}, lidas: [chave],
                                        estudados: [chave]}
  POST /api/eu/recordes {chave, pontos, pct}   (fica com o maior)
  POST /api/eu/erros    {chave, acertos}       (acertos null = remove)
  POST /api/eu/importar {recordes, erros}
  POST /api/eu/lidas    {chaves: [...]}        (avisos de novidades marcados como lidos)
  POST /api/eu/estudados {chave, estudado}     (tema marcado ou desmarcado como já estudado)
"""
import hashlib
import hmac
import json
import secrets

ESQUEMA = """
CREATE TABLE IF NOT EXISTS usuarios (
    id        INTEGER PRIMARY KEY,
    nome      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    senha     TEXT,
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
CREATE TABLE IF NOT EXISTS novidades_lidas (
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    chave      TEXT NOT NULL,
    lida_em    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (usuario_id, chave)
);
CREATE TABLE IF NOT EXISTS temas_estudados (
    usuario_id   INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    chave        TEXT NOT NULL,
    estudado_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (usuario_id, chave)
);
CREATE TABLE IF NOT EXISTS meta (
    chave TEXT PRIMARY KEY,
    valor TEXT
);
CREATE TABLE IF NOT EXISTS sessoes (
    token_hash TEXT PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    criado_em  TEXT NOT NULL DEFAULT (datetime('now')),
    expira_em  TEXT NOT NULL
);
"""


def preparar_banco(con):
    """Cria as tabelas e aplica mudanças em bancos antigos (pode rodar várias vezes)."""
    con.executescript(ESQUEMA)
    if not con.execute("SELECT 1 FROM pragma_table_info('usuarios') WHERE name = 'senha'").fetchone():
        con.execute("ALTER TABLE usuarios ADD COLUMN senha TEXT")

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


# ------------------------------------------------------------ senhas e sessões

ITERACOES = 200_000
DIAS_SESSAO = 180


def gerar_hash_senha(senha):
    sal = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), sal, ITERACOES)
    return f"pbkdf2_sha256${ITERACOES}${sal.hex()}${h.hex()}"


def conferir_senha(senha, guardada):
    try:
        _, iteracoes, sal, esperado = guardada.split("$")
        h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), bytes.fromhex(sal), int(iteracoes))
    except (AttributeError, ValueError):
        return False
    return hmac.compare_digest(h.hex(), esperado)


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def nova_sessao(con, uid):
    token = secrets.token_urlsafe(32)
    con.execute("INSERT INTO sessoes (token_hash, usuario_id, expira_em) VALUES (?, ?, datetime('now', ?))",
                (_hash_token(token), uid, f"+{DIAS_SESSAO} days"))
    return token


def usuario_da_sessao(con, token):
    if not token:
        raise ErroApi(401, "Entre na sua conta para continuar.")
    u = con.execute("SELECT u.id, u.nome FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id "
                    "WHERE s.token_hash = ? AND s.expira_em > datetime('now')", (_hash_token(token),)).fetchone()
    if not u:
        raise ErroApi(401, "Sua sessão expirou. Entre de novo.")
    return u["id"], u["nome"]


def validar_senha(senha):
    if not isinstance(senha, str) or len(senha) < 6:
        raise ErroApi(400, "A senha precisa ter pelo menos 6 caracteres.")
    if len(senha) > 200:
        raise ErroApi(400, "Senha muito longa.")
    return senha


def limpar_nome(valor):
    return " ".join(texto(valor, "nome", 30).split())


def token_do_cabecalho(valor):
    if valor and valor.startswith("Bearer "):
        return valor[7:].strip() or None
    return None


# ------------------------------------------------------------ rotas

def rotear(con, metodo, caminho, corpo, token=None):
    if metodo == "POST" and caminho == "/api/cadastro":
        nome = limpar_nome(corpo.get("nome"))
        senha = gerar_hash_senha(validar_senha(corpo.get("senha")))
        try:
            cur = con.execute("INSERT INTO usuarios (nome, senha) VALUES (?, ?)", (nome, senha))
        except con.IntegrityError:
            raise ErroApi(409, "Já existe um usuário com esse nome. Escolha outro.")
        uid = cur.lastrowid
        return 201, {"token": nova_sessao(con, uid), "usuario": {"id": uid, "nome": nome}}

    if metodo == "POST" and caminho == "/api/entrar":
        nome = limpar_nome(corpo.get("nome"))
        senha = corpo.get("senha") if isinstance(corpo.get("senha"), str) else ""
        u = con.execute("SELECT id, nome, senha FROM usuarios WHERE nome = ?", (nome,)).fetchone()
        if u and u["senha"] is None:
            raise ErroApi(403, "Este usuário ainda não tem senha. Peça ao administrador para definir uma.")
        if not u or not conferir_senha(senha, u["senha"]):
            raise ErroApi(401, "Nome ou senha incorretos.")
        con.execute("DELETE FROM sessoes WHERE expira_em <= datetime('now')")
        return 200, {"token": nova_sessao(con, u["id"]), "usuario": {"id": u["id"], "nome": u["nome"]}}

    if metodo == "POST" and caminho == "/api/sair":
        if token:
            con.execute("DELETE FROM sessoes WHERE token_hash = ?", (_hash_token(token),))
        return 200, {"ok": True}

    if caminho == "/api/eu" or caminho.startswith("/api/eu/"):
        uid, nome = usuario_da_sessao(con, token)
        acao = caminho[len("/api/eu/"):] if caminho != "/api/eu" else ""

        if acao == "" and metodo == "GET":
            return 200, {"id": uid, "nome": nome}

        if acao == "progresso" and metodo == "GET":
            recordes = {
                r["chave"]: {"pontos": r["pontos"], **({"pct": r["pct"]} if r["pct"] is not None else {})}
                for r in con.execute("SELECT chave, pontos, pct FROM recordes WHERE usuario_id = ?", (uid,))
            }
            erros = {r["chave"]: r["acertos"]
                     for r in con.execute("SELECT chave, acertos FROM erros WHERE usuario_id = ?", (uid,))}
            lidas = [r["chave"] for r in
                     con.execute("SELECT chave FROM novidades_lidas WHERE usuario_id = ?", (uid,))]
            estudados = [r["chave"] for r in
                         con.execute("SELECT chave FROM temas_estudados WHERE usuario_id = ?", (uid,))]
            return 200, {"recordes": recordes, "erros": erros, "lidas": lidas, "estudados": estudados}

        if acao == "lidas" and metodo == "POST":
            chaves = corpo.get("chaves")
            if not isinstance(chaves, list) or not chaves or len(chaves) > 200:
                raise ErroApi(400, "Campo 'chaves' deve ser uma lista de 1 a 200 itens.")
            executar_lote(con, [("INSERT OR IGNORE INTO novidades_lidas (usuario_id, chave) VALUES (?, ?)",
                                 (uid, texto(c, "chaves", 300))) for c in chaves])
            return 200, {"ok": True}

        if acao == "estudados" and metodo == "POST":
            chave = texto(corpo.get("chave"), "chave", 300)
            if not isinstance(corpo.get("estudado"), bool):
                raise ErroApi(400, "Campo 'estudado' deve ser true ou false.")
            if corpo["estudado"]:
                con.execute("INSERT OR IGNORE INTO temas_estudados (usuario_id, chave) VALUES (?, ?)", (uid, chave))
            else:
                con.execute("DELETE FROM temas_estudados WHERE usuario_id = ? AND chave = ?", (uid, chave))
            return 200, {"ok": True}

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
