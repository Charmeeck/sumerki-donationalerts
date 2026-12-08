#!/usr/bin/env python3
from pathlib import Path
import re
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
NAME = "Sumerki_Streamer_Kit_v0.3.32"
STAGE = DIST / NAME
ZIP_PATH = DIST / f"{NAME}.zip"
GUIDE = ROOT / "docs" / "STREAMER_INSTALL_RU.md"

def require(path: Path) -> None:
    if not path.exists():
        raise FileNotFoundError(f"Required source is missing: {path}")

def copy_file(source: str, target: str | None = None) -> None:
    src = ROOT / source
    require(src)
    dst = STAGE / (target or source)
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)

def main() -> None:
    shutil.rmtree(STAGE, ignore_errors=True)
    DIST.mkdir(parents=True, exist_ok=True)
    STAGE.mkdir(parents=True, exist_ok=True)

    copy_file("admin.html")
    (STAGE / "index.html").write_text(
        """<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Сумерки — панель управления</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#081321;color:#eef5fb;font:16px/1.5 system-ui,Arial,sans-serif}main{max-width:620px;margin:24px;padding:32px;border:1px solid #40556c;border-radius:18px;background:#102033}a{color:#9ed5ff}h1{margin-top:0}</style></head>
<body><main><h1>Сумерки</h1><p>Панель управления отдельной интеграцией DonationAlerts.</p><p><a href="./admin.html">Открыть админ-панель</a></p><p>Персональная ссылка OBS создаётся в админ-панели после подключения DonationAlerts.</p></main></body>
</html>
""",
        encoding="utf-8"
    )
    (STAGE / "config.js").write_text(
        "// Worker endpoint for the new owner. Replace after creating the Worker.\n"
        "window.SUMERKI_DA_WORKER = 'https://sumerki-donations.YOUR-SUBDOMAIN.workers.dev';\n",
        encoding="utf-8"
    )

    # Complete widget, current runtime and all original visual assets.
    for rel in [
        "widget/index.html",
        "widget/da-cloudflare.js",
        "widget/config.js",
        "widget/assets/forest_background.jpg",
        "widget/assets/forest_banner.jpg",
        "widget/assets/sounds/README.txt",
        "widget/assets/scenes/01_klass.webp",
        "widget/assets/scenes/02_mashina.webp",
        "widget/assets/scenes/03_priznanie.webp",
        "widget/assets/scenes/04_edvard.webp",
        "widget/assets/scenes/05_beysbol.webp",
        "widget/assets/scenes/06_zakusochnaya.webp",
        "widget/assets/scenes/07_vypusknoy.webp",
    ]:
        copy_file(rel)
    (STAGE / "widget" / "config.js").write_text(
        "// Public endpoint of the new owner's independent Worker. No secrets here.\n"
        "window.SUMERKI_DA_WORKER = 'https://sumerki-donations.YOUR-SUBDOMAIN.workers.dev';\n",
        encoding="utf-8"
    )

    # Worker source and migration.
    for rel in [
        "worker/src/index.js",
        "worker/migrations/0001_initial.sql",
        "worker/package.json",
        "worker/.gitignore",
    ]:
        copy_file(rel)

    wrangler_path = ROOT / "worker" / "wrangler.toml"
    require(wrangler_path)
    wrangler = wrangler_path.read_text(encoding="utf-8")
    wrangler = re.sub(r'(?m)^name\s*=\s*"[^"]+"',
                      'name = "sumerki-donations"', wrangler, count=1)
    wrangler = re.sub(r'(?m)^database_id\s*=\s*"[^"]+"',
                      'database_id = "REPLACE_WITH_D1_DATABASE_ID"', wrangler, count=1)
    wrangler = re.sub(r'(?m)^DA_CLIENT_ID\s*=\s*"[^"]+"',
                      'DA_CLIENT_ID = "REPLACE_WITH_DONATIONALERTS_CLIENT_ID"', wrangler, count=1)
    wrangler = re.sub(r'(?m)^WORKER_BASE_URL\s*=\s*"[^"]+"',
                      'WORKER_BASE_URL = "https://sumerki-donations.YOUR-SUBDOMAIN.workers.dev"', wrangler, count=1)
    wrangler = re.sub(r'(?m)^ALLOWED_ORIGIN\s*=\s*"[^"]+"',
                      'ALLOWED_ORIGIN = "https://YOUR-GITHUB-USERNAME.github.io"', wrangler, count=1)
    wrangler = re.sub(r'(?m)^ADMIN_PAGE_URL\s*=\s*"[^"]+"',
                      'ADMIN_PAGE_URL = "https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/admin.html"', wrangler, count=1)
    wrangler = re.sub(r'(?m)^WIDGET_PAGE_URL\s*=\s*"[^"]+"',
                      'WIDGET_PAGE_URL = "https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/widget/index.html"', wrangler, count=1)
    if "REPLACE_WITH_D1_DATABASE_ID" not in wrangler or "REPLACE_WITH_DONATIONALERTS_CLIENT_ID" not in wrangler:
        raise RuntimeError("Could not replace D1 ID / DonationAlerts Client ID in wrangler.toml.")
    out_wrangler = STAGE / "worker" / "wrangler.toml"
    out_wrangler.parent.mkdir(parents=True, exist_ok=True)
    out_wrangler.write_text(
        "# TEMPLATE: replace all REPLACE_... and YOUR-... values before deploying.\n" + wrangler,
        encoding="utf-8"
    )

    (STAGE / "worker" / ".dev.vars.example").write_text(
        "# Example only. Never commit real values or rename this file in a public repo.\n"
        "DA_CLIENT_SECRET=\n"
        "APP_ENCRYPTION_KEY=\n"
        "INTERNAL_SECRET=\n",
        encoding="utf-8"
    )
    (STAGE / "worker" / "README.md").write_text(
        "# Worker Sumerki\n\n"
        "Separate DonationAlerts backend: OAuth, D1, Durable Object and REST/WebSocket API.\n\n"
        "Before deploying, fill database_id, DA_CLIENT_ID, WORKER_BASE_URL, ALLOWED_ORIGIN, "
        "ADMIN_PAGE_URL and WIDGET_PAGE_URL in wrangler.toml.\n\n"
        "Cloudflare Workers Builds: Root directory worker, Build command npm install, Deploy command npm run deploy.\n"
        "The deploy script applies D1 migrations and publishes the Worker.\n\n"
        "After first deployment add these Secrets in Cloudflare Worker Settings → Variables and Secrets: "
        "DA_CLIENT_SECRET, APP_ENCRYPTION_KEY, INTERNAL_SECRET. Never commit them to GitHub.\n\n"
        "See README_УСТАНОВКА.md in the package root for the full setup sequence.\n",
        encoding="utf-8"
    )

    guide_text = GUIDE.read_text(encoding="utf-8")
    (STAGE / "README_УСТАНОВКА.md").write_text(guide_text, encoding="utf-8")
    shutil.copy2(GUIDE, DIST / "README_УСТАНОВКА.md")
    (STAGE / "VERSION.txt").write_text(
        "Sumerki streamer kit\nWidget v0.3.32\nIndependent installation template\n",
        encoding="utf-8"
    )

    forbidden = [
        "sumerki-donations.charmwizard.workers.dev",
        "6a1da979-6acd-4d1b-bfc7-e83a1636e179",
        "23963",
        "charmeeck.github.io",
    ]
    for file in STAGE.rglob("*"):
        if file.is_file() and file.suffix.lower() in {".html", ".js", ".toml", ".md", ".txt", ".json", ".sql"}:
            body = file.read_text(encoding="utf-8", errors="ignore")
            for marker in forbidden:
                if marker in body:
                    raise RuntimeError(f"Author-specific value leaked into package: {marker} in {file.relative_to(STAGE)}")

    required = [
        STAGE / "admin.html",
        STAGE / "config.js",
        STAGE / "widget" / "index.html",
        STAGE / "widget" / "da-cloudflare.js",
        STAGE / "widget" / "assets" / "scenes" / "07_vypusknoy.webp",
        STAGE / "worker" / "src" / "index.js",
        STAGE / "worker" / "migrations" / "0001_initial.sql",
        STAGE / "worker" / "wrangler.toml",
        STAGE / "README_УСТАНОВКА.md",
    ]
    for path in required:
        require(path)

    if "v0.3.32" not in (STAGE / "widget" / "index.html").read_text(encoding="utf-8"):
        raise RuntimeError("Widget source is not version 0.3.32.")

    ZIP_PATH.unlink(missing_ok=True)
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=8) as zf:
        for file in sorted(STAGE.rglob("*")):
            if file.is_file():
                zf.write(file, file.relative_to(DIST))
    print(f"Built {ZIP_PATH}")
    print(f"Files: {sum(1 for p in STAGE.rglob('*') if p.is_file())}")
    print(f"ZIP bytes: {ZIP_PATH.stat().st_size}")

if __name__ == "__main__":
    main()
