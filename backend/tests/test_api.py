import asyncio
import os
from datetime import date, timedelta

import httpx
import pytest

os.environ["BHAJAN_FORCE_SQLITE"] = "1"

from backend import db, server  # noqa: E402


async def _req(method: str, path: str, **kwargs):
    transport = httpx.ASGITransport(app=server.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        return await ac.request(method, path, **kwargs)


@pytest.fixture(autouse=True)
def isolated_db(tmp_path):
    test_db = tmp_path / "test_bhajan.db"
    server.repo = db.SqliteDevRepository(db_path=test_db)
    server.admin_sessions.clear()


def test_public_bootstrap_and_calendar_slots():
    res = asyncio.run(_req("GET", "/api/bootstrap"))
    assert res.status_code == 200
    body = res.json()
    assert len(body["calendar_slots"]) >= 4
    assert len(body["gallery"]) == 6
    assert len(body["lyrics"]) >= 4
    assert len(body["seva_ledger"]) >= 2


def test_three_hour_conflict_guard_returns_409():
    conflict_date = (date.today() + timedelta(days=2)).isoformat()
    res = asyncio.run(
        _req(
            "POST",
            "/api/requests",
            json={
                "requester_name": "Test Conflict",
                "requester_email": "conflict@example.com",
                "phone": "9840000001",
                "concept_title": "Ayyappa Bhajans",
                "slot_date": conflict_date,
                "slot_time": "17:50",
                "venue": "Mylapore",
                "notes": "",
            },
        )
    )
    assert res.status_code == 409
    assert "3 hour" in res.json()["detail"].lower()


def test_admin_bearer_auth_and_approval_email_flow():
    # Unauthenticated admin snapshot rejected with 401
    unauth = asyncio.run(_req("GET", "/api/admin/snapshot"))
    assert unauth.status_code == 401

    # Wrong PIN rejected with 403 "Incorrect code"
    bad_login = asyncio.run(_req("POST", "/api/admin/login", json={"pin": "wrong123"}))
    assert bad_login.status_code == 403
    assert bad_login.json()["detail"] == "Incorrect code"

    # Valid PIN Share@1111 issues Bearer token
    good_login = asyncio.run(_req("POST", "/api/admin/login", json={"pin": "Share@1111"}))
    assert good_login.status_code == 200
    token = good_login.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # User submits request -> pending (slot turns Yellow / pending)
    free_date = (date.today() + timedelta(days=25)).isoformat()
    create_res = asyncio.run(
        _req(
            "POST",
            "/api/requests",
            json={
                "requester_name": "Sri Narayanan",
                "requester_email": "narayanan@example.com",
                "phone": "9840012345",
                "concept_title": "Radha Kalyanam",
                "slot_date": free_date,
                "slot_time": "18:00",
                "venue": "Kanchipuram Mandapam",
                "notes": "Full day utsavam",
            },
        )
    )
    assert create_res.status_code == 201
    req = create_res.json()
    assert req["status"] == "pending"
    assert req["payment_unlocked"] is False

    # Payment blocked before approval
    premature_pay = asyncio.run(
        _req("POST", f"/api/requests/{req['id']}/pay", json={"payment_mode": "UPI / QR", "payment_ref": "UTR123"})
    )
    assert premature_pay.status_code == 409

    # Administrator approves with custom Admin Note -> updates slot to confirmed, unlocks payment, logs SMTP attempt
    approve_res = asyncio.run(
        _req(
            "POST",
            f"/api/admin/requests/{req['id']}/approve",
            headers=headers,
            json={"admin_note": "Confirmed! Please arrange 2 mikes at Mandapam."},
        )
    )
    assert approve_res.status_code == 200
    app_data = approve_res.json()
    assert app_data["request"]["status"] == "approved"
    assert app_data["request"]["payment_unlocked"] is True
    assert app_data["request"]["admin_note"] == "Confirmed! Please arrange 2 mikes at Mandapam."
    assert app_data["smtp"]["smtp_status"] in ("sent", "skipped_unconfigured", "failed")

    # Calendar slot is now confirmed (Red)
    boot = asyncio.run(_req("GET", "/api/bootstrap")).json()
    slot = next(s for s in boot["calendar_slots"] if s["request_id"] == req["id"])
    assert slot["status"] == "confirmed"

    # Admin snapshot contains email log
    snap = asyncio.run(_req("GET", "/api/admin/snapshot", headers=headers)).json()
    assert any(lg["request_id"] == req["id"] for lg in snap["email_logs"])

    # Devotee completes unlocked payment
    pay_res = asyncio.run(
        _req("POST", f"/api/requests/{req['id']}/pay", json={"payment_mode": "UPI / QR", "payment_ref": "UTR998877"})
    )
    assert pay_res.status_code == 200
    assert pay_res.json()["paid"] is True
    assert pay_res.json()["status"] == "confirmed"

    # CSV export works with Bearer token
    csv_res = asyncio.run(_req("GET", "/api/admin/export?format=csv", headers=headers))
    assert csv_res.status_code == 200
    assert "REQUEST" in csv_res.text

    # JSON export works with Bearer token
    json_res = asyncio.run(_req("GET", "/api/admin/export?format=json", headers=headers))
    assert json_res.status_code == 200
    assert len(json_res.json()["requests"]) >= 1


def test_multipart_approval_email_builder():
    from backend.mailer import build_approval_email_bodies

    subject, plain_text, html_body = build_approval_email_bodies(
        requester_name="Sri Venkatraman",
        concept_title="Sastha Kalyanam",
        slot_date="2026-12-20",
        slot_time="18:00",
        venue="Kanchipuram Matam",
        request_code="REQ-900",
        admin_note="Please arrange 2 microphones.",
    )
    assert subject == "Bhajan Sankara — Request Approved: Sastha Kalyanam"
    assert "Sri Venkatraman" in plain_text
    assert "Please arrange 2 microphones." in plain_text
    assert "Payment Unlocked" in plain_text
    assert "Sri Venkatraman" in html_body
    assert "Please arrange 2 microphones." in html_body
    assert "Confirmed (Booked)" in html_body
