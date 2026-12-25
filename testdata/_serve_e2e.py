import http.server, socketserver, os
ROOT = r'C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant\dist'
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def translate_path(self, path):
        if path.startswith('/guangkai-assistant'):
            path = path[len('/guangkai-assistant'):] or '/'
        return super().translate_path(path)
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('127.0.0.1', 4182), H) as httpd:
    httpd.serve_forever()
