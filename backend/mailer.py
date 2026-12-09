"""
Bhajan Sankara — Automated Transactional Approval Emailer (Brevo HTTPS API)
Sends formatted HTML card + Plain Text fallback email on Administrator Approval
over HTTPS (port 443), compatible with Render's free tier where port 587 is blocked.
"""

from __future__ import annotations

import html
import json
import logging
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

logger = logging.getLogger("bhajansankara.mailer")

BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"
SENDER_IDENTITY = {"name": "Bhajan Sankara", "email": "bhajansankara@gmail.com"}


def build_approval_email_bodies(
    requester_name: str,
    concept_title: str,
    slot_date: str,
    slot_time: str,
    venue: str,
    request_code: str,
    admin_note: str = "",
) -> tuple[str, str, str]:
    subject = f"Bhajan Sankara — Request Approved: {concept_title}"

    note_block_text = (
        f"\nAdministrator Note:\n{admin_note.strip()}\n" if admin_note and admin_note.strip() else ""
    )

    plain_text = (
        f"Namaskaram {requester_name},\n\n"
        f"With the blessings of Sri Kanchi Mahaperiyava, your Bhajan Sankara request ({request_code}) has been APPROVED.\n\n"
        f"Approved Details:\n"
        f"- Program / Concept: {concept_title}\n"
        f"- Date & Slot Time: {slot_date} at {slot_time}\n"
        f"- Venue: {venue}\n"
        f"{note_block_text}\n"
        f"Next Step — Payment Unlocked:\n"
        f"Please return to the Bhajan Sankara app (Calendar & Bookings section) to select your preferred settlement mode "
        f"(UPI / QR to bhajansankara@okaxis, Bank NEFT, or At-Venue Dakshina).\n\n"
        f"With devotion,\nBhajan Sankara Collective\n"
    )

    esc = html.escape
    note_block_html = (
        f"""
        <div style="margin:16px 0;padding:12px 14px;background:#F3ECE0;border-left:4px solid #4A180D;border-radius:6px;">
          <div style="font-size:12px;font-weight:700;color:#4A180D;text-transform:uppercase;letter-spacing:0.06em;">Administrator Note</div>
          <div style="margin-top:4px;font-size:14px;color:#161B26;">{esc(admin_note.strip())}</div>
        </div>
        """
        if admin_note and admin_note.strip()
        else ""
    )

    html_body = f"""<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#FAF6EE;font-family:'Segoe UI',Arial,sans-serif;color:#161B26;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5D9C3;border-radius:16px;overflow:hidden;">
    <div style="background:#4A180D;color:#FAF6EE;padding:20px 24px;text-align:center;">
      <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#F4C97A;font-weight:700;">Sri Kanchi Mahaperiyava Blessings</div>
      <h1 style="margin:6px 0 0;font-size:22px;font-family:Georgia,serif;">Bhajan Sankara — Request Approved</h1>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 12px;font-size:15px;">Namaskaram <strong>{esc(requester_name)}</strong>,</p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#3B4252;">
        Your devotional program request (<strong>{esc(request_code)}</strong>) has been reviewed and <strong>approved</strong> by our team.
      </p>
      <div style="background:#FAF6EE;border:1px solid #E5D9C3;border-radius:12px;padding:16px;font-size:14px;line-height:1.7;">
        <div><strong>Program / Concept:</strong> {esc(concept_title)}</div>
        <div><strong>Slot Date &amp; Time:</strong> {esc(slot_date)} at {esc(slot_time)}</div>
        <div><strong>Venue:</strong> {esc(venue)}</div>
        <div><strong>Calendar Status:</strong> Confirmed (Booked)</div>
      </div>
      {note_block_html}
      <div style="margin-top:18px;padding:14px;background:#DCFCE7;border:1px solid #86EFAC;border-radius:10px;color:#0F4625;font-size:13.5px;">
        <strong>Payment Step Unlocked:</strong> Please open the Bhajan Sankara app &rarr; <em>Calendar &amp; Requests</em> to complete settlement via <strong>UPI / QR</strong> (<code>bhajansankara@okaxis</code>), <strong>Bank NEFT</strong>, or <strong>At-Venue</strong>.
      </div>
      <p style="margin:20px 0 0;font-size:13px;color:#525969;">With devotion,<br/><strong>Bhajan Sankara Collective</strong></p>
    </div>
  </div>
</body>
</html>"""

    return subject, plain_text, html_body


def send_approval_email(
    recipient_email: str,
    requester_name: str,
    concept_title: str,
    slot_date: str,
    slot_time: str,
    venue: str,
    request_code: str,
    admin_note: str = "",
) -> dict[str, Any]:
    subject, plain_text, html_body = build_approval_email_bodies(
        requester_name=requester_name,
        concept_title=concept_title,
        slot_date=slot_date,
        slot_time=slot_time,
        venue=venue,
        request_code=request_code,
        admin_note=admin_note,
    )

    brevo_api_key = os.getenv("BREVO_API_KEY", "").strip()
    if not brevo_api_key:
        detail = "BREVO_API_KEY not configured in environment; logged without sending."
        logger.info("Approval email skipped for %s (%s): %s", recipient_email, request_code, detail)
        return {
            "sent": False,
            "smtp_status": "skipped_unconfigured",
            "subject": subject,
            "error_detail": detail,
        }

    payload = {
        "sender": SENDER_IDENTITY,
        "to": [{"email": recipient_email, "name": requester_name}],
        "subject": subject,
        "htmlContent": html_body,
        "textContent": plain_text,
    }
    body_bytes = json.dumps(payload).encode("utf-8")

    req = urllib.request.Request(
        BREVO_API_URL,
        data=body_bytes,
        method="POST",
        headers={
            "api-key": brevo_api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status in (200, 201):
                logger.info("Approval email sent via Brevo API to %s (%s)", recipient_email, request_code)
                return {
                    "sent": True,
                    "smtp_status": "sent",
                    "subject": subject,
                    "error_detail": "",
                }
            detail = f"Unexpected Brevo HTTP status: {resp.status}"
            logger.warning("Brevo send returned unexpected status for %s: %s", recipient_email, detail)
            return {
                "sent": False,
                "smtp_status": "failed",
                "subject": subject,
                "error_detail": detail,
            }
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace").strip()
        detail = f"HTTP {exc.code}: {err_body}" if err_body else f"HTTP {exc.code}"
        logger.warning("Brevo API HTTP error for %s: %s", recipient_email, detail)
        return {
            "sent": False,
            "smtp_status": "failed",
            "subject": subject,
            "error_detail": detail,
        }
    except Exception as exc:
        logger.warning("Brevo API send failed for %s: %s", recipient_email, exc)
        return {
            "sent": False,
            "smtp_status": "failed",
            "subject": subject,
            "error_detail": str(exc),
        }
