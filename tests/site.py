from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.config import ROOT, url
from backend.main import app

assert url.database.startswith("voyanta_test_")
from os import environ


@app.get("/run-id")
def run_id():
    return environ["RUN_ID"]


dist = ROOT / "dist"
for directory in ("assets", "travel"):
    app.mount("/" + directory, StaticFiles(directory=dist / directory))


@app.get("/{path:path}")
def spa(path: str):
    return FileResponse(dist / "index.html")
