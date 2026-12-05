"""Package the reproducible source, documentation and screenshots."""
from hashlib import file_digest
from json import loads
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
files = [
    ".github/workflows/ci.yml", ".gitignore", "CHANGELOG.md", "CONTRIBUTING.md",
    "LICENSE", "README.md", "SECURITY.md", "index.html", "package.json",
    "package-lock.json", "playwright.config.ts", "tsconfig.json",
    "vite.config.ts", "vitest.config.ts",
]
for directory in ["docs", "scripts", "src", "tests"]:
    files.extend(str(path.relative_to(root)) for path in (root / directory).rglob("*")
                 if path.is_file() and path.suffix in {".css", ".md", ".png", ".py", ".ts", ".tsx"})
version = loads((root / "package.json").read_text())["version"]
output = root / f"network-lab-v{version}.zip"
with ZipFile(output, "w", ZIP_DEFLATED) as archive:
    for filename in sorted(files):
        archive.write(root / filename, "network-lab/" + filename)
with ZipFile(output) as archive:
    if corrupt := archive.testzip():
        raise RuntimeError(f"Arquivo corrompido no ZIP: {corrupt}")
with output.open("rb") as stream:
    checksum = file_digest(stream, "sha256").hexdigest()
output.with_suffix(".zip.sha256").write_text(f"{checksum}  {output.name}\n")
print(f"{output.name} · {len(files)} arquivos · {output.stat().st_size} bytes")
