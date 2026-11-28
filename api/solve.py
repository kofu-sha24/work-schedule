"""
POST /api/solve: 勤務表を自動で作る（Vercel の Python 関数）。

画面から施設・職員・希望・固定したマス・ルールの設定を受け取り、
作った勤務表か、組めない理由を JSON で返す。データベースには触らない。
"""

import json
import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _solver import InputError, parse_problem, solve  # noqa: E402

MAX_BODY = 256 * 1024


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict) -> None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self._send(413 if length > MAX_BODY else 400, {"status": "error", "message": "入力の大きさが正しくありません"})
            return
        try:
            problem = parse_problem(json.loads(self.rfile.read(length)))
        except (InputError, json.JSONDecodeError, AttributeError, TypeError) as e:
            message = str(e) if isinstance(e, InputError) else "入力の形が正しくありません"
            self._send(400, {"status": "error", "message": message})
            return
        self._send(200, solve(problem))

    def do_GET(self) -> None:
        self._send(405, {"status": "error", "message": "POST で送ってください"})
