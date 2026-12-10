"""
Bhajan Sankara — Database Layer (PostgreSQL primary + SQLite dev fallback)
Manages requests, calendar_slots, approval_email_logs, events, gallery, lyrics, and seva_ledger.
"""

from __future__ import annotations

import csv
import io
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BACKEND_DIR / "schema.sql"
SQLITE_PATH = BACKEND_DIR / "bhajansankara_dev.db"

load_dotenv(ROOT_DIR / ".env")


class ConflictError(Exception):
    """Raised when a booking violates the ±3 hour buffer or state rule."""


class AuthCodeError(Exception):
    """Raised when the administrator PIN / passcode is invalid."""


class NotFoundError(Exception):
    """Raised when a requested record does not exist."""


def get_owner_pin() -> str:
    return os.getenv("OWNER_ADMIN_PIN", "Share@1111")


def is_postgres_configured(database_url: str | None = None) -> bool:
    url = (database_url if database_url is not None else os.getenv("DATABASE_URL", "")).strip()
    if not url or "USER:PASSWORD@HOST" in url:
        return False
    return url.startswith("postgresql://") or url.startswith("postgres://")


def _time_to_minutes(hhmm: str) -> int:
    parts = hhmm.strip().split(":")
    return int(parts[0]) * 60 + int(parts[1])


def _format_time_12h(hhmm: str) -> str:
    mins = _time_to_minutes(hhmm)
    h24, m = divmod(mins, 60)
    suffix = "PM" if h24 >= 12 else "AM"
    h12 = 12 if h24 % 12 == 0 else h24 % 12
    return f"{h12}:{m:02d} {suffix}"


def _format_date_label(date_str: str, time_str: str) -> str:
    dt = datetime.strptime(date_str, "%Y-%m-%d")
    return f"{dt.strftime('%d %b %Y')} • {_format_time_12h(time_str)}"


def _seed_payloads() -> dict[str, list[dict[str, Any]]]:
    today = date.today()
    d1 = (today + timedelta(days=2)).isoformat()
    d2 = (today + timedelta(days=5)).isoformat()
    d3 = (today + timedelta(days=9)).isoformat()
    d4 = (today + timedelta(days=14)).isoformat()
    d5 = (today + timedelta(days=19)).isoformat()

    return {
        "requests": [
            {
                "request_code": "REQ-301",
                "requester_name": "Sri Thyagaraja Seva Samithi",
                "requester_email": "samithi@example.org",
                "phone": "+91 98400 11201",
                "concept_title": "Sampradaya Bhajan — Margazhi Nama Sankirtanam",
                "slot_date": d1,
                "slot_time": "18:00",
                "venue": "Narada Gana Sabha Mini Hall, Alwarpet, Chennai",
                "notes": "Evening Divyanama & Unchavritti offering.",
                "admin_note": "Confirmed with 5-member ensemble.",
                "status": "confirmed",
                "payment_unlocked": True,
                "payment_mode": "Bank NEFT",
                "payment_ref": "NEFT-88412031",
                "paid": True,
            },
            {
                "request_code": "REQ-302",
                "requester_name": "Kanchi Ayyappa Bhakta Mandali",
                "requester_email": "mandali@example.org",
                "phone": "+91 98402 33110",
                "concept_title": "Sastha Kalyanam — Maha Sastha Preethi",
                "slot_date": d2,
                "slot_time": "09:00",
                "venue": "Sri Sankara Matam Mandapam, Kanchipuram",
                "notes": "Morning Sastha Kalyana Vaibhavam.",
                "admin_note": "Confirmed morning session.",
                "status": "confirmed",
                "payment_unlocked": True,
                "payment_mode": "UPI / QR",
                "payment_ref": "UPI-55201944",
                "paid": True,
            },
            {
                "request_code": "REQ-303",
                "requester_name": "Dakshina Bhajana Sabha",
                "requester_email": "sabha@example.org",
                "phone": "+91 98409 77412",
                "concept_title": "Radha Kalyanam — Ashtapadi Mahotsavam",
                "slot_date": d3,
                "slot_time": "17:30",
                "venue": "Vani Mahal Auditorium, T. Nagar, Chennai",
                "notes": "Ashtapadi & Radha Madhava Kalyanam.",
                "admin_note": "Confirmed Sabha slot.",
                "status": "confirmed",
                "payment_unlocked": True,
                "payment_mode": "Bank NEFT",
                "payment_ref": "NEFT-90127451",
                "paid": True,
            },
            {
                "request_code": "REQ-401",
                "requester_name": "Smt. Meenakshi Sundaram",
                "requester_email": "meenakshi.devotee@example.com",
                "phone": "+91 98401 44210",
                "concept_title": "Ayyappa Bhajans — Irumudi Kettu Pooja",
                "slot_date": d4,
                "slot_time": "18:00",
                "venue": "14, East Mada Street, Mylapore, Chennai",
                "notes": "Evening bhajan with 40 devotees & Annadhanam.",
                "admin_note": "",
                "status": "pending",
                "payment_unlocked": False,
                "payment_mode": None,
                "payment_ref": "",
                "paid": False,
            },
            {
                "request_code": "REQ-402",
                "requester_name": "Sri Raghavan Iyer",
                "requester_email": "raghavan.kanchi@example.com",
                "phone": "+91 94442 77815",
                "concept_title": "Sampradaya Bhajans — Anusham Guru Vandana",
                "slot_date": d5,
                "slot_time": "09:30",
                "venue": "Sri Kamakshi Amman Temple Mandapam, Kanchipuram",
                "notes": "Anusham Nakshatram special Unchavritti.",
                "admin_note": "",
                "status": "pending",
                "payment_unlocked": False,
                "payment_mode": None,
                "payment_ref": "",
                "paid": False,
            },
        ],
        "gallery": [
            {
                "title": "Sri Kanchi Mahaperiyava Blessing — Guru Vandana",
                "category": "Studio Recording",
                "location": "Sankara Acoustic Studio, Mylapore, Chennai",
                "date_label": "Nov 2026 • 14:20",
                "songs": "Jaya Jaya Sankara, Mooshika Vahana, Sri Kamakshi Suprabhatam",
                "description": "Nattai & Arabhi — Live Mridangam, Harmonium & Chipla.",
                "image_url": "/assets/mahaperiyava-blessing.png",
                "video_url": "/assets/bgm.mp3",
            },
            {
                "title": "Kanchipuram Temple — Pradosha Divyanama",
                "category": "Live Performance",
                "location": "Kanchipuram Temple Mandapam, Tamil Nadu",
                "date_label": "Oct 2026 • 28:45",
                "songs": "Hara Hara Sankara, Kamakshi Karuna Katakshi",
                "description": "Kalyani & Mohanam — Open temple courtyard offering.",
                "image_url": "/assets/kanchi-temple.png",
                "video_url": "/assets/bgm.mp3",
            },
            {
                "title": "Kanchi Tank Acharyas — Sastha Preethi Bhajan",
                "category": "Live Performance",
                "location": "Sri Dharma Sastha Sabha, Palakkad",
                "date_label": "Sep 2026 • 36:10",
                "songs": "Pamba Ganapathi, Sastha Mangalam",
                "description": "Madhyamavati & Revathi — Kerala-Tamil Sampradaya rendition.",
                "image_url": "/assets/kanchi-tank-acharyas.jpg",
                "video_url": "/assets/bgm.mp3",
            },
            {
                "title": "Sri Kanchi Kamakshi Amman — Ashtapadi Recital",
                "category": "Studio Recording",
                "location": "Bhajan Sankara Heritage Room, West Mambalam",
                "date_label": "Aug 2026 • 18:05",
                "songs": "Chandana Charchita, Kshemam Kuru Gopala",
                "description": "Kambhoji & Yaman — Jayadeva Ashtapadi in traditional ekam.",
                "image_url": "/assets/kamakshi-mahaperiyava.png",
                "video_url": "/assets/bgm.mp3",
            },
            {
                "title": "Mahaperiyava & Kamakshi — Annadhanam Sankirtanam",
                "category": "Seva Gathering",
                "location": "Sri Sankara Matam, Kanchipuram",
                "date_label": "Jul 2026 • 22:30",
                "songs": "Maitrim Bhajata, Mangala Aarathi",
                "description": "Evening nama sankirtanam preceding Annadhanam prasadam.",
                "image_url": "/assets/mahaperiyava-kamakshi.png",
                "video_url": "/assets/bgm.mp3",
            },
            {
                "title": "Adi Shankara Parampara — Vedanta & Bhajan Heritage",
                "category": "Heritage Archive",
                "location": "Kalady & Kanchi Lineage Tribute",
                "date_label": "Jun 2026 • 19:40",
                "songs": "Guru Ashtakam, Thodaya Mangalam",
                "description": "Classical guru parampara tribute for next-gen learners.",
                "image_url": "/assets/adi-shankara.avif",
                "video_url": "/assets/bgm.mp3",
            },
        ],
        "lyrics": [
            {
                "title": "Maitrim Bhajata (Peace & Universal Amity)",
                "language": "Sanskrit",
                "metadata": "Guru / Mahaperiyava • Ragamalika • Adi",
                "lyrics_text": "Pallavi Cue: Maitrim Bhajata Akhila Hrijjetrim\nChitta Shuddhi & Universal Harmony Benediction\n\nRagam Sequence:\n• Stanza 1 — Yaman Kalyani\n• Stanza 2 — Kapi (Madhyama Kala Namavali)",
            },
            {
                "title": "Sri Kamakshi Guru Vandana Keerthanam",
                "language": "Tamil",
                "metadata": "Devi / Kamakshi • Kharaharapriya • Adi",
                "lyrics_text": "பல்லவி:\nகாஞ்சி வாழ் காமாக்ஷி கருணை பொழி தாயே\nகாலமெல்லாம் உன் நாமம் பாடும் வரம் தாயே\n\nஅனுபல்லவி:\nமஹாபெரியவா திருவடி நிழலிலே\nமங்கல பஜனை இசை மலரட்டுமே",
            },
            {
                "title": "Sri Sastha Mangala Namavali",
                "language": "Sanskrit / Hindi",
                "metadata": "Ayyappa / Sastha • Madhyamavati • Adi",
                "lyrics_text": "Dhyana Cue:\nॐ Bhootanatha Sadananda Sarva Bhoota Dayapara\n\nNamavali Sequence:\n• Swamiye Saranam Ayyappa\n• Harihara Putraya Namah\n• Pamba Vasa Mangala Aarathi",
            },
            {
                "title": "Sri Shankara Guru Ashtakam",
                "language": "Sanskrit / Hindi",
                "metadata": "Guru / Mahaperiyava • Mohanam • Adi",
                "lyrics_text": "नमामि शङ्कराचार्यं करुणाकरं सद्गुरुम् ।\nकाञ्चीपीठनिवासिनं नमाम्यहं जगद्गुरुम् ॥\n\nदोहा / नाम-संकीर्तन:\nसद्गुरु शङ्कर नाम जपो मन,\nभक्ति सुधा से जीवन पावन।",
            },
        ],
        "seva_ledger": [
            {
                "seva_code": "SEVA-201",
                "category": "Annadhanam & Makkal Seva Sangam",
                "amount": 2501.00,
                "donor_name": "Sri Balasubramanian Family",
                "phone": "+91 98405 11920",
                "sankalpam": "Gothram: Bharadwaja • Nakshatram: Rohini • Sastha Preethi Annadhanam",
                "upi_txn_id": "UPI-6341890211",
            },
            {
                "seva_code": "SEVA-202",
                "category": "Bhajan Instruments Purchase Fund",
                "amount": 5001.00,
                "donor_name": "Smt. Janaki Krishnan",
                "phone": "+91 94440 22814",
                "sankalpam": "Gothram: Kaundinya • Nakshatram: Anusham • Concert Mridangam & Chipla set",
                "upi_txn_id": "UPI-6341778420",
            },
        ],
    }


def _serialize_row(r: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in r.items():
        if isinstance(v, datetime):
            out[k] = v.isoformat()
        elif isinstance(v, date):
            out[k] = v.isoformat()
        elif k == "amount" and v is not None:
            out[k] = float(v)
        else:
            out[k] = v
    return out


def _row_to_request(r: dict[str, Any]) -> dict[str, Any]:
    s_date = r["slot_date"]
    if isinstance(s_date, (date, datetime)):
        s_date = s_date.strftime("%Y-%m-%d")
    s_time = str(r["slot_time"])[:5]
    created_at = r.get("created_at")
    if isinstance(created_at, datetime):
        created_at = created_at.isoformat()
    approved_at = r.get("approved_at")
    if isinstance(approved_at, datetime):
        approved_at = approved_at.isoformat()
    return {
        "id": r["id"],
        "request_code": r["request_code"],
        "requester_name": r["requester_name"],
        "requester_email": r["requester_email"],
        "phone": r.get("phone") or "",
        "concept_title": r["concept_title"],
        "slot_date": s_date,
        "slot_time": s_time,
        "venue": r["venue"],
        "notes": r.get("notes") or "",
        "admin_note": r.get("admin_note") or "",
        "status": r["status"],
        "payment_unlocked": bool(r.get("payment_unlocked")),
        "payment_mode": r.get("payment_mode"),
        "payment_ref": r.get("payment_ref") or "",
        "paid": bool(r.get("paid")),
        "created_at": str(created_at or ""),
        "approved_at": str(approved_at or "") if approved_at else None,
    }


def _row_to_slot(r: dict[str, Any]) -> dict[str, Any]:
    s_date = r["slot_date"]
    if isinstance(s_date, (date, datetime)):
        s_date = s_date.strftime("%Y-%m-%d")
    return {
        "id": r["id"],
        "slot_date": s_date,
        "slot_time": str(r["slot_time"])[:5],
        "status": r["status"],
        "request_id": r.get("request_id"),
    }


def _row_to_gallery(r: dict[str, Any]) -> dict[str, Any]:
    row = _serialize_row(dict(r))
    media_type = row.get("media_type") or "photo"
    if media_type not in ("photo", "video"):
        media_type = "photo"
    return {
        "id": row["id"],
        "title": row["title"],
        "category": row.get("category") or "Studio Recording",
        "location": row.get("location") or "",
        "date_label": row.get("date_label") or "",
        "songs": row.get("songs") or "",
        "description": row.get("description") or "",
        "image_url": row.get("image_url") or "",
        "video_url": row.get("video_url") or "",
        "media_type": media_type,
        "is_visible": bool(row.get("is_visible", True)),
        "is_featured": bool(row.get("is_featured", False)),
        "display_order": int(row.get("display_order") or 0),
        "created_at": str(row.get("created_at") or ""),
    }


class PostgresRepository:
    mode = "postgresql"

    def __init__(self, dsn: str):
        import psycopg
        from psycopg.rows import dict_row

        self._psycopg = psycopg
        self._dict_row = dict_row
        self.dsn = dsn
        self.init_schema_and_seed()

    def _connect(self):
        return self._psycopg.connect(self.dsn, row_factory=self._dict_row)

    def init_schema_and_seed(self) -> None:
        ddl = SCHEMA_PATH.read_text(encoding="utf-8")
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(ddl)
                cur.execute("ALTER TABLE gallery ADD COLUMN IF NOT EXISTS media_type VARCHAR(20) NOT NULL DEFAULT 'photo'")
                cur.execute("ALTER TABLE gallery ADD COLUMN IF NOT EXISTS is_visible BOOLEAN NOT NULL DEFAULT TRUE")
                cur.execute("ALTER TABLE gallery ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE")
                cur.execute("ALTER TABLE gallery ADD COLUMN IF NOT EXISTS display_order INT NOT NULL DEFAULT 0")
                cur.execute("ALTER TABLE gallery_media ALTER COLUMN file_size TYPE BIGINT")
                cur.execute("ALTER TABLE gallery_media ADD COLUMN IF NOT EXISTS file_path TEXT DEFAULT ''")
                cur.execute("ALTER TABLE seva_ledger ADD COLUMN IF NOT EXISTS donor_email TEXT DEFAULT ''")
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS email_outbox (
                        id SERIAL PRIMARY KEY,
                        reference_id TEXT NOT NULL,
                        recipient_email TEXT NOT NULL,
                        recipient_name TEXT NOT NULL DEFAULT '',
                        subject TEXT NOT NULL,
                        html_body TEXT NOT NULL,
                        email_type VARCHAR(40) NOT NULL DEFAULT 'approval',
                        status VARCHAR(20) NOT NULL DEFAULT 'pending',
                        attempts INT NOT NULL DEFAULT 0,
                        last_error TEXT DEFAULT '',
                        provider_used VARCHAR(40) DEFAULT '',
                        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
                        sent_at TIMESTAMP NULL
                    )
                    """
                )
                cur.execute("SELECT COUNT(*) AS c FROM requests")
                if cur.fetchone()["c"] == 0:
                    seeds = _seed_payloads()
                    for item in seeds["requests"]:
                        cur.execute(
                            """
                            INSERT INTO requests
                              (request_code, requester_name, requester_email, phone, concept_title,
                               slot_date, slot_time, venue, notes, admin_note, status,
                               payment_unlocked, payment_mode, payment_ref, paid)
                            VALUES (%s, %s, %s, %s, %s, %s::date, %s::time, %s, %s, %s, %s, %s, %s, %s, %s)
                            RETURNING id
                            """,
                            (
                                item["request_code"],
                                item["requester_name"],
                                item["requester_email"],
                                item["phone"],
                                item["concept_title"],
                                item["slot_date"],
                                item["slot_time"],
                                item["venue"],
                                item["notes"],
                                item["admin_note"],
                                item["status"],
                                item["payment_unlocked"],
                                item["payment_mode"],
                                item["payment_ref"],
                                item["paid"],
                            ),
                        )
                        req_id = cur.fetchone()["id"]
                        slot_status = "confirmed" if item["status"] in ("approved", "confirmed") else "pending"
                        cur.execute(
                            """
                            INSERT INTO calendar_slots (slot_date, slot_time, status, request_id)
                            VALUES (%s::date, %s::time, %s, %s)
                            ON CONFLICT (slot_date, slot_time) DO UPDATE
                              SET status = EXCLUDED.status, request_id = EXCLUDED.request_id
                            """,
                            (item["slot_date"], item["slot_time"], slot_status, req_id),
                        )
                        if slot_status == "confirmed":
                            cur.execute(
                                """
                                INSERT INTO events (title, event_date_label, venue, program, notes, source_request_id)
                                VALUES (%s, %s, %s, %s, %s, %s)
                                """,
                                (
                                    item["concept_title"],
                                    _format_date_label(item["slot_date"], item["slot_time"]),
                                    item["venue"],
                                    item["concept_title"].split("—")[0].strip(),
                                    item["notes"],
                                    req_id,
                                ),
                            )
                    for g in seeds["gallery"]:
                        cur.execute(
                            """
                            INSERT INTO gallery (title, category, location, date_label, songs, description, image_url, video_url)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                            """,
                            (g["title"], g["category"], g["location"], g["date_label"], g["songs"], g["description"], g["image_url"], g["video_url"]),
                        )
                    for lyr in seeds["lyrics"]:
                        cur.execute(
                            "INSERT INTO lyrics (title, language, metadata, lyrics_text) VALUES (%s, %s, %s, %s)",
                            (lyr["title"], lyr["language"], lyr["metadata"], lyr["lyrics_text"]),
                        )
                    for sv in seeds["seva_ledger"]:
                        cur.execute(
                            """
                            INSERT INTO seva_ledger (seva_code, category, amount, donor_name, phone, sankalpam, upi_txn_id)
                            VALUES (%s, %s, %s, %s, %s, %s, %s)
                            """,
                            (sv["seva_code"], sv["category"], sv["amount"], sv["donor_name"], sv["phone"], sv["sankalpam"], sv["upi_txn_id"]),
                        )
            conn.commit()

    def get_public_bootstrap(self) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM calendar_slots ORDER BY slot_date ASC, slot_time ASC")
                slots = [_row_to_slot(r) for r in cur.fetchall()]
                cur.execute("SELECT * FROM requests ORDER BY id DESC")
                reqs = [_row_to_request(r) for r in cur.fetchall()]
                cur.execute("SELECT * FROM events ORDER BY id DESC")
                evts = [_serialize_row(dict(r)) for r in cur.fetchall()]
                cur.execute(
                    "SELECT * FROM gallery WHERE is_visible = TRUE ORDER BY is_featured DESC, display_order ASC, id ASC"
                )
                gal = [_row_to_gallery(r) for r in cur.fetchall()]
                cur.execute("SELECT * FROM lyrics ORDER BY id DESC")
                lyr = [_serialize_row(dict(r)) for r in cur.fetchall()]
                cur.execute("SELECT * FROM seva_ledger ORDER BY id DESC")
                seva = [_serialize_row(dict(r)) for r in cur.fetchall()]
        return {
            "db_mode": self.mode,
            "calendar_slots": slots,
            "public_requests": [
                {
                    "id": r["id"],
                    "request_code": r["request_code"],
                    "requester_name": r["requester_name"],
                    "concept_title": r["concept_title"],
                    "slot_date": r["slot_date"],
                    "slot_time": r["slot_time"],
                    "venue": r["venue"],
                    "status": r["status"],
                    "admin_note": r["admin_note"],
                    "payment_unlocked": r["payment_unlocked"],
                    "payment_mode": r["payment_mode"],
                    "payment_ref": r["payment_ref"],
                    "paid": r["paid"],
                }
                for r in reqs
            ],
            "events": evts,
            "gallery": gal,
            "lyrics": lyr,
            "seva_ledger": seva,
        }

    def get_admin_snapshot(self) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM requests ORDER BY id DESC")
                reqs = [_row_to_request(r) for r in cur.fetchall()]
                cur.execute("SELECT * FROM approval_email_logs ORDER BY id DESC LIMIT 50")
                logs = [_serialize_row(dict(r)) for r in cur.fetchall()]
                cur.execute("SELECT * FROM seva_ledger ORDER BY id DESC")
                seva = [_serialize_row(dict(r)) for r in cur.fetchall()]
        return {"requests": reqs, "email_logs": logs, "seva_ledger": seva}

    def create_request(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT request_code, slot_time, concept_title
                    FROM requests
                    WHERE slot_date = %s::date
                      AND status != 'rejected'
                      AND ABS(EXTRACT(EPOCH FROM (slot_time - %s::time))) < 10800
                    LIMIT 1
                    """,
                    (payload["slot_date"], payload["slot_time"]),
                )
                overlap = cur.fetchone()
                if overlap:
                    t_str = str(overlap["slot_time"])[:5]
                    raise ConflictError(
                        f"±3 hour time-buffer conflict: '{overlap['concept_title']}' already occupies "
                        f"{_format_time_12h(t_str)} ({t_str}) on {payload['slot_date']}."
                    )

                req_code = f"REQ-{datetime.now().strftime('%H%M%S')[-4:]}-{os.urandom(1).hex().upper()}"
                cur.execute(
                    """
                    INSERT INTO requests
                      (request_code, requester_name, requester_email, phone, concept_title,
                       slot_date, slot_time, venue, notes, status, payment_unlocked, paid)
                    VALUES (%s, %s, %s, %s, %s, %s::date, %s::time, %s, %s, 'pending', FALSE, FALSE)
                    RETURNING *
                    """,
                    (
                        req_code,
                        payload["requester_name"].strip(),
                        payload["requester_email"].strip(),
                        (payload.get("phone") or "").strip(),
                        payload["concept_title"].strip(),
                        payload["slot_date"],
                        payload["slot_time"],
                        payload["venue"].strip(),
                        (payload.get("notes") or "").strip(),
                    ),
                )
                created = _row_to_request(cur.fetchone())
                cur.execute(
                    """
                    INSERT INTO calendar_slots (slot_date, slot_time, status, request_id)
                    VALUES (%s::date, %s::time, 'pending', %s)
                    ON CONFLICT (slot_date, slot_time) DO UPDATE
                      SET status = 'pending', request_id = EXCLUDED.request_id, updated_at = NOW()
                    """,
                    (created["slot_date"], created["slot_time"], created["id"]),
                )
            conn.commit()
        return created

    def approve_request(self, req_id: int, admin_note: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT * FROM requests WHERE id = %s FOR UPDATE", (req_id,))
                    row = cur.fetchone()
                    if not row:
                        raise NotFoundError("Request not found")
                    cur.execute(
                        """
                        UPDATE requests
                        SET status = 'approved',
                            admin_note = %s,
                            payment_unlocked = TRUE,
                            approved_at = NOW()
                        WHERE id = %s
                        RETURNING *
                        """,
                        (admin_note.strip(), req_id),
                    )
                    updated = _row_to_request(cur.fetchone())
                    cur.execute(
                        """
                        INSERT INTO calendar_slots (slot_date, slot_time, status, request_id)
                        VALUES (%s::date, %s::time, 'confirmed', %s)
                        ON CONFLICT (slot_date, slot_time) DO UPDATE
                          SET status = 'confirmed', request_id = EXCLUDED.request_id, updated_at = NOW()
                        """,
                        (updated["slot_date"], updated["slot_time"], req_id),
                    )
                    cur.execute("SELECT id FROM events WHERE source_request_id = %s", (req_id,))
                    if not cur.fetchone():
                        cur.execute(
                            """
                            INSERT INTO events (title, event_date_label, venue, program, notes, source_request_id)
                            VALUES (%s, %s, %s, %s, %s, %s)
                            """,
                            (
                                updated["concept_title"],
                                _format_date_label(updated["slot_date"], updated["slot_time"]),
                                updated["venue"],
                                updated["concept_title"].split("—")[0].strip(),
                                updated["admin_note"] or updated["notes"],
                                req_id,
                            ),
                        )
        return updated

    def log_email_attempt(self, req_id: int, recipient: str, subject: str, admin_note: str, smtp_status: str, error_detail: str) -> None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO approval_email_logs (request_id, recipient_email, subject, admin_note, smtp_status, error_detail)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (req_id, recipient, subject, admin_note, smtp_status, error_detail),
                )
            conn.commit()

    def enqueue_outbox_email(
        self,
        reference_id: str,
        recipient_email: str,
        recipient_name: str,
        subject: str,
        html_body: str,
        email_type: str = "approval",
    ) -> int:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO email_outbox
                      (reference_id, recipient_email, recipient_name, subject, html_body, email_type, status, attempts)
                    VALUES (%s, %s, %s, %s, %s, %s, 'pending', 0)
                    RETURNING id
                    """,
                    (reference_id, recipient_email, recipient_name, subject, html_body, email_type),
                )
                outbox_id = int(cur.fetchone()["id"])
            conn.commit()
        return outbox_id

    def mark_outbox_result(
        self,
        outbox_id: int,
        sent: bool,
        provider_used: str = "",
        last_error: str = "",
    ) -> None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                if sent:
                    cur.execute(
                        """
                        UPDATE email_outbox
                        SET status = 'sent',
                            attempts = attempts + 1,
                            provider_used = %s,
                            last_error = '',
                            sent_at = NOW()
                        WHERE id = %s
                        """,
                        (provider_used, outbox_id),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE email_outbox
                        SET status = 'failed',
                            attempts = attempts + 1,
                            provider_used = %s,
                            last_error = %s
                        WHERE id = %s
                        """,
                        (provider_used, last_error, outbox_id),
                    )
            conn.commit()

    def list_pending_outbox_emails(self, limit: int = 5) -> list[dict[str, Any]]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT * FROM email_outbox
                    WHERE status IN ('pending', 'failed') AND attempts < 8
                    ORDER BY id ASC
                    LIMIT %s
                    """,
                    (limit,),
                )
                return [_serialize_row(dict(r)) for r in cur.fetchall()]

    def reject_request(self, req_id: int, admin_note: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT * FROM requests WHERE id = %s FOR UPDATE", (req_id,))
                    if not cur.fetchone():
                        raise NotFoundError("Request not found")
                    cur.execute(
                        "UPDATE requests SET status = 'rejected', admin_note = %s, payment_unlocked = FALSE, paid = FALSE WHERE id = %s RETURNING *",
                        (admin_note.strip(), req_id),
                    )
                    updated = _row_to_request(cur.fetchone())
                    cur.execute("DELETE FROM calendar_slots WHERE request_id = %s", (req_id,))
        return updated

    def get_request_by_id(self, req_id: int) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM requests WHERE id = %s", (req_id,))
                row = cur.fetchone()
                if not row:
                    raise NotFoundError("Request not found")
                return _row_to_request(row)

    def complete_payment(self, req_id: int, payment_mode: str, payment_ref: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM requests WHERE id = %s", (req_id,))
                row = cur.fetchone()
                if not row:
                    raise NotFoundError("Request not found")
                if not row["payment_unlocked"] and row["status"] not in ("approved", "confirmed"):
                    raise ConflictError("Payment is locked until the Administrator approves this request.")
                ref = payment_ref.strip() or ("At-Venue Dakshina" if payment_mode == "At-Venue" else f"REF-{os.urandom(3).hex().upper()}")
                cur.execute(
                    """
                    UPDATE requests
                    SET paid = TRUE, payment_mode = %s, payment_ref = %s, status = 'confirmed'
                    WHERE id = %s
                    RETURNING *
                    """,
                    (payment_mode, ref, req_id),
                )
                updated = _row_to_request(cur.fetchone())
            conn.commit()
        return updated

    def create_event(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO events (title, event_date_label, venue, program, notes) VALUES (%s, %s, %s, %s, %s) RETURNING *",
                    (payload["title"].strip(), payload["event_date_label"].strip(), payload["venue"].strip(), (payload.get("program") or "Sampradaya Bhajan").strip(), (payload.get("notes") or "").strip()),
                )
                row = _serialize_row(dict(cur.fetchone()))
            conn.commit()
        return row

    def create_gallery(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO gallery
                      (title, category, location, date_label, songs, description, image_url, video_url,
                       media_type, is_visible, is_featured, display_order)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        payload["title"].strip(),
                        (payload.get("category") or "Studio Recording").strip(),
                        payload["location"].strip(),
                        (payload.get("date_label") or "Dec 2026").strip(),
                        (payload.get("songs") or "").strip(),
                        (payload.get("description") or "").strip(),
                        payload.get("image_url") or "/assets/mahaperiyava-blessing.png",
                        payload.get("video_url") or "/assets/bgm.mp3",
                        payload.get("media_type") or "photo",
                        bool(payload.get("is_visible", True)),
                        bool(payload.get("is_featured", False)),
                        int(payload.get("display_order") or 0),
                    ),
                )
                row = _row_to_gallery(cur.fetchone())
            conn.commit()
        return row

    def list_gallery(self, include_hidden: bool = False) -> list[dict[str, Any]]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                if include_hidden:
                    cur.execute("SELECT * FROM gallery ORDER BY is_featured DESC, display_order ASC, id DESC")
                else:
                    cur.execute(
                        "SELECT * FROM gallery WHERE is_visible = TRUE ORDER BY is_featured DESC, display_order ASC, id ASC"
                    )
                return [_row_to_gallery(r) for r in cur.fetchall()]

    def create_gallery_upload(
        self,
        payload: dict[str, Any],
        file_bytes: bytes,
        mime_type: str,
        file_name: str,
        file_path: str = "",
        file_size: int | None = None,
    ) -> dict[str, Any]:
        media_type = "video" if (payload.get("media_type") == "video" or mime_type.startswith("video/")) else "photo"
        actual_size = int(file_size) if file_size is not None else len(file_bytes)
        with self._connect() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO gallery
                          (title, category, location, date_label, songs, description, image_url, video_url,
                           media_type, is_visible, is_featured, display_order)
                        VALUES (%s, %s, %s, %s, %s, %s, '', '', %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            payload["title"].strip(),
                            (payload.get("category") or "Studio Recording").strip(),
                            (payload.get("location") or "Chennai").strip(),
                            (payload.get("date_label") or "Dec 2026").strip(),
                            (payload.get("songs") or "").strip(),
                            (payload.get("description") or "").strip(),
                            media_type,
                            bool(payload.get("is_visible", True)),
                            bool(payload.get("is_featured", False)),
                            int(payload.get("display_order") or 0),
                        ),
                    )
                    gid = cur.fetchone()["id"]
                    media_url = f"/api/gallery/media/{gid}"
                    image_url = media_url if media_type == "photo" else ""
                    video_url = media_url if media_type == "video" else ""
                    cur.execute(
                        "UPDATE gallery SET image_url = %s, video_url = %s WHERE id = %s RETURNING *",
                        (image_url, video_url, gid),
                    )
                    created = _row_to_gallery(cur.fetchone())
                    cur.execute(
                        """
                        INSERT INTO gallery_media (gallery_id, mime_type, file_name, file_size, file_path, data)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        """,
                        (gid, mime_type, file_name, actual_size, file_path, file_bytes),
                    )
        return created

    def get_gallery_media(self, gallery_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT mime_type, file_name, file_size, COALESCE(file_path, '') AS file_path, data FROM gallery_media WHERE gallery_id = %s",
                    (gallery_id,),
                )
                row = cur.fetchone()
                if not row:
                    return None
                return {
                    "mime_type": row["mime_type"],
                    "file_name": row["file_name"],
                    "file_size": int(row["file_size"]),
                    "file_path": row["file_path"] or "",
                    "data": bytes(row["data"] or b""),
                }

    def update_gallery(self, gallery_id: int, patch: dict[str, Any]) -> dict[str, Any]:
        allowed = (
            "title",
            "category",
            "location",
            "date_label",
            "songs",
            "description",
            "is_visible",
            "is_featured",
            "display_order",
        )
        sets: list[str] = []
        vals: list[Any] = []
        for field in allowed:
            if field in patch and patch[field] is not None:
                val = patch[field]
                if isinstance(val, str):
                    val = val.strip()
                sets.append(f"{field} = %s")
                vals.append(val)
        if not sets:
            with self._connect() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT * FROM gallery WHERE id = %s", (gallery_id,))
                    row = cur.fetchone()
                    if not row:
                        raise NotFoundError("Gallery item not found")
                    return _row_to_gallery(row)
        vals.append(gallery_id)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(f"UPDATE gallery SET {', '.join(sets)} WHERE id = %s RETURNING *", tuple(vals))
                row = cur.fetchone()
                if not row:
                    raise NotFoundError("Gallery item not found")
                updated = _row_to_gallery(row)
            conn.commit()
        return updated

    def delete_gallery(self, gallery_id: int) -> None:
        stored_path = ""
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COALESCE(file_path, '') AS file_path FROM gallery_media WHERE gallery_id = %s", (gallery_id,))
                media_row = cur.fetchone()
                if media_row:
                    stored_path = media_row["file_path"] or ""
                cur.execute("DELETE FROM gallery WHERE id = %s RETURNING id", (gallery_id,))
                if not cur.fetchone():
                    raise NotFoundError("Gallery item not found")
            conn.commit()
        if stored_path:
            try:
                Path(stored_path).unlink(missing_ok=True)
            except OSError:
                pass

    def create_lyric(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO lyrics (title, language, metadata, lyrics_text) VALUES (%s, %s, %s, %s) RETURNING *",
                    (payload["title"].strip(), payload["language"].strip(), (payload.get("metadata") or "Traditional").strip(), payload["lyrics_text"].strip()),
                )
                row = _serialize_row(dict(cur.fetchone()))
            conn.commit()
        return row

    def create_seva(self, payload: dict[str, Any]) -> dict[str, Any]:
        seva_code = f"SEVA-{datetime.now().strftime('%H%M%S')[-4:]}-{os.urandom(1).hex().upper()}"
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO seva_ledger (seva_code, category, amount, donor_name, donor_email, phone, sankalpam, upi_txn_id) VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING *",
                    (seva_code, payload["category"].strip(), float(payload["amount"]), payload["donor_name"].strip(), (payload.get("donor_email") or "").strip(), payload["phone"].strip(), (payload.get("sankalpam") or "").strip(), payload["upi_txn_id"].strip()),
                )
                row = _serialize_row(dict(cur.fetchone()))
            conn.commit()
        return row


class SqliteDevRepository:
    """Local dev fallback mirror when DATABASE_URL is not configured yet."""

    mode = "sqlite_dev_fallback"

    def __init__(self, db_path: Path = SQLITE_PATH):
        self.db_path = db_path
        self.init_schema_and_seed()

    @contextmanager
    def _connect(self):
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()

    def init_schema_and_seed(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS requests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_code TEXT UNIQUE NOT NULL,
                    requester_name TEXT NOT NULL,
                    requester_email TEXT NOT NULL,
                    phone TEXT DEFAULT '',
                    concept_title TEXT NOT NULL,
                    slot_date TEXT NOT NULL,
                    slot_time TEXT NOT NULL,
                    venue TEXT NOT NULL,
                    notes TEXT DEFAULT '',
                    admin_note TEXT DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'pending',
                    payment_unlocked INTEGER NOT NULL DEFAULT 0,
                    payment_mode TEXT,
                    payment_ref TEXT DEFAULT '',
                    paid INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    approved_at TEXT
                );
                CREATE TABLE IF NOT EXISTS calendar_slots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    slot_date TEXT NOT NULL,
                    slot_time TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'available',
                    request_id INTEGER REFERENCES requests(id) ON DELETE SET NULL,
                    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (slot_date, slot_time)
                );
                CREATE TABLE IF NOT EXISTS approval_email_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_id INTEGER REFERENCES requests(id) ON DELETE CASCADE,
                    recipient_email TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    admin_note TEXT DEFAULT '',
                    smtp_status TEXT NOT NULL,
                    error_detail TEXT DEFAULT '',
                    sent_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    event_date_label TEXT NOT NULL,
                    venue TEXT NOT NULL,
                    program TEXT,
                    notes TEXT,
                    source_request_id INTEGER REFERENCES requests(id) ON DELETE SET NULL,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS gallery (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    category TEXT DEFAULT 'Studio Recording',
                    location TEXT NOT NULL,
                    date_label TEXT,
                    songs TEXT,
                    description TEXT,
                    image_url TEXT,
                    video_url TEXT,
                    media_type TEXT NOT NULL DEFAULT 'photo',
                    is_visible INTEGER NOT NULL DEFAULT 1,
                    is_featured INTEGER NOT NULL DEFAULT 0,
                    display_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS gallery_media (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    gallery_id INTEGER UNIQUE REFERENCES gallery(id) ON DELETE CASCADE,
                    mime_type TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    file_path TEXT DEFAULT '',
                    data BLOB NOT NULL DEFAULT X'',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS lyrics (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    language TEXT NOT NULL,
                    metadata TEXT,
                    lyrics_text TEXT NOT NULL,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS seva_ledger (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    seva_code TEXT UNIQUE NOT NULL,
                    category TEXT NOT NULL,
                    amount REAL NOT NULL,
                    donor_name TEXT NOT NULL,
                    donor_email TEXT DEFAULT '',
                    phone TEXT NOT NULL,
                    sankalpam TEXT,
                    upi_txn_id TEXT NOT NULL,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS email_outbox (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    reference_id TEXT NOT NULL,
                    recipient_email TEXT NOT NULL,
                    recipient_name TEXT NOT NULL DEFAULT '',
                    subject TEXT NOT NULL,
                    html_body TEXT NOT NULL,
                    email_type TEXT NOT NULL DEFAULT 'approval',
                    status TEXT NOT NULL DEFAULT 'pending',
                    attempts INTEGER NOT NULL DEFAULT 0,
                    last_error TEXT DEFAULT '',
                    provider_used TEXT DEFAULT '',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    sent_at TEXT
                );
                """
            )
            conn.execute("PRAGMA foreign_keys = ON")
            existing_cols = {row[1] for row in conn.execute("PRAGMA table_info(gallery)").fetchall()}
            if "media_type" not in existing_cols:
                conn.execute("ALTER TABLE gallery ADD COLUMN media_type TEXT NOT NULL DEFAULT 'photo'")
            if "is_visible" not in existing_cols:
                conn.execute("ALTER TABLE gallery ADD COLUMN is_visible INTEGER NOT NULL DEFAULT 1")
            if "is_featured" not in existing_cols:
                conn.execute("ALTER TABLE gallery ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0")
            if "display_order" not in existing_cols:
                conn.execute("ALTER TABLE gallery ADD COLUMN display_order INTEGER NOT NULL DEFAULT 0")
            media_cols = {row[1] for row in conn.execute("PRAGMA table_info(gallery_media)").fetchall()}
            if "file_path" not in media_cols:
                conn.execute("ALTER TABLE gallery_media ADD COLUMN file_path TEXT DEFAULT ''")
            seva_cols = {row[1] for row in conn.execute("PRAGMA table_info(seva_ledger)").fetchall()}
            if "donor_email" not in seva_cols:
                conn.execute("ALTER TABLE seva_ledger ADD COLUMN donor_email TEXT DEFAULT ''")
            c = conn.execute("SELECT COUNT(*) FROM requests").fetchone()[0]
            if c == 0:
                seeds = _seed_payloads()
                for item in seeds["requests"]:
                    cur = conn.execute(
                        """
                        INSERT INTO requests
                          (request_code, requester_name, requester_email, phone, concept_title,
                           slot_date, slot_time, venue, notes, admin_note, status,
                           payment_unlocked, payment_mode, payment_ref, paid)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            item["request_code"],
                            item["requester_name"],
                            item["requester_email"],
                            item["phone"],
                            item["concept_title"],
                            item["slot_date"],
                            item["slot_time"],
                            item["venue"],
                            item["notes"],
                            item["admin_note"],
                            item["status"],
                            1 if item["payment_unlocked"] else 0,
                            item["payment_mode"],
                            item["payment_ref"],
                            1 if item["paid"] else 0,
                        ),
                    )
                    req_id = cur.lastrowid
                    slot_status = "confirmed" if item["status"] in ("approved", "confirmed") else "pending"
                    conn.execute(
                        """
                        INSERT INTO calendar_slots (slot_date, slot_time, status, request_id)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(slot_date, slot_time) DO UPDATE SET status=excluded.status, request_id=excluded.request_id
                        """,
                        (item["slot_date"], item["slot_time"], slot_status, req_id),
                    )
                    if slot_status == "confirmed":
                        conn.execute(
                            "INSERT INTO events (title, event_date_label, venue, program, notes, source_request_id) VALUES (?, ?, ?, ?, ?, ?)",
                            (
                                item["concept_title"],
                                _format_date_label(item["slot_date"], item["slot_time"]),
                                item["venue"],
                                item["concept_title"].split("—")[0].strip(),
                                item["notes"],
                                req_id,
                            ),
                        )
                for g in seeds["gallery"]:
                    conn.execute(
                        "INSERT INTO gallery (title, category, location, date_label, songs, description, image_url, video_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (g["title"], g["category"], g["location"], g["date_label"], g["songs"], g["description"], g["image_url"], g["video_url"]),
                    )
                for lyr in seeds["lyrics"]:
                    conn.execute(
                        "INSERT INTO lyrics (title, language, metadata, lyrics_text) VALUES (?, ?, ?, ?)",
                        (lyr["title"], lyr["language"], lyr["metadata"], lyr["lyrics_text"]),
                    )
                for sv in seeds["seva_ledger"]:
                    conn.execute(
                        "INSERT INTO seva_ledger (seva_code, category, amount, donor_name, phone, sankalpam, upi_txn_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (sv["seva_code"], sv["category"], sv["amount"], sv["donor_name"], sv["phone"], sv["sankalpam"], sv["upi_txn_id"]),
                    )
            conn.commit()

    def get_public_bootstrap(self) -> dict[str, Any]:
        with self._connect() as conn:
            slots = [_row_to_slot(dict(r)) for r in conn.execute("SELECT * FROM calendar_slots ORDER BY slot_date ASC, slot_time ASC").fetchall()]
            reqs = [_row_to_request(dict(r)) for r in conn.execute("SELECT * FROM requests ORDER BY id DESC").fetchall()]
            evts = [dict(r) for r in conn.execute("SELECT * FROM events ORDER BY id DESC").fetchall()]
            gal = [
                _row_to_gallery(dict(r))
                for r in conn.execute(
                    "SELECT * FROM gallery WHERE is_visible = 1 ORDER BY is_featured DESC, display_order ASC, id ASC"
                ).fetchall()
            ]
            lyr = [dict(r) for r in conn.execute("SELECT * FROM lyrics ORDER BY id DESC").fetchall()]
            seva = [{**dict(r), "amount": float(r["amount"])} for r in conn.execute("SELECT * FROM seva_ledger ORDER BY id DESC").fetchall()]
        return {
            "db_mode": self.mode,
            "calendar_slots": slots,
            "public_requests": [
                {
                    "id": r["id"],
                    "request_code": r["request_code"],
                    "requester_name": r["requester_name"],
                    "concept_title": r["concept_title"],
                    "slot_date": r["slot_date"],
                    "slot_time": r["slot_time"],
                    "venue": r["venue"],
                    "status": r["status"],
                    "admin_note": r["admin_note"],
                    "payment_unlocked": r["payment_unlocked"],
                    "payment_mode": r["payment_mode"],
                    "payment_ref": r["payment_ref"],
                    "paid": r["paid"],
                }
                for r in reqs
            ],
            "events": evts,
            "gallery": gal,
            "lyrics": lyr,
            "seva_ledger": seva,
        }

    def get_admin_snapshot(self) -> dict[str, Any]:
        with self._connect() as conn:
            reqs = [_row_to_request(dict(r)) for r in conn.execute("SELECT * FROM requests ORDER BY id DESC").fetchall()]
            logs = [dict(r) for r in conn.execute("SELECT * FROM approval_email_logs ORDER BY id DESC LIMIT 50").fetchall()]
            seva = [{**dict(r), "amount": float(r["amount"])} for r in conn.execute("SELECT * FROM seva_ledger ORDER BY id DESC").fetchall()]
        return {"requests": reqs, "email_logs": logs, "seva_ledger": seva}

    def create_request(self, payload: dict[str, Any]) -> dict[str, Any]:
        cand_mins = _time_to_minutes(payload["slot_time"])
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT request_code, slot_time, concept_title FROM requests WHERE slot_date = ? AND status != 'rejected'",
                (payload["slot_date"],),
            ).fetchall()
            for r in existing:
                if abs(cand_mins - _time_to_minutes(r["slot_time"])) < 180:
                    raise ConflictError(
                        f"±3 hour time-buffer conflict: '{r['concept_title']}' already occupies "
                        f"{_format_time_12h(r['slot_time'])} ({r['slot_time']}) on {payload['slot_date']}."
                    )
            req_code = f"REQ-{datetime.now().strftime('%H%M%S')[-4:]}-{os.urandom(1).hex().upper()}"
            cur = conn.execute(
                """
                INSERT INTO requests
                  (request_code, requester_name, requester_email, phone, concept_title,
                   slot_date, slot_time, venue, notes, status, payment_unlocked, paid)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0)
                """,
                (
                    req_code,
                    payload["requester_name"].strip(),
                    payload["requester_email"].strip(),
                    (payload.get("phone") or "").strip(),
                    payload["concept_title"].strip(),
                    payload["slot_date"],
                    payload["slot_time"],
                    payload["venue"].strip(),
                    (payload.get("notes") or "").strip(),
                ),
            )
            req_id = cur.lastrowid
            conn.execute(
                """
                INSERT INTO calendar_slots (slot_date, slot_time, status, request_id)
                VALUES (?, ?, 'pending', ?)
                ON CONFLICT(slot_date, slot_time) DO UPDATE SET status='pending', request_id=excluded.request_id, updated_at=CURRENT_TIMESTAMP
                """,
                (payload["slot_date"], payload["slot_time"], req_id),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
        return _row_to_request(dict(row))

    def approve_request(self, req_id: int, admin_note: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            conn.execute("BEGIN")
            row = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
            if not row:
                conn.rollback()
                raise NotFoundError("Request not found")
            now_iso = datetime.now().isoformat()
            conn.execute(
                "UPDATE requests SET status = 'approved', admin_note = ?, payment_unlocked = 1, approved_at = ? WHERE id = ?",
                (admin_note.strip(), now_iso, req_id),
            )
            updated = _row_to_request(dict(conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()))
            conn.execute(
                """
                INSERT INTO calendar_slots (slot_date, slot_time, status, request_id)
                VALUES (?, ?, 'confirmed', ?)
                ON CONFLICT(slot_date, slot_time) DO UPDATE SET status='confirmed', request_id=excluded.request_id, updated_at=CURRENT_TIMESTAMP
                """,
                (updated["slot_date"], updated["slot_time"], req_id),
            )
            if not conn.execute("SELECT id FROM events WHERE source_request_id = ?", (req_id,)).fetchone():
                conn.execute(
                    "INSERT INTO events (title, event_date_label, venue, program, notes, source_request_id) VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        updated["concept_title"],
                        _format_date_label(updated["slot_date"], updated["slot_time"]),
                        updated["venue"],
                        updated["concept_title"].split("—")[0].strip(),
                        updated["admin_note"] or updated["notes"],
                        req_id,
                    ),
                )
            conn.commit()
        return updated

    def log_email_attempt(self, req_id: int, recipient: str, subject: str, admin_note: str, smtp_status: str, error_detail: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO approval_email_logs (request_id, recipient_email, subject, admin_note, smtp_status, error_detail) VALUES (?, ?, ?, ?, ?, ?)",
                (req_id, recipient, subject, admin_note, smtp_status, error_detail),
            )
            conn.commit()

    def enqueue_outbox_email(
        self,
        reference_id: str,
        recipient_email: str,
        recipient_name: str,
        subject: str,
        html_body: str,
        email_type: str = "approval",
    ) -> int:
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO email_outbox
                  (reference_id, recipient_email, recipient_name, subject, html_body, email_type, status, attempts)
                VALUES (?, ?, ?, ?, ?, ?, 'pending', 0)
                """,
                (reference_id, recipient_email, recipient_name, subject, html_body, email_type),
            )
            conn.commit()
            return int(cur.lastrowid)

    def mark_outbox_result(
        self,
        outbox_id: int,
        sent: bool,
        provider_used: str = "",
        last_error: str = "",
    ) -> None:
        with self._connect() as conn:
            if sent:
                conn.execute(
                    """
                    UPDATE email_outbox
                    SET status = 'sent',
                        attempts = attempts + 1,
                        provider_used = ?,
                        last_error = '',
                        sent_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (provider_used, outbox_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE email_outbox
                    SET status = 'failed',
                        attempts = attempts + 1,
                        provider_used = ?,
                        last_error = ?
                    WHERE id = ?
                    """,
                    (provider_used, last_error, outbox_id),
                )
            conn.commit()

    def list_pending_outbox_emails(self, limit: int = 5) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM email_outbox
                WHERE status IN ('pending', 'failed') AND attempts < 8
                ORDER BY id ASC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def reject_request(self, req_id: int, admin_note: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
            if not row:
                raise NotFoundError("Request not found")
            conn.execute(
                "UPDATE requests SET status = 'rejected', admin_note = ?, payment_unlocked = 0, paid = 0 WHERE id = ?",
                (admin_note.strip(), req_id),
            )
            conn.execute("DELETE FROM calendar_slots WHERE request_id = ?", (req_id,))
            conn.commit()
            updated = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
        return _row_to_request(dict(updated))

    def get_request_by_id(self, req_id: int) -> dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
            if not row:
                raise NotFoundError("Request not found")
            return _row_to_request(dict(row))

    def complete_payment(self, req_id: int, payment_mode: str, payment_ref: str = "") -> dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
            if not row:
                raise NotFoundError("Request not found")
            if not row["payment_unlocked"] and row["status"] not in ("approved", "confirmed"):
                raise ConflictError("Payment is locked until the Administrator approves this request.")
            ref = payment_ref.strip() or ("At-Venue Dakshina" if payment_mode == "At-Venue" else f"REF-{os.urandom(3).hex().upper()}")
            conn.execute(
                "UPDATE requests SET paid = 1, payment_mode = ?, payment_ref = ?, status = 'confirmed' WHERE id = ?",
                (payment_mode, ref, req_id),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
        return _row_to_request(dict(updated))

    def create_event(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            cur = conn.execute(
                "INSERT INTO events (title, event_date_label, venue, program, notes) VALUES (?, ?, ?, ?, ?)",
                (payload["title"].strip(), payload["event_date_label"].strip(), payload["venue"].strip(), (payload.get("program") or "Sampradaya Bhajan").strip(), (payload.get("notes") or "").strip()),
            )
            conn.commit()
            return dict(conn.execute("SELECT * FROM events WHERE id = ?", (cur.lastrowid,)).fetchone())

    def create_gallery(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO gallery
                  (title, category, location, date_label, songs, description, image_url, video_url,
                   media_type, is_visible, is_featured, display_order)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payload["title"].strip(),
                    (payload.get("category") or "Studio Recording").strip(),
                    payload["location"].strip(),
                    (payload.get("date_label") or "Dec 2026").strip(),
                    (payload.get("songs") or "").strip(),
                    (payload.get("description") or "").strip(),
                    payload.get("image_url") or "/assets/mahaperiyava-blessing.png",
                    payload.get("video_url") or "/assets/bgm.mp3",
                    payload.get("media_type") or "photo",
                    1 if payload.get("is_visible", True) else 0,
                    1 if payload.get("is_featured", False) else 0,
                    int(payload.get("display_order") or 0),
                ),
            )
            conn.commit()
            return _row_to_gallery(dict(conn.execute("SELECT * FROM gallery WHERE id = ?", (cur.lastrowid,)).fetchone()))

    def list_gallery(self, include_hidden: bool = False) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if include_hidden:
                rows = conn.execute("SELECT * FROM gallery ORDER BY is_featured DESC, display_order ASC, id DESC").fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM gallery WHERE is_visible = 1 ORDER BY is_featured DESC, display_order ASC, id ASC"
                ).fetchall()
            return [_row_to_gallery(dict(r)) for r in rows]

    def create_gallery_upload(
        self,
        payload: dict[str, Any],
        file_bytes: bytes,
        mime_type: str,
        file_name: str,
        file_path: str = "",
        file_size: int | None = None,
    ) -> dict[str, Any]:
        media_type = "video" if (payload.get("media_type") == "video" or mime_type.startswith("video/")) else "photo"
        actual_size = int(file_size) if file_size is not None else len(file_bytes)
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO gallery
                  (title, category, location, date_label, songs, description, image_url, video_url,
                   media_type, is_visible, is_featured, display_order)
                VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?)
                """,
                (
                    payload["title"].strip(),
                    (payload.get("category") or "Studio Recording").strip(),
                    (payload.get("location") or "Chennai").strip(),
                    (payload.get("date_label") or "Dec 2026").strip(),
                    (payload.get("songs") or "").strip(),
                    (payload.get("description") or "").strip(),
                    media_type,
                    1 if payload.get("is_visible", True) else 0,
                    1 if payload.get("is_featured", False) else 0,
                    int(payload.get("display_order") or 0),
                ),
            )
            gid = cur.lastrowid
            media_url = f"/api/gallery/media/{gid}"
            image_url = media_url if media_type == "photo" else ""
            video_url = media_url if media_type == "video" else ""
            conn.execute("UPDATE gallery SET image_url = ?, video_url = ? WHERE id = ?", (image_url, video_url, gid))
            conn.execute(
                "INSERT INTO gallery_media (gallery_id, mime_type, file_name, file_size, file_path, data) VALUES (?, ?, ?, ?, ?, ?)",
                (gid, mime_type, file_name, actual_size, file_path, file_bytes),
            )
            conn.commit()
            return _row_to_gallery(dict(conn.execute("SELECT * FROM gallery WHERE id = ?", (gid,)).fetchone()))

    def get_gallery_media(self, gallery_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT mime_type, file_name, file_size, COALESCE(file_path, '') AS file_path, data FROM gallery_media WHERE gallery_id = ?",
                (gallery_id,),
            ).fetchone()
            if not row:
                return None
            return {
                "mime_type": row["mime_type"],
                "file_name": row["file_name"],
                "file_size": int(row["file_size"]),
                "file_path": row["file_path"] or "",
                "data": bytes(row["data"] or b""),
            }

    def update_gallery(self, gallery_id: int, patch: dict[str, Any]) -> dict[str, Any]:
        allowed = (
            "title",
            "category",
            "location",
            "date_label",
            "songs",
            "description",
            "is_visible",
            "is_featured",
            "display_order",
        )
        sets: list[str] = []
        vals: list[Any] = []
        for field in allowed:
            if field in patch and patch[field] is not None:
                val = patch[field]
                if isinstance(val, bool):
                    val = 1 if val else 0
                elif isinstance(val, str):
                    val = val.strip()
                sets.append(f"{field} = ?")
                vals.append(val)
        with self._connect() as conn:
            if not conn.execute("SELECT id FROM gallery WHERE id = ?", (gallery_id,)).fetchone():
                raise NotFoundError("Gallery item not found")
            if sets:
                vals.append(gallery_id)
                conn.execute(f"UPDATE gallery SET {', '.join(sets)} WHERE id = ?", tuple(vals))
                conn.commit()
            return _row_to_gallery(dict(conn.execute("SELECT * FROM gallery WHERE id = ?", (gallery_id,)).fetchone()))

    def delete_gallery(self, gallery_id: int) -> None:
        stored_path = ""
        with self._connect() as conn:
            conn.execute("PRAGMA foreign_keys = ON")
            row = conn.execute("SELECT COALESCE(file_path, '') AS file_path FROM gallery_media WHERE gallery_id = ?", (gallery_id,)).fetchone()
            if row:
                stored_path = row["file_path"] or ""
            cur = conn.execute("DELETE FROM gallery WHERE id = ?", (gallery_id,))
            if cur.rowcount == 0:
                raise NotFoundError("Gallery item not found")
            conn.execute("DELETE FROM gallery_media WHERE gallery_id = ?", (gallery_id,))
            conn.commit()
        if stored_path:
            try:
                Path(stored_path).unlink(missing_ok=True)
            except OSError:
                pass

    def create_lyric(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as conn:
            cur = conn.execute(
                "INSERT INTO lyrics (title, language, metadata, lyrics_text) VALUES (?, ?, ?, ?)",
                (payload["title"].strip(), payload["language"].strip(), (payload.get("metadata") or "Traditional").strip(), payload["lyrics_text"].strip()),
            )
            conn.commit()
            return dict(conn.execute("SELECT * FROM lyrics WHERE id = ?", (cur.lastrowid,)).fetchone())

    def create_seva(self, payload: dict[str, Any]) -> dict[str, Any]:
        seva_code = f"SEVA-{datetime.now().strftime('%H%M%S')[-4:]}-{os.urandom(1).hex().upper()}"
        with self._connect() as conn:
            cur = conn.execute(
                "INSERT INTO seva_ledger (seva_code, category, amount, donor_name, donor_email, phone, sankalpam, upi_txn_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (seva_code, payload["category"].strip(), float(payload["amount"]), payload["donor_name"].strip(), (payload.get("donor_email") or "").strip(), payload["phone"].strip(), (payload.get("sankalpam") or "").strip(), payload["upi_txn_id"].strip()),
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM seva_ledger WHERE id = ?", (cur.lastrowid,)).fetchone())
            row["amount"] = float(row["amount"])
            return row


def create_repository():
    dsn = os.getenv("DATABASE_URL", "").strip()
    if is_postgres_configured(dsn) and os.getenv("BHAJAN_FORCE_SQLITE") != "1":
        return PostgresRepository(dsn)
    return SqliteDevRepository()


def export_ledger_csv(admin_data: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["RecordType", "Code", "DateTime", "TitleOrCategory", "PartyName", "EmailOrPhone", "VenueOrSankalpam", "Status", "AdminNote", "PaymentMode", "Paid", "AmountOrRef"])
    for r in admin_data["requests"]:
        writer.writerow([
            "REQUEST",
            r["request_code"],
            f"{r['slot_date']} {r['slot_time']}",
            r["concept_title"],
            r["requester_name"],
            f"{r['requester_email']} / {r['phone']}",
            r["venue"],
            r["status"],
            r.get("admin_note") or "",
            r.get("payment_mode") or "",
            "TRUE" if r["paid"] else "FALSE",
            r.get("payment_ref") or "",
        ])
    for s in admin_data["seva_ledger"]:
        writer.writerow([
            "SEVA_LEDGER",
            s["seva_code"],
            s.get("created_at", ""),
            s["category"],
            s["donor_name"],
            s["phone"],
            s.get("sankalpam", ""),
            "RECORDED",
            "",
            "UPI",
            "TRUE",
            f"{s['amount']:.2f} ({s['upi_txn_id']})",
        ])
    return buf.getvalue()
