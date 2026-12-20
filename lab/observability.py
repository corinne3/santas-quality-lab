"""Optional tracing with Arize Phoenix (local, free).

Enable with the environment variable ``SQL_TRACING=1`` after starting Phoenix:

    python -m phoenix.server.main serve      → UI on http://localhost:6006

Every LangGraph node and every Ollama call then appears as a span (latency,
prompt, answer, tokens). Without the variable, nothing is imported.
"""
import os


def setup_tracing() -> bool:
    if os.getenv("SQL_TRACING", "0") != "1":
        return False
    try:
        from phoenix.otel import register
    except ImportError:
        print("SQL_TRACING=1 but Phoenix is not installed: pip install -r requirements-observability.txt")
        return False
    register(project_name="santas-quality-lab", auto_instrument=True)
    print("🔭 Phoenix tracing on → http://localhost:6006")
    return True
