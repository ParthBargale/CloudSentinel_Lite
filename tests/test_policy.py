import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "automation", "lambda"))
from common import compute_stats, decide  # noqa: E402


def test_restarts_first():
    assert decide(0, 2, True)["action"] == "restart"
    assert decide(1, 2, True)["action"] == "restart"


def test_replace_after_restarts_exhausted():
    assert decide(2, 2, True)["action"] == "replace"


def test_never_destructive_when_disabled():
    assert decide(2, 2, False)["action"] == "escalate"


def test_escalate_after_replacement_failed():
    d = decide(2, 2, True, replaced=True)
    assert d["action"] == "escalate" and "already tried" in d["reason"]


def test_stats():
    s = compute_stats([
        {"status": "resolved", "recovery_seconds": 30}, {"status": "resolved", "recovery_seconds": 50},
        {"status": "escalated"}, {"status": "repairing"}])
    assert s == {"total": 4, "resolved": 2, "escalated": 1, "open": 1, "mttr_seconds": 40, "fastest_seconds": 30}


def test_stats_empty():
    assert compute_stats([])["mttr_seconds"] is None
