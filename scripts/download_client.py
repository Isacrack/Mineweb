#!/usr/bin/env python3
"""Alternativa en Python del instalador de clientes (el comando npm usa scripts/download-client.js).

Descarga el cliente oficial enlazado por eaglercraft.com/downloads y verifica su hash.
En Windows el comando NO es `python3` (no existe): usa `python` o `py -3`.

Variantes:
  v188  EaglercraftX 1.8.8 JS (la de las redes del centro). Hash fijado: si no
        coincide, no se instala nada. Se prepara con __IES_CRAFT_OPTS__.
  v262  Eaglercraft 26.2 (zeus), ~57 MB. Se sirve tal cual (menú propio): NO
        entra en los Paper 1.8.8. Hash fijado (fc4acefb…, el del nombre oficial).

También acepta --zip RUTA para instalar desde un ZIP ya descargado (útil si
el centro bloquea el CDN), p. ej.:
  python scripts/download_client.py --variant v262 --zip C:\Descargas\eaglercraft-26.2-fc4acefb.zip
"""
from pathlib import Path
import argparse
import hashlib
import io
import os
import subprocess
import sys
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]

VARIANTS = {
    "v188": {
        "label": "EaglercraftX 1.8.8 (JS)",
        "url": "https://cdn.eaglercraft.net/objects/dl/1.8.8/1.8.8-b22437bf.zip",
        "sha256": "b22437bf55e714ee05035afe052d867b65451fa8b5e84385364e37d7bffb6cf5",
        "env_sha256": None,
        "output": ROOT / "public" / "client" / "index.html",
        "prepare": True,
    },
    "v262": {
        "label": "Eaglercraft 26.2 (zeus)",
        "url": "https://cdn.eaglercraft.net/objects/dl/26.2/eaglercraft-26.2-fc4acefb.zip",
        # Verificado en la descarga oficial (el nombre fc4acefb es su prefijo).
        "sha256": "fc4acefba9a8290ca8783ed9373f433709394e4e6c74e1f19d28346fc25a8ddf",
        "env_sha256": None,
        "output": ROOT / "public" / "client" / "v262" / "index.html",
        "prepare": False,
    },
}


def fetch_payload(variant: dict, zip_path: str | None) -> bytes:
    if zip_path:
        return Path(zip_path).read_bytes()
    request = urllib.request.Request(variant["url"], headers={
        "User-Agent": "Mozilla/5.0",
        "Referer": "https://eaglercraft.com/downloads"
    })
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read()


def select_client_html(archive: zipfile.ZipFile) -> bytes:
    """El ZIP de la 26.2 trae varios HTML: se elige el cliente (opciones
    EaglercraftX, título y tamaño), no el auxiliar readme/servidor."""
    import re
    names = [name for name in archive.namelist()
             if name.lower().endswith(".html") and not name.endswith("/")]
    if not names:
        raise SystemExit("El ZIP no contiene ningún HTML.")
    if len(names) == 1:
        return archive.read(names[0])
    best = None
    for name in names:
        data = archive.read(name)
        text = data.decode("utf-8", "ignore").lower()
        score = 0
        if "eaglercraftxopts" in text:
            score += 40
        if "launch options" in text:
            score += 20
        if "<title>eaglercraft" in text:
            score += 10
        if re.search(r"readme|how.to|instructions|server|installer", name.lower()):
            score -= 30
        key = (score, len(data))
        if best is None or key > best[0]:
            best = (key, name, data)
    print(f"El ZIP trae {len(names)} HTML; se instala como cliente: {best[1]}")
    return best[2]


def main() -> None:
    parser = argparse.ArgumentParser(description="Descarga/instala un cliente Eaglercraft oficial.")
    parser.add_argument("--variant", choices=sorted(VARIANTS), default="v188",
                        help="v188 = 1.8.8 con gateways (defecto); v262 = 26.2 zeus tal cual.")
    parser.add_argument("--zip", dest="zip", default=None,
                        help="Instalar desde un ZIP local en vez de descargar.")
    args = parser.parse_args()
    variant = VARIANTS[args.variant]

    payload = fetch_payload(variant, args.zip)
    digest = hashlib.sha256(payload).hexdigest()

    expected = variant["sha256"]
    if expected is None and variant["env_sha256"]:
        expected = os.environ.get(variant["env_sha256"], "").strip().lower() or None
    if expected and digest != expected:
        raise SystemExit(f"Hash inesperado: {digest} (esperado {expected}). No se instala el archivo.")
    if not variant["sha256"]:
        print(f"SHA-256 del ZIP: {digest}")
        print("Guárdalo: EAGLER_262_SHA256=<hash> para exigirlo la próxima vez.")

    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        html = select_client_html(archive)

    output = variant["output"]
    output.parent.mkdir(parents=True, exist_ok=True)
    if variant["prepare"]:
        source = output.parent / "source.html"
        source.write_bytes(html)
        try:
            subprocess.run([sys.executable, str(ROOT / "scripts" / "prepare_client.py"),
                            str(source), str(output)], check=True)
        finally:
            source.unlink(missing_ok=True)
    else:
        output.write_bytes(html)

    print(f"{variant['label']} instalado en {output} ({len(html):,} bytes).")
    print("Reinicia el portal (npm start) para que la pestaña 26.2 quede activa.")


if __name__ == "__main__":
    main()
