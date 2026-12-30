"""Monta a pasta "publicar" com a versão que vai para a internet.

- Troca dados.js (que tem seus valores pessoais) por dados-vazio.js: o código publicado
  não tem nenhum dado seu; os dados vêm da nuvem depois de entrar com o Google.
- Não leva o servidor do PC, os dados sincronizados nem os backups.
Uso: dois cliques ou "python preparar-publicacao.py". Depois arraste a pasta "publicar" para o site de hospedagem.
"""
import os
import shutil

PASTA = os.path.dirname(os.path.abspath(__file__))
DESTINO = os.path.join(PASTA, "publicar")
ARQUIVOS = ["index.html", "style.css", "nucleo.js", "app.js", "firebase-config.js", "manifest.webmanifest", "sw.js"]

if os.path.exists(DESTINO):
    shutil.rmtree(DESTINO)
os.makedirs(DESTINO)
for nome in ARQUIVOS:
    shutil.copy2(os.path.join(PASTA, nome), DESTINO)
shutil.copy2(os.path.join(PASTA, "dados-vazio.js"), os.path.join(DESTINO, "dados.js"))
shutil.copytree(os.path.join(PASTA, "icones"), os.path.join(DESTINO, "icones"))

with open(os.path.join(PASTA, "firebase-config.js"), encoding="utf-8") as f:
    if "window.FIREBASE_CONFIG = null" in f.read():
        print("ATENCAO: firebase-config.js ainda esta vazio. Cole a configuracao do Firebase antes de publicar.")
print("Pronto: pasta 'publicar' criada em", DESTINO)
