"""Conexão mínima com o Turso pela API HTTP (sem bibliotecas extras).

Imita o pedaço do sqlite3 que a API usa: execute(sql, params) devolve algo com
fetchone(), iteração por linhas (dicts) e lastrowid; IntegrityError é levantado
quando uma restrição (ex.: nome repetido) é violada. lote() roda vários
comandos numa única transação, numa só ida ao banco.

Precisa de TURSO_DATABASE_URL (libsql://... ou https://...) e TURSO_AUTH_TOKEN.
"""
import json
import os
import urllib.error
import urllib.request


class ErroTurso(Exception):
    pass


class ErroIntegridadeTurso(ErroTurso):
    pass


def _arg(valor):
    if valor is None:
        return {"type": "null"}
    if isinstance(valor, bool):
        return {"type": "integer", "value": str(int(valor))}
    if isinstance(valor, int):
        return {"type": "integer", "value": str(valor)}
    if isinstance(valor, float):
        return {"type": "float", "value": valor}
    return {"type": "text", "value": str(valor)}


def _valor(v):
    t = v.get("type")
    if t == "null":
        return None
    if t == "integer":
        return int(v["value"])
    if t == "float":
        return float(v["value"])
    return v.get("value")


def _stmt(sql, params=()):
    return {"sql": sql, "args": [_arg(p) for p in params]}


class Resultado:
    def __init__(self, r):
        nomes = [c.get("name") for c in r.get("cols", [])]
        self.linhas = [dict(zip(nomes, map(_valor, linha))) for linha in r.get("rows", [])]
        rowid = r.get("last_insert_rowid")
        self.lastrowid = int(rowid) if rowid is not None else None
        self.rowcount = r.get("affected_row_count")

    def fetchone(self):
        return self.linhas[0] if self.linhas else None

    def fetchall(self):
        return list(self.linhas)

    def __iter__(self):
        return iter(self.linhas)


def _erro(resp):
    e = resp.get("error") or {}
    msg = e.get("message", "erro desconhecido")
    if "CONSTRAINT" in (e.get("code") or "") or "constraint failed" in msg:
        return ErroIntegridadeTurso(msg)
    return ErroTurso(msg)


class ConexaoTurso:
    IntegrityError = ErroIntegridadeTurso

    def __init__(self, url=None, token=None, timeout=15):
        url = url or os.environ["TURSO_DATABASE_URL"]
        self.token = token or os.environ["TURSO_AUTH_TOKEN"]
        if url.startswith("libsql://"):
            url = "https://" + url[len("libsql://"):]
        self.endpoint = url.rstrip("/") + "/v2/pipeline"
        self.timeout = timeout

    def _pipeline(self, pedidos):
        corpo = json.dumps({"requests": pedidos + [{"type": "close"}]}).encode("utf-8")
        req = urllib.request.Request(self.endpoint, data=corpo, method="POST", headers={
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        })
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                dados = json.load(r)
        except urllib.error.HTTPError as e:
            detalhe = e.read().decode("utf-8", "replace")[:300]
            raise ErroTurso(f"Turso respondeu {e.code}: {detalhe}") from None
        return dados["results"][:-1]  # o último é o "close"

    def execute(self, sql, params=()):
        resp = self._pipeline([{"type": "execute", "stmt": _stmt(sql, params)}])[0]
        if resp.get("type") != "ok":
            raise _erro(resp)
        return Resultado(resp["response"]["result"])

    def lote(self, comandos):
        """Todos ou nenhum: BEGIN, cada passo só roda se o anterior deu certo, COMMIT ou ROLLBACK."""
        if not comandos:
            return []
        passos = [{"stmt": _stmt("BEGIN")}]
        for sql, params in comandos:
            passos.append({"stmt": _stmt(sql, params), "condition": {"type": "ok", "step": len(passos) - 1}})
        commit = len(passos)
        passos.append({"stmt": _stmt("COMMIT"), "condition": {"type": "ok", "step": commit - 1}})
        passos.append({"stmt": _stmt("ROLLBACK"),
                       "condition": {"type": "not", "cond": {"type": "ok", "step": commit}}})
        resp = self._pipeline([{"type": "batch", "batch": {"steps": passos}}])[0]
        if resp.get("type") != "ok":
            raise _erro(resp)
        resultado = resp["response"]["result"]
        for erro in resultado.get("step_errors", []):
            if erro:
                raise _erro({"error": erro})
        return [Resultado(r) if r else None for r in resultado["step_results"][1:commit]]

    def executescript(self, script):
        comandos = [(s.strip(), ()) for s in script.split(";") if s.strip()]
        self.lote(comandos)

    # Cada execute já é gravado sozinho; o "with" existe só para ser igual ao sqlite3.
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def close(self):
        pass
