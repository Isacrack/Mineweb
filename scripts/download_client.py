#!/usr/bin/env python3
"""Descarga el paquete oficial enlazado por eaglercraft.com/downloads y verifica su hash."""
from pathlib import Path
import hashlib
import io
import subprocess
import sys
import urllib.request
import zipfile

URL = "https://cdn.eaglercraft.net/objects/dl/1.8.8/1.8.8-b22437bf.zip"
EXPECTED_ZIP_SHA256 = "b22437bf55e714ee05035afe052d867b65451fa8b5e84385364e37d7bffb6cf5"
ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    request = urllib.request.Request(URL, headers={
        "User-Agent": "Mozilla/5.0",
        "Referer": "https://eaglercraft.com/downloads"
    })
    with urllib.request.urlopen(request, timeout=90) as response:
        payload = response.read()
    digest = hashlib.sha256(payload).hexdigest()
    if digest != EXPECTED_ZIP_SHA256:
        raise SystemExit(f"Hash inesperado: {digest}. No se instala el archivo.")
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        names = [name for name in archive.namelist() if name.lower().endswith(".html")]
        if len(names) != 1:
            raise SystemExit(f"Se esperaba un HTML y se encontraron {len(names)}.")
        target = ROOT / "public" / "client" / "source.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(archive.read(names[0]))
    subprocess.run([sys.executable, str(ROOT / "scripts" / "prepare_client.py"),
                    str(target), str(ROOT / "public" / "client" / "index.html")], check=True)
    target.unlink()
    print(f"SHA-256 del ZIP verificado: {digest}")


if __name__ == "__main__":
    main()
