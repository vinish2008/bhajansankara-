"""
Bhajan Sankara — FastAPI Backend Server
- Public endpoints: /api/bootstrap, /api/requests, /api/requests/{id}/pay, /api/seva, /api/stream
- Constant-time OWNER_ADMIN_PIN verification (hmac.compare_digest) + Bearer token sessions
- Administrator endpoints (Bearer token required): /api/admin/snapshot, /api/admin/requests/{id}/approve,
  /api/admin/requests/{id}/reject, /api/admin/export, plus team publishing (/api/events, /api/gallery, /api/lyrics)
"""

from __future__ import annotations

import asyncio
import hmac
import json
import os
import secrets
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.db import (
    ConflictError,
    NotFoundError,
    ROOT_DIR,
    create_repository,
    export_ledger_csv,
    get_owner_pin,
)
from backend.mailer import send_approval_email

DIST_DIR = ROOT_DIR / "dist"
ASSETS_DIR = ROOT_DIR / "assets"

subscribers: set[asyncio.Queue[str]] = set()
admin_sessions: dict[str, float] = {}  # token -> expiry timestamp
SESSION_TTL_SECONDS = 60 * 60 * 8  # 8 hours
repo = None


async def broadcast_sync(reason: str) -> None:
    payload = json.dumps({"reason": reason})
    for q in list(subscribers):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global repo
    repo = create_repository()
    yield


app = FastAPI(title="Bhajan Sankara API", version="3.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "*",
        "http://localhost",
        "https://localhost",
        "capacitor://localhost",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_repo():
    global repo
    if repo is None:
        repo = create_repository()
    return repo


def _verify_pin_constant_time(candidate: str) -> bool:
    expected = get_owner_pin().encode("utf-8")
    provided = (candidate or "").strip().encode("utf-8")
    return hmac.compare_digest(provided, expected)


def _issue_admin_token() -> str:
    now = time.time()
    for tok in [k for k, exp in admin_sessions.items() if exp < now]:
        admin_sessions.pop(tok, None)
    token = secrets.token_urlsafe(32)
    admin_sessions[token] = now + SESSION_TTL_SECONDS
    return token


def require_admin_bearer(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Administrator authentication required")
    token = authorization[7:].strip()
    exp = admin_sessions.get(token)
    if not exp or exp < time.time():
        admin_sessions.pop(token, None)
        raise HTTPException(status_code=401, detail="Administrator session expired or invalid")
    return token


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------
class PublicRequestCreate(BaseModel):
    requester_name: str
    requester_email: str
    phone: str = ""
    concept_title: str
    slot_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    slot_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    venue: str = "To be finalized"
    notes: str = ""


class AdminLoginBody(BaseModel):
    pin: str


class AdminDecisionBody(BaseModel):
    admin_note: str = ""


class PaymentCompleteBody(BaseModel):
    payment_mode: str
    payment_ref: str = ""


class TeamEventCreate(BaseModel):
    code: str = ""
    title: str
    event_date_label: str
    venue: str
    program: str = "Sampradaya Bhajan"
    notes: str = ""


class TeamGalleryCreate(BaseModel):
    code: str = ""
    title: str
    category: str = "Studio Recording"
    location: str
    date_label: str = "Dec 2026"
    songs: str = ""
    description: str = ""
    image_url: str = "/assets/mahaperiyava-blessing.png"
    video_url: str = "/assets/bgm.mp3"


class TeamLyricCreate(BaseModel):
    code: str = ""
    title: str
    language: str
    metadata: str = "Traditional"
    lyrics_text: str


class SevaCreate(BaseModel):
    category: str
    amount: float = Field(..., gt=0)
    donor_name: str
    phone: str
    sankalpam: str = ""
    upi_txn_id: str


def _authorize_team_or_bearer(code: str, authorization: str | None) -> None:
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        exp = admin_sessions.get(token)
        if exp and exp >= time.time():
            return
    if not _verify_pin_constant_time(code):
        raise HTTPException(status_code=403, detail="Incorrect code")


# ---------------------------------------------------------------------------
# Public Endpoints
# ---------------------------------------------------------------------------
@app.api_route("/api/health", methods=["GET", "HEAD"])
def api_health(request: Request):
    if request.method == "HEAD":
        return Response(status_code=200)
    return {"ok": True, "db_mode": get_repo().mode}


@app.api_route("/", methods=["GET", "HEAD"])
def api_root(request: Request):
    if request.method == "HEAD":
        return Response(status_code=200)
    index_html = DIST_DIR / "index.html"
    if index_html.exists():
        return FileResponse(index_html)
    return JSONResponse(
        {"ok": True, "service": "Bhajan Sankara API", "db_mode": get_repo().mode},
        status_code=200,
    )


@app.get("/api/bootstrap")
def api_bootstrap():
    return get_repo().get_public_bootstrap()


@app.post("/api/requests", status_code=201)
async def api_create_request(body: PublicRequestCreate):
    try:
        created = get_repo().create_request(body.model_dump())
    except ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    await broadcast_sync("request_created")
    return created


@app.post("/api/requests/{req_id}/pay")
async def api_complete_payment(req_id: int, body: PaymentCompleteBody):
    try:
        updated = get_repo().complete_payment(req_id, body.payment_mode, body.payment_ref)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    await broadcast_sync("payment_completed")
    return updated


@app.post("/api/seva", status_code=201)
async def api_create_seva(body: SevaCreate):
    created = get_repo().create_seva(body.model_dump())
    await broadcast_sync("seva_created")
    return created


# ---------------------------------------------------------------------------
# Administrator Authentication & Portal Endpoints (Bearer Protected)
# ---------------------------------------------------------------------------
@app.post("/api/admin/login")
def api_admin_login(body: AdminLoginBody):
    if not _verify_pin_constant_time(body.pin):
        raise HTTPException(status_code=403, detail="Incorrect code")
    token = _issue_admin_token()
    return {"ok": True, "token": token, "expires_in": SESSION_TTL_SECONDS}


@app.post("/api/admin/logout")
def api_admin_logout(authorization: str | None = Header(default=None)):
    if authorization and authorization.startswith("Bearer "):
        admin_sessions.pop(authorization[7:].strip(), None)
    return {"ok": True}


@app.get("/api/admin/snapshot")
def api_admin_snapshot(_token: str = Depends(require_admin_bearer)):
    return get_repo().get_admin_snapshot()


@app.post("/api/admin/requests/{req_id}/approve")
async def api_admin_approve(
    req_id: int,
    body: AdminDecisionBody,
    _token: str = Depends(require_admin_bearer),
):
    r = get_repo()
    try:
        updated = r.approve_request(req_id, body.admin_note)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    smtp_result = send_approval_email(
        recipient_email=updated["requester_email"],
        requester_name=updated["requester_name"],
        concept_title=updated["concept_title"],
        slot_date=updated["slot_date"],
        slot_time=updated["slot_time"],
        venue=updated["venue"],
        request_code=updated["request_code"],
        admin_note=updated["admin_note"],
    )
    r.log_email_attempt(
        req_id=updated["id"],
        recipient=updated["requester_email"],
        subject=smtp_result["subject"],
        admin_note=updated["admin_note"],
        smtp_status=smtp_result["smtp_status"],
        error_detail=smtp_result["error_detail"],
    )
    await broadcast_sync("request_approved")
    return {"request": updated, "smtp": smtp_result}


@app.post("/api/admin/requests/{req_id}/reject")
async def api_admin_reject(
    req_id: int,
    body: AdminDecisionBody,
    _token: str = Depends(require_admin_bearer),
):
    try:
        updated = get_repo().reject_request(req_id, body.admin_note)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    await broadcast_sync("request_rejected")
    return {"request": updated}


@app.get("/api/admin/export")
def api_admin_export(
    format: str = Query("json", pattern="^(json|csv)$"),
    _token: str = Depends(require_admin_bearer),
):
    snap = get_repo().get_admin_snapshot()
    if format == "csv":
        return PlainTextResponse(
            content=export_ledger_csv(snap),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=bhajansankara_ledger.csv"},
        )
    return JSONResponse(
        content=jsonable_encoder(snap),
        headers={"Content-Disposition": "attachment; filename=bhajansankara_ledger.json"},
    )


# ---------------------------------------------------------------------------
# Team Publishing Endpoints (Protected by Share@1111 or Admin Bearer Token)
# ---------------------------------------------------------------------------
@app.post("/api/events", status_code=201)
async def api_create_event(body: TeamEventCreate, authorization: str | None = Header(default=None)):
    _authorize_team_or_bearer(body.code, authorization)
    created = get_repo().create_event(body.model_dump())
    await broadcast_sync("event_created")
    return created


@app.post("/api/gallery", status_code=201)
async def api_create_gallery(body: TeamGalleryCreate, authorization: str | None = Header(default=None)):
    _authorize_team_or_bearer(body.code, authorization)
    created = get_repo().create_gallery(body.model_dump())
    await broadcast_sync("gallery_created")
    return created


@app.post("/api/lyrics", status_code=201)
async def api_create_lyric(body: TeamLyricCreate, authorization: str | None = Header(default=None)):
    _authorize_team_or_bearer(body.code, authorization)
    created = get_repo().create_lyric(body.model_dump())
    await broadcast_sync("lyric_created")
    return created


@app.get("/api/stream")
async def api_stream():
    q: asyncio.Queue[str] = asyncio.Queue(maxsize=32)
    subscribers.add(q)

    async def event_gen():
        try:
            yield "event: connected\ndata: {}\n\n"
            while True:
                try:
                    data = await asyncio.wait_for(q.get(), timeout=20.0)
                    yield f"event: sync\ndata: {data}\n\n"
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        finally:
            subscribers.discard(q)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


# Static assets + Built React SPA
if ASSETS_DIR.exists():
    app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")

if (DIST_DIR / "assets").exists():
    app.mount("/dist-assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="dist-assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API route not found")
    if DIST_DIR.exists():
        candidate = (DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(DIST_DIR.resolve())):
            return FileResponse(candidate)
        index_html = DIST_DIR / "index.html"
        if index_html.exists():
            return FileResponse(index_html)
    return JSONResponse({"message": "Bhajan Sankara API running. Build React app with `npm run build`."}, status_code=200)


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8787"))
    uvicorn.run("backend.server:app", host="127.0.0.1", port=port, reload=False)
