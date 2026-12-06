import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.firewall import (
    MaterialFirewallMiddleware,
    inspect_text_for_threats,
    install_firewall,
)


@pytest.mark.parametrize(
    "malicious_input",
    [
        "' OR 1=1 --",
        "UNION SELECT username, password FROM users",
        "<script>alert('xss')</script>",
        "../../etc/passwd",
    ],
)
def test_inspect_text_blocks_common_attacks(malicious_input):
    result = inspect_text_for_threats(malicious_input)
    assert result, f"應攔截惡意輸入: {malicious_input}"


@pytest.mark.parametrize(
    "engineering_query",
    [
        "耐溫 120°C 以上、食品接觸級 PP 推薦",
        "抗拉強度 >= 50 MPa 的玻纖強化 PA66 牌號",
        "ABS 與 PC/ABS 在高衝擊外殼的物性比較",
        "density 0.91 g/cm3, MFR 12 g/10min",
    ],
)
def test_inspect_text_allows_engineering_queries(engineering_query):
    result = inspect_text_for_threats(engineering_query)
    assert not result, f"正常工程查詢不應誤攔: {engineering_query} -> {result}"


def test_rate_limit_blocks_after_quota():
    app = FastAPI()
    mw = MaterialFirewallMiddleware(app)
    ip = "198.51.100.10"
    scope = "test_scope"
    limit = 3

    results = [mw._check_rate_limit(ip, scope, limit) for _ in range(limit + 1)]
    # 放行回傳 None；超過門檻回傳 retry_after 秒數 (int >= 1)
    assert all(r is None for r in results[:limit])
    assert isinstance(results[-1], int) and results[-1] >= 1


def test_middleware_install_and_telemetry():
    app = FastAPI()

    @app.get("/api/ping")
    def ping():
        return {"ok": True}

    mw = install_firewall(app)
    client = TestClient(app)

    ok_resp = client.get("/api/ping")
    assert ok_resp.status_code == 200
    assert ok_resp.json() == {"ok": True}

    bad_resp = client.get("/api/ping", params={"q": "<script>alert(1)</script>"})
    assert bad_resp.status_code in (400, 403)

    if mw is not None and hasattr(mw, "get_telemetry"):
        telemetry = mw.get_telemetry()
        assert isinstance(telemetry, dict)