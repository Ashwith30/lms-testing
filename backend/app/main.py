"""Application module alias allowing `uvicorn app.main:app` or `uvicorn backend.app.main:app`."""
import os
import sys

_backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from main import app

__all__ = ["app"]
