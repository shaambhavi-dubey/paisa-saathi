"""
Automated regression tests for ML models, API consistency, and backend fixes.
"""

import os
import sys

import pandas as pd
from fastapi.testclient import TestClient

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.app import app
from backend.routes import voice as voice_route

client = TestClient(app)


def test_fraud_flags_mules_and_allows_legit():
    # Mule / cashout accounts should be flagged
    for payee, amount in [("X000_0", 5000), ("M0000", 7000), ("M0000", 500)]:
        res = client.post(
            "/api/fraud/check-transfer",
            json={"customer_id": "C00098", "payee_id": payee, "amount": amount},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["is_suspicious"] is True, f"Expected {payee} to be flagged: {body}"
        assert body["action_required"] == "VOICE_CONFIRMATION"
        assert body["risk_score"] >= 0.8
        assert body["voice_warning_hindi"]

    # Legitimate and neutral unseen payees must NOT be false-positives
    for payee, amount in [("C00100", 100), ("P0000", 2000), ("P1977", 3000), ("NEW_USER_1", 500)]:
        res = client.post(
            "/api/fraud/check-transfer",
            json={"customer_id": "C00098", "payee_id": payee, "amount": amount},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["is_suspicious"] is False, f"Unexpected FP for {payee}: {body}"
        assert body["action_required"] == "ALLOW"
        assert body["risk_score"] < 0.2
        assert body["voice_warning_hindi"] is None


def test_stress_and_recommender_consistency():
    cust_df = pd.read_csv("data/synthetic/customers.csv").set_index("customer_id")
    stress_df = pd.read_csv("data/models/customer_stress_results.csv").set_index("customer_id")

    sample_ids = (
        ["C00098", "C00012", "C00026", "C00041"]
        + list(stress_df[stress_df["pred_stressed"]].index[:4])
        + list(stress_df[~stress_df["pred_stressed"]].index[:4])
    )
    for cid in sample_ids:
        s_res = client.get(f"/api/stress/{cid}")
        r_res = client.get(f"/api/recommendations/{cid}")
        assert s_res.status_code == 200
        assert r_res.status_code == 200
        s = s_res.json()
        rec = r_res.json()

        row = cust_df.loc[cid]
        debt_burden = float(row["emi_amount"]) / max(float(row["base_daily_income"]) * 30, 1.0)
        expected_block = bool(s["policy_block_new_loans"]) or debt_burden >= 0.40
        assert bool(rec["loan_blocked"]) == expected_block, f"Mismatch for {cid}: stress={s}, rec={rec}"


def test_stress_queue_precision_sanity():
    res = client.get("/api/stress/queue?limit=10")
    assert res.status_code == 200
    body = res.json()
    assert 50 <= body["total_stressed_detected"] <= 400
    assert len(body["queue"]) == 10
    first = body["queue"][0]
    for key in [
        "customer_id",
        "persona",
        "tier",
        "has_loan",
        "current_emi",
        "inflow_drop_percentage",
        "lead_days_before_emi",
        "recommended_action",
    ]:
        assert key in first


def test_system_prompt_mentions_6_steps():
    prompt = voice_route.build_system_prompt("C00098", None)
    assert "6 aasan steps" in prompt
    assert "5 aasan steps" not in prompt


def test_process_audio_forwards_filename_and_mime(monkeypatch):
    captured = {}

    async def fake_transcribe(audio_bytes, language="hi-IN", filename="audio.wav", content_type="audio/wav"):
        captured["filename"] = filename
        captured["content_type"] = content_type
        captured["size"] = len(audio_bytes)
        return {"text": "namaste test", "raw": {}}

    async def fake_chat(messages, system_prompt="", temperature=0.3):
        return {"text": "Namaste! Kaise madad kar sakta hoon?", "raw": {}}

    monkeypatch.setattr(voice_route, "transcribe_audio", fake_transcribe)
    monkeypatch.setattr(voice_route, "chat_with_evon", fake_chat)

    res = client.post(
        "/api/voice/process-audio",
        files={"audio_file": ("recording.webm", b"fake-webm-bytes", "audio/webm")},
        data={"customer_id": "C00098", "synthesize_audio": "false"},
    )
    assert res.status_code == 200
    assert captured["filename"] == "recording.webm"
    assert captured["content_type"] == "audio/webm"
    assert captured["size"] == len(b"fake-webm-bytes")


def test_journey_with_matched_vendor_persona():
    res = client.post("/api/journey/start?customer_id=C00098")
    assert res.status_code == 200
    state = res.json()
    assert state["customer_id"] == "C00098"
    assert state["income_business"]["persona"] == "vendor"
    assert state["offer"] is not None
    assert state["offer"]["loan_blocked"] is False
    assert state["offer"]["product_recommended"] == "WORKING_CAPITAL_LOAN"
    # Verify consent check rejects missing transaction consent on step 2
    sid = state["session_id"]
    client.post(f"/api/journey/{sid}/advance", json={"step_input": {"language": "hi", "mode": "voice"}})
    bad = client.post(
        f"/api/journey/{sid}/advance",
        json={"step_input": {"consent": {"share_transactions": False}}},
    )
    assert bad.status_code == 400
    # Restore consent and complete through step 6
    ok2 = client.post(
        f"/api/journey/{sid}/advance",
        json={"step_input": {"consent": {"share_transactions": True, "verify_identity": True, "evaluate_offers": True}}},
    )
    assert ok2.status_code == 200 and ok2.json()["current_step"] == 3

