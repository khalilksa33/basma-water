"""Pack the app's committed source into a self-extracting *text* bundle (bash heredocs),
split at file boundaries into parts of at most --max bytes. Used to ship the code to a server
through channels that only accept UTF-8 text. Run from the repo root:

    python3 tools/make_bundle.py OUT_DIR [--max 60000]

Writes OUT_DIR/bundle.part.1 … N and prints N and the SHA-256 of the joined bundle.
"""
import hashlib
import os
import subprocess
import sys

INCLUDE_PREFIXES = ('client/', 'server/')
INCLUDE_FILES = {'package.json', 'Dockerfile', 'docker-compose.yml', '.dockerignore', '.env.example'}


def main():
    out = sys.argv[1]
    limit = int(sys.argv[sys.argv.index('--max') + 1]) if '--max' in sys.argv else 60000
    files = subprocess.check_output(['git', 'ls-files'], text=True).split()
    files = [f for f in files if f in INCLUDE_FILES or f.startswith(INCLUDE_PREFIXES)]
    chunks = []
    for i, f in enumerate(files):
        text = open(f, encoding='utf-8').read()
        if not text.endswith('\n'):
            raise SystemExit(f'{f} must end with a newline')
        tag = f'__BASMA_EOF_{i}__'
        if tag in text:
            raise SystemExit(f'delimiter clash in {f}')
        d = os.path.dirname(f)
        chunks.append((f"mkdir -p '{d}'\n" if d else '') + f"cat > '{f}' <<'{tag}'\n{text}{tag}\n")
    parts, cur = [], 'set -e\n'
    for c in chunks:
        if len((cur + c).encode()) > limit and cur:
            parts.append(cur)
            cur = ''
        cur += c
    parts.append(cur)
    os.makedirs(out, exist_ok=True)
    for n, p in enumerate(parts, 1):
        if len(p.encode()) > limit:
            raise SystemExit(f'part {n} is {len(p.encode())} bytes (> {limit}); a single file is too large')
        with open(os.path.join(out, f'bundle.part.{n}'), 'w', encoding='utf-8') as fh:
            fh.write(p)
    print(len(parts), hashlib.sha256(''.join(parts).encode()).hexdigest())


if __name__ == '__main__':
    main()
