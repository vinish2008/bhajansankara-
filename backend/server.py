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
import mimetypes
import os
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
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
from backend.mailer import (
    build_approval_email_bodies,
    build_seva_thankyou_email_bodies,
    deliver_raw_email,
)

DIST_DIR = ROOT_DIR / "dist"
ASSETS_DIR = ROOT_DIR / "assets"
UPLOAD_DIR = ROOT_DIR / "backend" / "uploads" / "gallery"
UPLOAD_CHUNK_BYTES = 1024 * 1024  # 1 MB streaming chunks
MAX_GALLERY_UPLOAD_BYTES = 500 * 1024 * 1024  # 500 MB limit
DB_BLOB_MAX_BYTES = 15 * 1024 * 1024  # Persist <= 15 MB directly in PostgreSQL BYTEA

subscribers: set[asyncio.Queue[str]] = set()
admin_sessions: dict[str, float] = {}  # token -> expiry timestamp
SESSION_TTL_SECONDS = 60 * 60 * 8  # 8 hours
repo = None
_outbox_flush_running = False


async def broadcast_sync(reason: str) -> None:
    payload = json.dumps({"reason": reason})
    for q in list(subscribers):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            pass


def _send_and_persist_outbox(
    reference_id: str,
    email_type: str,
    recipient_email: str,
    recipient_name: str,
    subject: str,
    plain_text: str,
    html_body: str,
) -> dict[str, object]:
    recipient = (recipient_email or "").strip()
    if not recipient:
        return {
            "sent": False,
            "smtp_status": "skipped_no_email",
            "subject": subject,
            "error_detail": "No recipient email address provided.",
            "provider_used": "",
        }

    r = get_repo()
    outbox_id = r.enqueue_outbox_email(
        reference_id=reference_id,
        recipient_email=recipient,
        recipient_name=recipient_name,
        subject=subject,
        html_body=html_body,
        email_type=email_type,
    )
    try:
        result = deliver_raw_email(
            recipient_email=recipient,
            recipient_name=recipient_name,
            subject=subject,
            html_body=html_body,
            plain_text=plain_text,
            log_ref=reference_id,
        )
    except Exception as exc:
        result = {
            "sent": False,
            "smtp_status": "failed",
            "subject": subject,
            "error_detail": str(exc),
            "provider_used": "",
        }
    r.mark_outbox_result(
        outbox_id=outbox_id,
        sent=bool(result.get("sent")),
        provider_used=str(result.get("provider_used") or ""),
        last_error=str(result.get("error_detail") or ""),
    )
    return result


def flush_email_outbox(limit: int = 5) -> int:
    r = get_repo()
    pending = r.list_pending_outbox_emails(limit=limit)
    sent_count = 0
    for row in pending:
        try:
            result = deliver_raw_email(
                recipient_email=row["recipient_email"],
                recipient_name=row.get("recipient_name") or "",
                subject=row["subject"],
                html_body=row["html_body"],
                plain_text="",
                log_ref=row["reference_id"],
            )
        except Exception as exc:
            result = {
                "sent": False,
                "smtp_status": "failed",
                "subject": row["subject"],
                "error_detail": str(exc),
                "provider_used": "",
            }
        r.mark_outbox_result(
            outbox_id=int(row["id"]),
            sent=bool(result.get("sent")),
            provider_used=str(result.get("provider_used") or ""),
            last_error=str(result.get("error_detail") or ""),
        )
        if result.get("sent"):
            sent_count += 1
    return sent_count


async def _flush_outbox_bg() -> None:
    global _outbox_flush_running
    if _outbox_flush_running:
        return
    _outbox_flush_running = True
    try:
        await asyncio.to_thread(flush_email_outbox, 5)
    except Exception:
        pass
    finally:
        _outbox_flush_running = False


def _schedule_outbox_flush() -> None:
    try:
        loop = asyncio.get_running_loop()
        if not _outbox_flush_running:
            loop.create_task(_flush_outbox_bg())
    except RuntimeError:
        pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global repo
    repo = create_repository()
    _schedule_outbox_flush()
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


@app.exception_handler(Exception)
async def _unhandled_exception_handler(_request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": str(exc)})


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
    media_type: str = "photo"
    is_visible: bool = True
    is_featured: bool = False
    display_order: int = 0


class TeamGalleryUpdate(BaseModel):
    code: str = ""
    title: str | None = None
    category: str | None = None
    location: str | None = None
    date_label: str | None = None
    songs: str | None = None
    description: str | None = None
    is_visible: bool | None = None
    is_featured: bool | None = None
    display_order: int | None = None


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
    donor_email: str = ""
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
    _schedule_outbox_flush()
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
    _schedule_outbox_flush()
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


@app.post("/api/seva", status_code=200)
async def api_create_seva(body: SevaCreate):
    created = get_repo().create_seva(body.model_dump())
    try:
        subject, plain_text, html_body = build_seva_thankyou_email_bodies(
            donor_name=created["donor_name"],
            category=created["category"],
            amount=float(created["amount"]),
            seva_code=created["seva_code"],
            upi_txn_id=created["upi_txn_id"],
            sankalpam=created.get("sankalpam") or "",
            seva_date=str(created.get("created_at") or "")[:10],
        )
        email_result = await asyncio.to_thread(
            _send_and_persist_outbox,
            created["seva_code"],
            "seva_thankyou",
            created.get("donor_email") or body.donor_email,
            created["donor_name"],
            subject,
            plain_text,
            html_body,
        )
    except Exception as exc:
        email_result = {
            "sent": False,
            "smtp_status": "error",
            "subject": "",
            "error_detail": str(exc),
            "provider_used": "",
        }
    await broadcast_sync("seva_created")
    return {**created, "email": email_result}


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

    subject, plain_text, html_body = build_approval_email_bodies(
        requester_name=updated["requester_name"],
        concept_title=updated["concept_title"],
        slot_date=updated["slot_date"],
        slot_time=updated["slot_time"],
        venue=updated["venue"],
        request_code=updated["request_code"],
        admin_note=updated["admin_note"],
    )
    smtp_result = await asyncio.to_thread(
        _send_and_persist_outbox,
        updated["request_code"],
        "approval",
        updated["requester_email"],
        updated["requester_name"],
        subject,
        plain_text,
        html_body,
    )
    r.log_email_attempt(
        req_id=updated["id"],
        recipient=updated["requester_email"],
        subject=str(smtp_result["subject"]),
        admin_note=updated["admin_note"],
        smtp_status=str(smtp_result["smtp_status"]),
        error_detail=str(smtp_result["error_detail"]),
    )
    await broadcast_sync("request_approved")
    return {"request": updated, "smtp": smtp_result}


@app.post("/api/requests/{request_id}/resend-email")
async def api_resend_approval_email(
    request_id: int,
    code: str = Query(default=""),
    x_team_code: str = Header(default=""),
    authorization: str | None = Header(default=None),
):
    _authorize_team_or_bearer(code or x_team_code, authorization)
    r = get_repo()
    try:
        req_item = r.get_request_by_id(request_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if req_item["status"] not in ("approved", "confirmed"):
        raise HTTPException(
            status_code=409,
            detail="Only approved or confirmed requests can resend an approval email.",
        )

    subject, plain_text, html_body = build_approval_email_bodies(
        requester_name=req_item["requester_name"],
        concept_title=req_item["concept_title"],
        slot_date=req_item["slot_date"],
        slot_time=req_item["slot_time"],
        venue=req_item["venue"],
        request_code=req_item["request_code"],
        admin_note=req_item.get("admin_note") or "",
    )
    smtp_result = await asyncio.to_thread(
        _send_and_persist_outbox,
        req_item["request_code"],
        "approval_resend",
        req_item["requester_email"],
        req_item["requester_name"],
        subject,
        plain_text,
        html_body,
    )
    r.log_email_attempt(
        req_id=req_item["id"],
        recipient=req_item["requester_email"],
        subject=str(smtp_result["subject"]),
        admin_note=req_item.get("admin_note") or "",
        smtp_status=str(smtp_result["smtp_status"]),
        error_detail=str(smtp_result["error_detail"]),
    )
    await broadcast_sync("email_resent")
    return {"request": req_item, "smtp": smtp_result}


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


def _iter_file_range(path: Path, start: int, length: int, chunk_size: int = UPLOAD_CHUNK_BYTES):
    with open(path, "rb") as fh:
        fh.seek(start)
        remaining = length
        while remaining > 0:
            chunk = fh.read(min(chunk_size, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def _parse_range_header(range_header: str | None, total: int) -> tuple[int, int] | None:
    if not range_header or not range_header.startswith("bytes=") or total <= 0:
        return None
    spec = range_header[6:].split(",")[0].strip()
    start_s, _, end_s = spec.partition("-")
    try:
        start = int(start_s) if start_s else 0
        end = int(end_s) if end_s else total - 1
        start = max(0, min(start, total - 1))
        end = max(start, min(end, total - 1))
        return start, end
    except ValueError:
        return None


@app.get("/api/gallery")
def api_list_gallery(
    include_hidden: bool = Query(default=False),
    authorization: str | None = Header(default=None),
    x_team_code: str = Header(default=""),
):
    if include_hidden:
        _authorize_team_or_bearer(x_team_code, authorization)
    return {"gallery": get_repo().list_gallery(include_hidden=include_hidden)}


@app.post("/api/gallery", status_code=201)
async def api_create_gallery(body: TeamGalleryCreate, authorization: str | None = Header(default=None)):
    _authorize_team_or_bearer(body.code, authorization)
    created = get_repo().create_gallery(body.model_dump())
    await broadcast_sync("gallery_created")
    return created


@app.post("/api/gallery/upload", status_code=201)
async def api_upload_gallery_media(
    file: UploadFile = File(...),
    code: str = Form(default=""),
    title: str = Form(default=""),
    category: str = Form(default="Maha Periyava Anusham"),
    location: str = Form(default="Chennai"),
    date_label: str = Form(default="Dec 2026"),
    songs: str = Form(default=""),
    description: str = Form(default=""),
    is_visible: bool = Form(default=True),
    is_featured: bool = Form(default=False),
    display_order: int = Form(default=0),
    authorization: str | None = Header(default=None),
):
    _authorize_team_or_bearer(code, authorization)

    raw_name = (file.filename or "upload.bin").strip()
    guessed_mime, _ = mimetypes.guess_type(raw_name)
    mime_type = (file.content_type or guessed_mime or "").lower().strip()
    ext = os.path.splitext(raw_name)[1].lower()
    is_video = mime_type.startswith("video/") or ext in (".mp4", ".mov", ".webm", ".m4v", ".3gp")
    is_image = mime_type.startswith("image/") or ext in (".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif")

    if not (is_video or is_image):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload JPG/PNG/WEBP photos or MP4/MOV/WEBM videos.",
        )

    if not mime_type or mime_type == "application/octet-stream":
        mime_type = guessed_mime or ("video/mp4" if is_video else "image/jpeg")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    safe_ext = ext if ext and len(ext) <= 10 and ext.startswith(".") else (".mp4" if is_video else ".jpg")
    dest_path = UPLOAD_DIR / f"{uuid4().hex}{safe_ext}"
    total_bytes = 0
    try:
        with open(dest_path, "wb") as out_file:
            while chunk := await file.read(UPLOAD_CHUNK_BYTES):
                total_bytes += len(chunk)
                if total_bytes > MAX_GALLERY_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="File exceeds 500 MB upload limit. Please trim or compress the video.",
                    )
                out_file.write(chunk)
        if total_bytes == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    if total_bytes <= DB_BLOB_MAX_BYTES:
        file_bytes = dest_path.read_bytes()
        dest_path.unlink(missing_ok=True)
        stored_file_path = ""
    else:
        file_bytes = b""
        stored_file_path = str(dest_path)

    resolved_title = title.strip() or os.path.splitext(raw_name)[0].replace("_", " ").replace("-", " ").strip() or "Bhajan Sankara Moment"
    try:
        created = get_repo().create_gallery_upload(
            payload={
                "title": resolved_title,
                "category": category,
                "location": location,
                "date_label": date_label,
                "songs": songs,
                "description": description,
                "media_type": "video" if is_video else "photo",
                "is_visible": is_visible,
                "is_featured": is_featured,
                "display_order": display_order,
            },
            file_bytes=file_bytes,
            mime_type=mime_type,
            file_name=raw_name,
            file_path=stored_file_path,
            file_size=total_bytes,
        )
    except Exception:
        if stored_file_path:
            Path(stored_file_path).unlink(missing_ok=True)
        raise
    await broadcast_sync("gallery_uploaded")
    return created


@app.api_route("/api/gallery/media/{gallery_id}", methods=["GET", "HEAD"])
def api_get_gallery_media(gallery_id: int, request: Request):
    media = get_repo().get_gallery_media(gallery_id)
    if not media:
        raise HTTPException(status_code=404, detail="Media file not found")

    disk_path_str = media.get("file_path") or ""
    disk_path = Path(disk_path_str) if disk_path_str else None
    has_disk_file = bool(disk_path and disk_path.is_file())
    data = b"" if has_disk_file else (media.get("data") or b"")
    total = disk_path.stat().st_size if has_disk_file else len(data)
    if total <= 0:
        raise HTTPException(status_code=404, detail="Media file not found")

    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=31536000",
        "Content-Disposition": f'inline; filename="{media["file_name"]}"',
    }

    if request.method == "HEAD":
        headers["Content-Length"] = str(total)
        return Response(status_code=200, media_type=media["mime_type"], headers=headers)

    byte_range = _parse_range_header(request.headers.get("range"), total)
    if byte_range:
        start, end = byte_range
        length = end - start + 1
        headers["Content-Range"] = f"bytes {start}-{end}/{total}"
        headers["Content-Length"] = str(length)
        if has_disk_file:
            return StreamingResponse(
                _iter_file_range(disk_path, start, length),
                status_code=206,
                media_type=media["mime_type"],
                headers=headers,
            )
        return Response(content=data[start : end + 1], status_code=206, media_type=media["mime_type"], headers=headers)

    headers["Content-Length"] = str(total)
    if has_disk_file:
        return StreamingResponse(
            _iter_file_range(disk_path, 0, total),
            status_code=200,
            media_type=media["mime_type"],
            headers=headers,
        )
    return Response(content=data, status_code=200, media_type=media["mime_type"], headers=headers)


@app.patch("/api/gallery/{gallery_id}")
async def api_update_gallery(
    gallery_id: int,
    body: TeamGalleryUpdate,
    authorization: str | None = Header(default=None),
):
    _authorize_team_or_bearer(body.code, authorization)
    patch = body.model_dump(exclude={"code"}, exclude_none=True)
    try:
        updated = get_repo().update_gallery(gallery_id, patch)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    await broadcast_sync("gallery_updated")
    return updated


@app.delete("/api/gallery/{gallery_id}")
async def api_delete_gallery(
    gallery_id: int,
    code: str = Query(default=""),
    x_team_code: str = Header(default=""),
    authorization: str | None = Header(default=None),
):
    _authorize_team_or_bearer(code or x_team_code, authorization)
    try:
        get_repo().delete_gallery(gallery_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    await broadcast_sync("gallery_deleted")
    return {"ok": True, "deleted_id": gallery_id}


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
