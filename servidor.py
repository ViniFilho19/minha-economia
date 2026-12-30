"""Servidor do Controle financeiro: mostra o sistema e guarda os dados para o PC e o celular usarem os mesmos.

Como usar: dê dois cliques em "iniciar-servidor.bat" (ou rode: python servidor.py).
No PC abra http://localhost:5600 e no celular (mesmo Wi-Fi) o endereço que aparece na janela.
Os dados ficam no arquivo dados-sincronizados.json, nesta pasta.
"""
import json
import os
import socket
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORTA = 5600
PASTA = os.path.dirname(os.path.abspath(__file__))
ARQUIVO = os.path.join(PASTA, "dados-sincronizados.json")
TRAVA = threading.Lock()


def ler():
    try:
        with open(ARQUIVO, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {"rev": 0, "atualizadoEm": None, "estado": None}


def gravar(dados):
    tmp = ARQUIVO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False)
    os.replace(tmp, ARQUIVO)  # troca de uma vez: o arquivo nunca fica pela metade


def guardar_copia(versao, manter=40):
    """Guarda a versão anterior em backups/ (as 40 mais recentes), para nada se perder."""
    pasta = os.path.join(PASTA, "backups")
    os.makedirs(pasta, exist_ok=True)
    with open(os.path.join(pasta, f"dados-v{versao['rev']:06d}.json"), "w", encoding="utf-8") as f:
        json.dump(versao, f, ensure_ascii=False)
    copias = sorted(n for n in os.listdir(pasta) if n.startswith("dados-v"))
    for nome in copias[:-manter]:
        os.remove(os.path.join(pasta, nome))


class Handler(SimpleHTTPRequestHandler):
    # tipos certos (o Windows às vezes diz que .js é texto, e aí o app não instala)
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".webmanifest": "application/manifest+json",
                      ".css": "text/css", ".png": "image/png", ".html": "text/html; charset=utf-8"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PASTA, **kwargs)

    def end_headers(self):
        # deixa a página aberta pelo Live Server (porta 5500) falar com este servidor
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def responder(self, codigo, corpo):
        bruto = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(bruto)))
        self.end_headers()
        self.wfile.write(bruto)

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path.split("?")[0] == "/api/dados":
            with TRAVA:
                return self.responder(200, ler())
        if self.path.split("?")[0] in ("/dados-sincronizados.json", "/servidor.py") or self.path.startswith("/backups"):
            return self.send_error(404)
        return super().do_GET()

    def do_PUT(self):
        if self.path.split("?")[0] != "/api/dados":
            return self.send_error(404)
        try:
            tamanho = int(self.headers.get("Content-Length", 0))
            pedido = json.loads(self.rfile.read(tamanho))
            base = int(pedido.get("base", -1))
            estado = pedido["estado"]
            if not isinstance(estado, dict):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.responder(400, {"erro": "dados inválidos"})
        with TRAVA:
            atual = ler()
            # outro aparelho salvou antes: devolve a versão nova em vez de apagar a mudança dele
            if atual["estado"] is not None and base != atual["rev"] and not pedido.get("forcar"):
                return self.responder(409, atual)
            if atual["estado"] is not None:
                guardar_copia(atual)
            novo = {"rev": atual["rev"] + 1, "atualizadoEm": time.strftime("%Y-%m-%dT%H:%M:%S"), "estado": estado}
            gravar(novo)
        return self.responder(200, {"rev": novo["rev"], "atualizadoEm": novo["atualizadoEm"]})

    def log_message(self, formato, *args):
        if getattr(self, "path", "").startswith("/api/"):
            return  # não enche a janela com as sincronizações
        super().log_message(formato, *args)


def ips_locais():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))  # não envia nada: só descobre a placa de rede usada
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith(("127.", "169.254.")))


if __name__ == "__main__":
    servidor = ThreadingHTTPServer(("0.0.0.0", PORTA), Handler)
    print("=" * 56)
    print("  Controle financeiro: servidor ligado")
    print(f"  No PC:      http://localhost:{PORTA}")
    for ip in ips_locais():
        print(f"  No celular: http://{ip}:{PORTA}")
    print("  (o celular precisa estar no mesmo Wi-Fi/rede do PC)")
    print("  Deixe esta janela aberta. Para desligar: feche a janela.")
    print("=" * 56)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
