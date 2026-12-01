"""Jogo de memorização para a residência.

Os temas ficam na pasta 'temas/' em arquivos .json.
Para criar um tema novo, copie um .json existente e troque o conteúdo.
"""
import json
import os
import random
import sys
import time
from pathlib import Path

try:
    import msvcrt  # Windows: ler uma tecla sem precisar de ENTER
except ImportError:
    msvcrt = None

PASTA = Path(__file__).parent
TEMAS = PASTA / "temas"
RECORDES = PASTA / "recordes.json"
ERROS = PASTA / "erros.json"
ACERTOS_PARA_SAIR = 2  # acertos seguidos para um item sair da lista de erros

os.system("")  # ativa cores ANSI no terminal do Windows
VERDE, VERM, AMAR, AZUL, CIANO, CINZA, NEG, RESET = (
    "\033[92m", "\033[91m", "\033[93m", "\033[94m", "\033[96m", "\033[90m", "\033[1m", "\033[0m"
)

# Emojis só no Windows Terminal ou no terminal do VS Code. A janela antiga do
# Windows 10 não desenha emojis (aparece "?"), então lá usamos texto.
EMOJI = bool(os.environ.get("WT_SESSION")) or os.environ.get("TERM_PROGRAM") == "vscode"

ROTULOS = "123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"  # teclas dos menus
ESC = "\x1b"


def ic(emoji, texto):
    return emoji if EMOJI else texto


def limpar():
    os.system("cls" if os.name == "nt" else "clear")


# ---------------------------------------------------------------- TECLADO

def ler_tecla():
    """Lê uma única tecla (sem ENTER). Fora do Windows, lê uma linha."""
    if not msvcrt:
        return input()
    while msvcrt.kbhit():  # descarta teclas apertadas antes da hora
        msvcrt.getwch()
    while True:
        c = msvcrt.getwch()
        if c in ("\x00", "\xe0"):  # setas, F1... vêm em 2 partes: ignora
            msvcrt.getwch()
            continue
        if c == "\x03":
            raise KeyboardInterrupt
        return c


def tecla(validas, prompt):
    """Espera uma das teclas válidas e devolve ela em maiúscula."""
    validas = [v.upper() for v in validas]
    print(prompt, end="", flush=True)
    while True:
        c = ler_tecla().strip().upper()
        if c in validas:
            print(c if c != ESC else "")
            return c
        if not msvcrt:
            print(prompt, end="", flush=True)


def pausa(msg="Pressione qualquer tecla para continuar..."):
    print(f"\n{AZUL}{msg}{RESET}", end="", flush=True)
    ler_tecla()
    print()


def cabecalho(titulo):
    limpar()
    print(f"{CIANO}{NEG}{'=' * 60}")
    print(f"  {titulo}")
    print(f"{'=' * 60}{RESET}\n")


# ---------------------------------------------------------------- RECORDES

def carregar_json(arq):
    try:
        return json.loads(arq.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def salvar_json(arq, dados):
    arq.write_text(json.dumps(dados, indent=2, ensure_ascii=False), encoding="utf-8")


def ler_recorde(rec, chave):
    """Recorde como {'pontos', 'pct'}. Aceita o formato antigo (só o número)."""
    v = rec.get(chave)
    if v is None:
        return None
    return {"pontos": v} if isinstance(v, int) else v


def salvar_recorde(chave, pontos, pct):
    rec = carregar_json(RECORDES)
    atual = ler_recorde(rec, chave) or {"pontos": 0}
    novo = pontos > atual["pontos"]
    melhor = {"pontos": max(pontos, atual["pontos"])}
    if pct is not None:
        melhor["pct"] = max(pct, atual.get("pct", 0))
    if melhor != atual:
        rec[chave] = melhor
        salvar_json(RECORDES, rec)
    return novo, melhor["pontos"]


def estrelas(pct):
    n = 3 if pct == 100 else 2 if pct >= 70 else 1 if pct >= 40 else 0
    return f"{AMAR}{ic('★', '*') * n}{CINZA}{ic('☆', '-') * (3 - n)}{RESET}"


def texto_recorde(rec, chave):
    """Ex.: '★★☆ 131 pts' para mostrar ao lado das opções do menu."""
    r = ler_recorde(rec, chave)
    if not r:
        return ""
    est = estrelas(r["pct"]) + " " if "pct" in r else ""
    return f"  {est}{CINZA}{r['pontos']} pts{RESET}"


# ---------------------------------------------------------------- LISTA DE ERROS

def id_obj(obj):
    """Identificador fixo de um item ou pergunta (bloco + texto)."""
    if "pergunta" in obj:
        return f"{obj['_bloco']}|q|{obj['pergunta']}"
    return f"{obj['_bloco']}|c|{obj['texto']}"


def registrar(obj, acertou):
    """Atualiza a lista de erros. Devolve 'entrou', 'progresso', 'dominado' ou None."""
    erros = carregar_json(ERROS)
    k = id_obj(obj)
    if not acertou:
        status = "entrou" if k not in erros else None
        erros[k] = 0
    elif k in erros:
        erros[k] += 1
        if erros[k] >= ACERTOS_PARA_SAIR:
            del erros[k]
            status = "dominado"
        else:
            status = "progresso"
    else:
        return None
    salvar_json(ERROS, erros)
    return status


def aviso_lista(status, obj):
    if status == "dominado":
        print(f"  {VERDE}{ic('🎯', '>>')} Saiu da sua lista de erros!{RESET}")
    elif status == "progresso":
        n = carregar_json(ERROS).get(id_obj(obj), 0)
        print(f"  {CINZA}Lista de erros: {n}/{ACERTOS_PARA_SAIR} acertos seguidos para sair.{RESET}")


def pendentes(blocos):
    """Itens e perguntas desses blocos que estão na lista de erros."""
    erros = carregar_json(ERROS)
    return [(b, obj) for b in blocos for obj in b["itens"] + b["quiz"] if id_obj(obj) in erros]


# ---------------------------------------------------------------- PERGUNTAS

def mostrar_fonte(obj):
    """Mostra onde a informação está no material (campo 'fonte' do tema)."""
    if obj.get("fonte"):
        print(f"  {AMAR}{ic('📖', 'Fonte:')} {obj['fonte']}{RESET}")


def fonte_txt(obj):
    return f"\n      {ic('📖', 'Fonte:')} {obj['fonte']}" if obj.get("fonte") else ""


def perguntar_item(cats, item, prompt="Sua resposta"):
    """Mostra o item e as categorias. Devolve (acertou, segundos)."""
    for k, nome in cats.items():
        print(f"  {AMAR}[{k}]{RESET} {nome}")
    print(f"\n  {NEG}» {item['texto']}{RESET}\n")
    t0 = time.time()
    resp = tecla(list(cats), f"{prompt} ({'/'.join(cats)}): ")
    return resp == item["cat"], time.time() - t0


def perguntar_quiz(q):
    """Mostra a pergunta com opções embaralhadas. Devolve (acertou, resposta certa)."""
    print(f"{NEG}{q['pergunta']}{RESET}\n")
    ordem = list(range(len(q["opcoes"])))
    random.shuffle(ordem)
    letras = "ABCDE"[:len(ordem)]
    for letra, idx in zip(letras, ordem):
        print(f"  {AMAR}{letra}){RESET} {q['opcoes'][idx]}")
    resp = tecla(letras, f"\nResposta ({'/'.join(letras)}): ")
    certa = letras[ordem.index(q["correta"])]
    return resp == certa, f"{certa}) {q['opcoes'][q['correta']]}"


def mostrar_dica(texto, rotulo="Dica:"):
    if texto:
        print(f"  {CIANO}{ic('💡', rotulo)} {texto}{RESET}")


def fim_de_jogo(chave, acertos, total, pontos, erros, pct_conta=True):
    pct = 100 * acertos // total if total else 0
    print(f"\n{NEG}{'-' * 60}{RESET}")
    print(f"Acertos: {acertos}/{total} ({pct}%)   Pontos: {AMAR}{pontos}{RESET}")
    if pct_conta:
        print(f"Desempenho: {estrelas(pct)}")
    novo, recorde = salvar_recorde(chave, pontos, pct if pct_conta else None)
    if novo:
        print(f"{VERDE}{NEG}*** NOVO RECORDE! ***{RESET}")
    else:
        print(f"Recorde atual: {recorde}")
    if pct == 100:
        print(f"{VERDE}Perfeito! Você domina esse assunto.{RESET}")
    elif pct >= 70:
        print(f"{AMAR}Muito bem! Revise os erros abaixo.{RESET}")
    else:
        print(f"{VERM}Bora revisar e jogar de novo!{RESET}")
    if erros:
        print(f"\n{NEG}Para revisar:{RESET}")
        for e in erros:
            print(f"  {VERM}x{RESET} {e}")
        print(f"\n{CINZA}Esses itens estão no modo 'Treinar meus erros'.{RESET}")
    pausa()


# ---------------------------------------------------------------- MODOS

def modo_classificar(tema):
    """Aparece uma característica: o jogador diz a qual categoria pertence."""
    cats = tema["categorias"]
    itens = tema["itens"][:]
    random.shuffle(itens)
    acertos = pontos = combo = 0
    erros = []
    for i, item in enumerate(itens, 1):
        cabecalho(f"{tema['titulo']}  |  Classificar  {i}/{len(itens)}")
        print(f"Pontos: {AMAR}{pontos}{RESET}   Combo: {ic('🔥', '*') * min(combo, 10)}\n")
        ok, dt = perguntar_item(cats, item)
        if ok:
            combo += 1
            bonus = 5 if dt < 4 else 0
            ganho = 10 + bonus + 2 * (combo - 1)
            pontos += ganho
            acertos += 1
            extra = " (rápido! +5)" if bonus else ""
            print(f"{VERDE}✔ Correto! +{ganho}{extra}{RESET}")
        else:
            combo = 0
            print(f"{VERM}✘ Errado! É {cats[item['cat']]}{RESET}")
            erros.append(f"{item['texto']} -> {cats[item['cat']]}{fonte_txt(item)}")
        mostrar_dica(item.get("dica"))
        mostrar_fonte(item)
        aviso_lista(registrar(item, ok), item)
        pausa()
    cabecalho(f"{tema['titulo']}  |  Resultado")
    fim_de_jogo(f"{tema['_chave']}:classificar", acertos, len(itens), pontos, erros)


def modo_quiz(tema):
    """Perguntas de múltipla escolha (opções embaralhadas)."""
    perguntas = tema.get("quiz", [])[:]
    if not perguntas:
        print("Este tema não tem quiz.")
        pausa()
        return
    random.shuffle(perguntas)
    acertos = pontos = 0
    erros = []
    for i, q in enumerate(perguntas, 1):
        cabecalho(f"{tema['titulo']}  |  Quiz  {i}/{len(perguntas)}")
        print(f"Pontos: {AMAR}{pontos}{RESET}\n")
        ok, certa = perguntar_quiz(q)
        if ok:
            acertos += 1
            pontos += 20
            print(f"{VERDE}✔ Correto! +20{RESET}")
        else:
            print(f"{VERM}✘ Errado! Resposta: {certa}{RESET}")
            erros.append(f"{q['pergunta']} -> {q['opcoes'][q['correta']]}{fonte_txt(q)}")
        mostrar_dica(q.get("explicacao"), "Explicação:")
        mostrar_fonte(q)
        aviso_lista(registrar(q, ok), q)
        pausa()
    cabecalho(f"{tema['titulo']}  |  Resultado")
    fim_de_jogo(f"{tema['_chave']}:quiz", acertos, len(perguntas), pontos, erros)


def modo_tabela(tema):
    """Mostra a tabela-resumo para estudar antes de jogar."""
    cabecalho(f"{tema['titulo']}  |  Resumo")
    for k, nome in tema["categorias"].items():
        print(f"{AMAR}{NEG}{nome}{RESET}")
        for item in tema["itens"]:
            if item["cat"] == k:
                print(f"   • {item['texto']}")
        print()
    pausa()


def modo_sobrevivencia(tema):
    """Classificação sem fim: 3 vidas, as perguntas vão se repetindo."""
    cats = tema["categorias"]
    vidas, pontos, rodada = 3, 0, 0
    erros = []
    while vidas > 0:
        rodada += 1
        item = random.choice(tema["itens"])
        cabecalho(f"{tema['titulo']}  |  Sobrevivência")
        print(f"Vidas: {VERM}{'♥ ' * vidas}{RESET}  Pontos: {AMAR}{pontos}{RESET}\n")
        ok, _ = perguntar_item(cats, item, "")
        status = registrar(item, ok)
        if ok:
            pontos += 10
            print(f"{VERDE}✔{RESET}")
            aviso_lista(status, item)
            time.sleep(0.6)
        else:
            vidas -= 1
            print(f"{VERM}✘ É {cats[item['cat']]}{RESET}")
            mostrar_dica(item.get("dica"))
            mostrar_fonte(item)
            erros.append(f"{item['texto']} -> {cats[item['cat']]}{fonte_txt(item)}")
            pausa()
    cabecalho(f"{tema['titulo']}  |  GAME OVER")
    acertos = rodada - len(erros)
    fim_de_jogo(f"{tema['_chave']}:sobrevivencia", acertos, rodada, pontos, erros, pct_conta=False)


def modo_treino(blocos, titulo):
    """Repassa só o que você errou. Sai da lista após acertar algumas vezes seguidas."""
    lista = pendentes(blocos)
    if not lista:
        cabecalho(f"{titulo}  |  Treinar meus erros")
        print(f"{VERDE}Nenhum erro pendente aqui. {ic('🎉', '')}{RESET}")
        pausa()
        return
    random.shuffle(lista)
    acertos = dominados = 0
    for i, (b, obj) in enumerate(lista, 1):
        cabecalho(f"{titulo}  |  Treinar meus erros  {i}/{len(lista)}")
        print(f"{CINZA}{b['titulo'].split(' › ')[-1]}{RESET}\n")
        if "pergunta" in obj:
            ok, certa = perguntar_quiz(obj)
            dica, rotulo = obj.get("explicacao"), "Explicação:"
        else:
            ok, _ = perguntar_item(b["categorias"], obj)
            certa = b["categorias"][obj["cat"]]
            dica, rotulo = obj.get("dica"), "Dica:"
        if ok:
            acertos += 1
            print(f"{VERDE}✔ Correto!{RESET}")
        else:
            print(f"{VERM}✘ Errado! Resposta: {certa}{RESET}")
        mostrar_dica(dica, rotulo)
        mostrar_fonte(obj)
        status = registrar(obj, ok)
        dominados += status == "dominado"
        aviso_lista(status, obj)
        pausa()
    cabecalho(f"{titulo}  |  Treino concluído")
    print(f"Acertos: {acertos}/{len(lista)}")
    print(f"{VERDE}Saíram da lista: {dominados}{RESET}")
    print(f"Ainda na lista: {len(pendentes(blocos))}")
    pausa()


MODOS = [
    ("Ver resumo (estudar antes)", modo_tabela, None),
    ("Classificar características (rodada completa)", modo_classificar, "classificar"),
    ("Quiz de múltipla escolha", modo_quiz, "quiz"),
    ("Sobrevivência (3 vidas, até errar)", modo_sobrevivencia, "sobrevivencia"),
]


def opcao_treino(blocos):
    n = len(pendentes(blocos))
    cor = VERM if n else CINZA
    return f"{ic('🎯 ', '')}Treinar meus erros {cor}({n} pendente{'s' if n != 1 else ''}){RESET}"


# ---------------------------------------------------------------- MENUS

def carregar_temas():
    """Cada tema tem uma lista de 'blocos' (ou é ele mesmo um bloco único)."""
    temas = []
    # temas/<area>/arquivo.json (ou solto em temas/). A chave do progresso usa só o
    # nome do arquivo, então mover um tema de área não apaga recordes nem erros.
    soltos = [a for a in TEMAS.glob("*.json") if a.name not in ("index.json", "areas.json")]
    arquivos = soltos + list(TEMAS.glob("*/*.json"))
    for arq in sorted(arquivos):
        try:
            t = json.loads(arq.read_text(encoding="utf-8"))
        except ValueError as e:
            print(f"{VERM}Erro no arquivo {arq.name}: {e}{RESET}")
            pausa()
            continue
        blocos = t.get("blocos") or [t]
        for i, b in enumerate(blocos):
            b["_chave"] = f"{arq.stem}:{i}"
            if len(blocos) > 1:
                b["titulo"] = f"{t['titulo'].split(' - ')[0]} › {b['titulo']}"
            b.setdefault("categorias", {})
            b.setdefault("itens", [])
            b.setdefault("quiz", [])
            for obj in b["itens"] + b["quiz"]:
                obj["_bloco"] = b["_chave"]
        t["blocos"] = blocos
        t["_pasta"] = arq.parent.name if arq.parent != TEMAS else ""
        temas.append(t)
    return temas


def carregar_areas(temas):
    """Grandes áreas na ordem de temas/areas.json, cada uma com seus temas."""
    try:
        definidas = json.loads((TEMAS / "areas.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        definidas = []
    areas = [{"pasta": a["pasta"], "nome": a["nome"]} for a in definidas]
    for t in temas:
        if not any(a["pasta"] == t["_pasta"] for a in areas):
            nome = t["_pasta"].replace("_", " ").capitalize() if t["_pasta"] else "Outros temas"
            areas.append({"pasta": t["_pasta"], "nome": nome})
    for a in areas:
        a["temas"] = [t for t in temas if t["_pasta"] == a["pasta"]]
    return areas


def quiz_geral(tema):
    todas = [q for b in tema["blocos"] for q in b["quiz"]]
    modo_quiz({"titulo": f"{tema['titulo'].split(' - ')[0]} › Quiz geral",
               "quiz": todas, "_chave": f"{tema['blocos'][0]['_chave']}:geral"})


def menu_bloco(bloco):
    while True:
        rec = carregar_json(RECORDES)
        opcoes = [nome + (texto_recorde(rec, f"{bloco['_chave']}:{sufixo}") if sufixo else "")
                  for nome, _, sufixo in MODOS]
        opcoes.append(opcao_treino([bloco]))
        im = escolher(opcoes, f"{bloco['titulo']} - Escolha o modo")
        if im is None:
            return
        if im == len(MODOS):
            modo_treino([bloco], bloco["titulo"])
            continue
        _, funcao, _ = MODOS[im]
        if funcao is modo_quiz and not bloco["quiz"]:
            print(f"{AMAR}Este bloco não tem quiz; use os outros modos.{RESET}")
            pausa()
            continue
        funcao(bloco)


def escolher(opcoes, titulo):
    """Menu de uma tecla: 1-9 e depois A-Z. 0 ou ESC volta."""
    rotulos = ROTULOS[:len(opcoes)]
    while True:
        cabecalho(titulo)
        for r, op in zip(rotulos, opcoes):
            print(f"  {AMAR}{r}{RESET}) {op}")
        print(f"  {AMAR}0{RESET}) Voltar / Sair")
        r = tecla(list(rotulos) + ["0", ESC], "\nEscolha: ")
        if r in ("0", ESC):
            return None
        return rotulos.index(r)


def resumo_bloco(rec, bloco):
    """Estrelas de Classificar (C) e Quiz (Q) ao lado do nome do bloco."""
    partes = []
    for letra, sufixo in (("C", "classificar"), ("Q", "quiz")):
        r = ler_recorde(rec, f"{bloco['_chave']}:{sufixo}")
        if r and "pct" in r:
            partes.append(f"{CINZA}{letra}{RESET} {estrelas(r['pct'])}")
    return "   " + "  ".join(partes) if partes else ""


def main():
    while True:
        temas = carregar_temas()
        if not temas:
            print("Nenhum tema encontrado na pasta 'temas'.")
            return
        areas = [a for a in carregar_areas(temas) if a["temas"]]
        ia = escolher([f"{a['nome']} {CINZA}({len(a['temas'])} tema{'s' if len(a['temas']) > 1 else ''}){RESET}"
                       for a in areas], ic("🩺 ", "") + "JOGO DA RESIDÊNCIA - Escolha a grande área")
        if ia is None:
            print("Bons estudos!" + ic(" 👋", ""))
            return
        menu_area(areas[ia])


def menu_area(area):
    while True:
        temas = area["temas"]
        blocos_area = [b for t in temas for b in t["blocos"]]
        it = escolher([t["titulo"] for t in temas] + [opcao_treino(blocos_area)],
                      f"{area['nome']} - Escolha o tema")
        if it is None:
            return
        if it == len(temas):
            modo_treino(blocos_area, area["nome"])
            continue
        menu_tema(temas[it])


def menu_tema(tema):
    blocos = tema["blocos"]
    if len(blocos) == 1:
        menu_bloco(blocos[0])
        return
    while True:
        rec = carregar_json(RECORDES)
        opcoes = [b["titulo"].split(" › ")[-1] + resumo_bloco(rec, b) for b in blocos]
        chave_geral = f"{blocos[0]['_chave']}:geral:quiz"
        opcoes.append(ic("🎲 ", "") + "QUIZ GERAL (todas as perguntas misturadas)"
                      + texto_recorde(rec, chave_geral))
        opcoes.append(opcao_treino(blocos))
        ib = escolher(opcoes, f"{tema['titulo']} - Escolha o bloco")
        if ib is None:
            break
        if ib == len(blocos):
            quiz_geral(tema)
        elif ib == len(blocos) + 1:
            modo_treino(blocos, tema["titulo"].split(" - ")[0])
        else:
            menu_bloco(blocos[ib])


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("\nAté logo!")
        sys.exit(0)
