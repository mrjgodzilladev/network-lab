"""Package the reproducible source, documentation and screenshots."""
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
output = root / "network-lab-v0.1.0.zip"
with ZipFile(output, "w", ZIP_DEFLATED) as archive:
    for filename in sorted(files):
        archive.write(root / filename, "network-lab/" + filename)
with ZipFile(output) as archive:
    assert archive.testzip() is None
print(f"{output.name} · {len(files)} arquivos · {output.stat().st_size} bytes")
