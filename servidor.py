"""Servidor local da versão web do jogo.

Serve a pasta do projeto, guarda usuários e progresso em dados.db (SQLite)
e abre o navegador em http://localhost:8765/web/
Para encerrar, feche esta janela.

As rotas da API ficam em api/_logica.py (as mesmas usadas na versão online, na Vercel).
"""
import functools
import http.server
import posixpath
import socket
import sqlite3
import sys
import threading
import webbrowser
from contextlib import closing
from pathlib import Path
from urllib.parse import unquote, urlsplit

PASTA = Path(__file__).resolve().parent
sys.path.insert(0, str(PASTA / "api"))
from _logica import ErroApi, ler_corpo, preparar_banco, responder_json, rotear, token_do_cabecalho  # noqa: E402

BANCO = PASTA / "dados.db"
# Opções: --porta 8800 (outra porta, ex.: para testes), --sem-navegador
# e --rede (aceita conexões de outros aparelhos do Wi-Fi, como o celular)
PORTA = int(sys.argv[sys.argv.index("--porta") + 1]) if "--porta" in sys.argv else 8765
URL = f"http://localhost:{PORTA}/web/"
ABRIR_NAVEGADOR = "--sem-navegador" not in sys.argv
REDE = "--rede" in sys.argv

# Só isto é entregue ao navegador. O resto da pasta (PDFs, banco, scripts) nunca sai.
PASTAS_PUBLICAS = ("/web", "/temas", "/caderno", "/simulados")
ARQUIVOS_PUBLICOS = ("/recordes.json", "/erros.json")  # progresso antigo, lido uma vez na migração


def conectar():
    con = sqlite3.connect(BANCO, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def criar_banco():
    with closing(conectar()) as con:
        preparar_banco(con)


# ------------------------------------------------------------ servidor HTTP

class Handler(http.server.SimpleHTTPRequestHandler):
    # Força os tipos certos: no Windows o registro às vezes diz que .js é texto,
    # e aí o navegador se recusa a carregar os módulos do jogo.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".html": "text/html; charset=utf-8",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # temas editados aparecem na hora
        super().end_headers()

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self.api("GET")
        if self.liberado():
            super().do_GET()

    def do_HEAD(self):
        if self.liberado():
            super().do_HEAD()

    def liberado(self):
        """Só serve web/, temas/, caderno/ e simulados/; a raiz leva ao jogo; o resto dá 404."""
        caminho = posixpath.normpath(unquote(urlsplit(self.path).path))
        if caminho == "/":
            self.send_response(302)
            self.send_header("Location", "/web/")
            self.end_headers()
            return False
        publico = caminho in ARQUIVOS_PUBLICOS or any(
            caminho == p or caminho.startswith(p + "/") for p in PASTAS_PUBLICAS)
        if not publico or caminho.endswith(".db"):
            self.send_error(404)
            return False
        return True

    def do_POST(self):
        self.api("POST")

    def api(self, metodo):
        try:
            corpo = ler_corpo(metodo, int(self.headers.get("Content-Length") or 0), self.rfile.read)
            with closing(conectar()) as con, con:
                status, dados = rotear(con, metodo, urlsplit(self.path).path, corpo,
                                      token_do_cabecalho(self.headers.get("Authorization")))
        except ErroApi as e:
            status, dados = e.status, {"erro": str(e)}
        except Exception as e:  # noqa: BLE001 - qualquer falha vira resposta legível
            status, dados = 500, {"erro": f"Erro no servidor: {e}"}
        bruto = responder_json(dados)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(bruto)))
        self.end_headers()
        self.wfile.write(bruto)


class Servidor(http.server.ThreadingHTTPServer):
    # No Windows, "reutilizar endereço" deixa DOIS programas ouvirem na mesma porta
    # ao mesmo tempo (e um fica escondido atrás do outro). Aqui a porta é exclusiva.
    allow_reuse_address = sys.platform != "win32"


def ips_locais():
    """Endereços deste PC na rede local (o da rota principal primeiro)."""
    ips = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # não envia nada: só escolhe a interface
            ips.append(s.getsockname()[0])
    except OSError:
        pass
    try:
        ips += socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        pass
    vistos = []
    for ip in ips:
        if ip not in vistos and not ip.startswith(("127.", "169.254.")):
            vistos.append(ip)
    return vistos


def main():
    try:
        servidor = Servidor(
            ("0.0.0.0" if REDE else "127.0.0.1", PORTA), functools.partial(Handler, directory=str(PASTA)))
    except OSError:
        print(f"A porta {PORTA} já está em uso (o jogo já está aberto?).")
        if ABRIR_NAVEGADOR:
            webbrowser.open(URL)
        sys.exit(1)
    criar_banco()
    print(f"Jogo da Residência rodando em {URL}")
    print(f"Progresso salvo em {BANCO.name}")
    if REDE:
        print()
        print("Modo rede: no celular (mesmo Wi-Fi), abra no navegador:")
        for ip in ips_locais():
            print(f"   http://{ip}:{PORTA}/web/")
        print("Se não abrir, tente o próximo endereço da lista.")
        print("Qualquer aparelho desta rede consegue abrir o jogo enquanto esta janela estiver aberta.")
        print()
    print("Feche esta janela para encerrar.")
    if ABRIR_NAVEGADOR:
        threading.Timer(0.5, lambda: webbrowser.open(URL)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
    sys.exit(0)
