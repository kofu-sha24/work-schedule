"""
手元で開発するときに、自動作成の API（api/solve.py）を http://127.0.0.1:5328 で動かす。
npm run dev と一緒に動かすと、/api/solve への問い合わせがここに転送される（next.config.ts）。

    python3 -m pip install -r requirements.txt
    python3 scripts/dev_solver.py
"""

import os
import sys
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "api"))

from solve import handler  # noqa: E402

if __name__ == "__main__":
    print("自動作成のAPIを http://127.0.0.1:5328/api/solve で動かしています（止めるときは Ctrl+C）")
    ThreadingHTTPServer(("127.0.0.1", 5328), handler).serve_forever()
