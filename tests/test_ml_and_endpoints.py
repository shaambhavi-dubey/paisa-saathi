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
    # Restore consent and complete through step 3
    ok2 = client.post(
        f"/api/journey/{sid}/advance",
        json={"step_input": {"consent": {"share_transactions": True, "verify_identity": True, "evaluate_offers": True}}},
    )
    assert ok2.status_code == 200 and ok2.json()["current_step"] == 3

    # Going back to step 1 updates spoken prompt back to Step 1 (never leaks Step 3 prompt)
    back = client.post(f"/api/journey/{sid}/go-to-step?step=1")
    assert back.status_code == 200
    assert back.json()["current_step"] == 1
    assert "bhasha" in back.json()["spoken_prompt_hindi"].lower()

    # Restart creates a fresh Step 1 session
    fresh = client.post("/api/journey/start?customer_id=C00098&restart=true")
    assert fresh.status_code == 200
    assert fresh.json()["session_id"] != sid
    assert fresh.json()["current_step"] == 1


def test_gnani_stt_and_tts_graceful_browser_fallback(monkeypatch):
    from backend.gnani_client import GnaniAPIError

    async def fail_stt(*args, **kwargs):
        raise GnaniAPIError("Prisma STT failed: HTTP 403 (cf-ray: test-ray-123)")

    async def fail_whisper(*args, **kwargs):
        raise GnaniAPIError("Groq Whisper unavailable")

    async def fail_tts(*args, **kwargs):
        raise GnaniAPIError("Timbre TTS failed: HTTP 403 (cf-ray: test-ray-456)")

    async def fail_edge(*args, **kwargs):
        raise GnaniAPIError("edge-tts unavailable")

    async def ok_whisper(*args, **kwargs):
        return {"text": "namaste from whisper", "raw": {}}

    async def ok_edge(*args, **kwargs):
        return b"ID3-fake-mp3-bytes"

    async def ok_chat(messages, system_prompt="", temperature=0.3):
        return {"text": "Namaste! Test reply.", "raw": {}}

    monkeypatch.setattr(voice_route, "transcribe_audio", fail_stt)
    monkeypatch.setattr(voice_route, "synthesize_speech", fail_tts)
    monkeypatch.setattr(voice_route, "chat_with_evon", ok_chat)

    # 1. Gnani blocked -> falls back seamlessly to Groq Whisper + edge-tts (MP3)
    monkeypatch.setattr(voice_route, "transcribe_with_groq_whisper", ok_whisper)
    monkeypatch.setattr(voice_route, "synthesize_with_edge_tts", ok_edge)

    r_chain = client.post(
        "/api/voice/process-audio",
        files={"audio_file": ("rec.webm", b"bytes", "audio/webm")},
        data={"customer_id": "C00098", "synthesize_audio": "true"},
    )
    assert r_chain.status_code == 200
    chain_body = r_chain.json()
    assert chain_body["user_transcript"] == "namaste from whisper"
    assert chain_body["stt_provider"] == "groq_whisper"
    assert chain_body["tts_provider"] == "edge_tts"
    assert chain_body["audio_format"] == "audio/mpeg"
    assert chain_body["audio_base64"] is not None

    # 2. Both Gnani and free fallbacks fail -> structured 503 browser_stt & browser TTS
    monkeypatch.setattr(voice_route, "transcribe_with_groq_whisper", fail_whisper)
    monkeypatch.setattr(voice_route, "synthesize_with_edge_tts", fail_edge)

    r_audio = client.post(
        "/api/voice/process-audio",
        files={"audio_file": ("rec.webm", b"bytes", "audio/webm")},
        data={"customer_id": "C00098", "synthesize_audio": "true"},
    )
    assert r_audio.status_code == 503
    audio_body = r_audio.json()
    assert audio_body["error"] == "stt_unavailable"
    assert audio_body["fallback"] == "browser_stt"
    assert "test-ray-123" in audio_body["detail"]

    r_stt = client.post(
        "/api/voice/stt",
        files={"audio_file": ("rec.webm", b"bytes", "audio/webm")},
        data={"language": "hi-IN"},
    )
    assert r_stt.status_code == 503
    assert r_stt.json()["fallback"] == "browser_stt"

    r_text = client.post(
        "/api/voice/process-text",
        json={"message": "hello", "customer_id": "C00098", "synthesize_audio": True},
    )
    assert r_text.status_code == 200
    text_body = r_text.json()
    assert text_body["audio_base64"] is None
    assert text_body["tts_provider"] == "browser"
    assert "test-ray-456" in text_body["latency"]["tts_error"]

    r_tts = client.post(
        "/api/voice/tts",
        data={"text": "namaste", "language": "hi-IN", "voice": "Nalini"},
    )
    assert r_tts.status_code == 200
    tts_body = r_tts.json()
    assert tts_body["audio_base64"] is None
    assert tts_body["tts_provider"] == "browser"


def test_gnani_check_includes_cf_ray():
    import httpx
    from backend.gnani_client import GnaniAPIError, _check

    req = httpx.Request("POST", "https://api.vachana.ai/api/v1/tts/inference")
    resp = httpx.Response(
        403,
        headers={"cf-ray": "abc123-SIN"},
        text="<html>Attention Required! | Cloudflare</html>",
        request=req,
    )
    try:
        _check(resp, "Timbre TTS")
        assert False, "Expected GnaniAPIError"
    except GnaniAPIError as e:
        assert "cf-ray: abc123-SIN" in str(e)


