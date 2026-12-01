"""API na Vercel: todo /api/... cai aqui (ver vercel.json) e o progresso fica no Turso."""
import os
import sys
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _logica import ErroApi, ler_corpo, preparar_banco, responder_json, rotear, token_do_cabecalho  # noqa: E402
from _turso import ConexaoTurso  # noqa: E402

# Cria tabelas novas no Turso (só "IF NOT EXISTS") na primeira chamada de cada instância.
_banco_pronto = False


def conexao():
    global _banco_pronto
    con = ConexaoTurso()
    if not _banco_pronto:
        preparar_banco(con)
        _banco_pronto = True
    return con


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.api("GET")

    def do_POST(self):
        self.api("POST")

    def api(self, metodo):
        try:
            corpo = ler_corpo(metodo, int(self.headers.get("Content-Length") or 0), self.rfile.read)
            caminho = urlsplit(self.path).path.rstrip("/")
            status, dados = rotear(conexao(), metodo, caminho, corpo, token_do_cabecalho(self.headers.get("Authorization")))
        except ErroApi as e:
            status, dados = e.status, {"erro": str(e)}
        except Exception as e:  # noqa: BLE001 - qualquer falha vira resposta legível
            status, dados = 500, {"erro": f"Erro no servidor: {e}"}
        bruto = responder_json(dados)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(bruto)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(bruto)

    def log_message(self, *args):
        pass
