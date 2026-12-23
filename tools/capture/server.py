#!/usr/bin/env python3
"""Local voice-sample capture for Japa Companion testing.

Serves the capture page and writes what it records to <repo>/samples/<mic>/<step>.wav.
Listens on 127.0.0.1 only; nothing leaves this computer.
Usage: python3 tools/capture/server.py [port]
"""
import json
import re
import sys
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
OUT = REPO / 'samples'
NATIVE = {'webm', 'mp4', 'ogg', 'm4a'}  # the browser's own recording, kept beside the WAV
MAX_BYTES = 200 * 1024 * 1024


def slug(s, default):
    s = re.sub(r'[^a-z0-9-]+', '-', (s or '').lower()).strip('-')[:40]
    return s or default


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(HERE), **k)

    def translate_path(self, path):
        # the page runs the app's own engine on each recording: serve /js/ from the app
        p = urlparse(path).path
        if p.startswith('/js/'):
            target = (REPO / p.lstrip('/')).resolve()
            if str(target).startswith(str((REPO / 'js').resolve())):
                return str(target)
        return super().translate_path(path)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        n = int(self.headers.get('Content-Length') or 0)
        if u.path not in ('/save', '/meta') or n <= 0 or n > MAX_BYTES:
            self.send_error(400)
            return
        body = self.rfile.read(n)
        mic = slug(q.get('mic', [''])[0], 'mic')
        folder = OUT / mic
        folder.mkdir(parents=True, exist_ok=True)
        if u.path == '/save':
            step = slug(q.get('step', [''])[0], 'take')
            ext = q.get('ext', ['wav'])[0]
            if ext == 'wav' and body[:4] != b'RIFF':
                self.send_error(400, 'not a WAV')
                return
            if ext != 'wav' and ext not in NATIVE:
                self.send_error(400, 'unknown type')
                return
            path = folder / f'{step}.{ext}'
            path.write_bytes(body)
        else:
            meta = json.loads(body.decode('utf-8'))
            meta['savedAt'] = datetime.now().isoformat(timespec='seconds')
            path = folder / 'meta.json'
            old = json.loads(path.read_text()) if path.exists() else {}
            old.update(meta)
            path.write_text(json.dumps(old, indent=2))
        out = json.dumps({'ok': True, 'file': str(path.relative_to(OUT.parent))}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, fmt, *args):
        if self.command == 'POST':
            sys.stderr.write('%s %s\n' % (self.command, self.path))


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8850
    print(f'Capture page: http://localhost:{port}  ->  saving to {OUT}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
