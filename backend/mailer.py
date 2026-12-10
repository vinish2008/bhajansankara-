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
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

logger = logging.getLogger("bhajansankara.mailer")

BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"
RESEND_API_URL = "https://api.resend.com/emails"
SENDER_IDENTITY = {"name": "Bhajan Sankara", "email": "bhajansankara@gmail.com"}
RETRYABLE_HTTP_CODES = {429, 502, 503, 504}
RETRY_BACKOFF_SECONDS = (1.5, 3.0, 4.5)  # Up to 3 retries on transient errors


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


def _send_via_brevo(
    recipient_email: str,
    recipient_name: str,
    subject: str,
    plain_text: str,
    html_body: str,
    log_ref: str,
) -> dict[str, Any]:
    brevo_api_key = os.getenv("BREVO_API_KEY", "").strip()
    if not brevo_api_key:
        detail = "BREVO_API_KEY not configured in environment."
        logger.info("Brevo skipped for %s (%s): %s", recipient_email, log_ref, detail)
        return {
            "sent": False,
            "smtp_status": "skipped_unconfigured",
            "subject": subject,
            "error_detail": detail,
            "provider_used": "",
        }

    payload = {
        "sender": SENDER_IDENTITY,
        "to": [{"email": recipient_email, "name": recipient_name}],
        "subject": subject,
        "htmlContent": html_body,
        "textContent": plain_text,
    }
    body_bytes = json.dumps(payload).encode("utf-8")

    last_detail = "Unknown Brevo error"
    max_attempts = len(RETRY_BACKOFF_SECONDS) + 1  # initial attempt + 3 retries

    for attempt in range(max_attempts):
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
                    logger.info("Email sent via Brevo API to %s (%s)", recipient_email, log_ref)
                    return {
                        "sent": True,
                        "smtp_status": "sent",
                        "subject": subject,
                        "error_detail": "",
                        "provider_used": "brevo",
                    }
                last_detail = f"Unexpected Brevo HTTP status: {resp.status}"
                logger.warning("Brevo send returned unexpected status for %s: %s", recipient_email, last_detail)
                break
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace").strip()
            last_detail = f"HTTP {exc.code}: {err_body}" if err_body else f"HTTP {exc.code}"
            if exc.code in RETRYABLE_HTTP_CODES and attempt < len(RETRY_BACKOFF_SECONDS):
                delay = RETRY_BACKOFF_SECONDS[attempt]
                logger.warning(
                    "Transient Brevo HTTP %s for %s (%s); retrying in %.1fs (retry %d/3)...",
                    exc.code,
                    recipient_email,
                    log_ref,
                    delay,
                    attempt + 1,
                )
                time.sleep(delay)
                continue
            logger.warning("Brevo API HTTP error for %s: %s", recipient_email, last_detail)
            break
        except (urllib.error.URLError, TimeoutError) as exc:
            last_detail = str(exc)
            if attempt < len(RETRY_BACKOFF_SECONDS):
                delay = RETRY_BACKOFF_SECONDS[attempt]
                logger.warning(
                    "Transient Brevo network/timeout error for %s (%s): %s; retrying in %.1fs (retry %d/3)...",
                    recipient_email,
                    log_ref,
                    last_detail,
                    delay,
                    attempt + 1,
                )
                time.sleep(delay)
                continue
            logger.warning("Brevo API network error for %s after retries: %s", recipient_email, last_detail)
            break
        except Exception as exc:
            last_detail = str(exc)
            logger.warning("Brevo API send failed for %s: %s", recipient_email, last_detail)
            break

    return {
        "sent": False,
        "smtp_status": "failed",
        "subject": subject,
        "error_detail": last_detail,
        "provider_used": "brevo",
    }


def _send_via_resend(
    recipient_email: str,
    recipient_name: str,
    subject: str,
    plain_text: str,
    html_body: str,
    log_ref: str,
) -> dict[str, Any]:
    resend_api_key = os.getenv("RESEND_API_KEY", "").strip()
    if not resend_api_key:
        return {
            "sent": False,
            "smtp_status": "skipped_unconfigured",
            "subject": subject,
            "error_detail": "RESEND_API_KEY not configured.",
            "provider_used": "",
        }

    from_addr = (
        os.getenv("RESEND_FROM", "").strip()
        or f'{SENDER_IDENTITY["name"]} <{SENDER_IDENTITY["email"]}>'
    )
    payload: dict[str, Any] = {
        "from": from_addr,
        "to": [recipient_email],
        "subject": subject,
        "html": html_body,
    }
    if plain_text:
        payload["text"] = plain_text

    req = urllib.request.Request(
        RESEND_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {resend_api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status in (200, 201):
                logger.info("Email sent via Resend API failover to %s (%s)", recipient_email, log_ref)
                return {
                    "sent": True,
                    "smtp_status": "sent",
                    "subject": subject,
                    "error_detail": "",
                    "provider_used": "resend",
                }
            detail = f"Unexpected Resend HTTP status: {resp.status}"
            logger.warning("Resend returned unexpected status for %s: %s", recipient_email, detail)
            return {
                "sent": False,
                "smtp_status": "failed",
                "subject": subject,
                "error_detail": detail,
                "provider_used": "resend",
            }
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace").strip()
        detail = f"HTTP {exc.code}: {err_body}" if err_body else f"HTTP {exc.code}"
        logger.warning("Resend API HTTP error for %s: %s", recipient_email, detail)
        return {
            "sent": False,
            "smtp_status": "failed",
            "subject": subject,
            "error_detail": detail,
            "provider_used": "resend",
        }
    except Exception as exc:
        logger.warning("Resend API send failed for %s: %s", recipient_email, exc)
        return {
            "sent": False,
            "smtp_status": "failed",
            "subject": subject,
            "error_detail": str(exc),
            "provider_used": "resend",
        }


def deliver_raw_email(
    recipient_email: str,
    recipient_name: str,
    subject: str,
    html_body: str,
    plain_text: str = "",
    log_ref: str = "",
) -> dict[str, Any]:
    recipient = (recipient_email or "").strip()
    if not recipient:
        return {
            "sent": False,
            "smtp_status": "skipped_no_email",
            "subject": subject,
            "error_detail": "No recipient email address provided.",
            "provider_used": "",
        }

    brevo_key = os.getenv("BREVO_API_KEY", "").strip()
    resend_key = os.getenv("RESEND_API_KEY", "").strip()
    if not brevo_key and not resend_key:
        detail = "Neither BREVO_API_KEY nor RESEND_API_KEY is configured in environment."
        logger.info("Email skipped for %s (%s): %s", recipient, log_ref, detail)
        return {
            "sent": False,
            "smtp_status": "skipped_unconfigured",
            "subject": subject,
            "error_detail": detail,
            "provider_used": "",
        }

    brevo_result: dict[str, Any] | None = None
    if brevo_key:
        brevo_result = _send_via_brevo(
            recipient_email=recipient,
            recipient_name=recipient_name,
            subject=subject,
            plain_text=plain_text,
            html_body=html_body,
            log_ref=log_ref,
        )
        if brevo_result["sent"]:
            return brevo_result

    if resend_key:
        if brevo_result:
            logger.warning(
                "Brevo failed for %s (%s); failing over to Resend HTTPS API.",
                recipient,
                log_ref,
            )
        resend_result = _send_via_resend(
            recipient_email=recipient,
            recipient_name=recipient_name,
            subject=subject,
            plain_text=plain_text,
            html_body=html_body,
            log_ref=log_ref,
        )
        if resend_result["sent"]:
            return resend_result
        combined_err = (
            f"Brevo: {brevo_result['error_detail']} | Resend: {resend_result['error_detail']}"
            if brevo_result
            else resend_result["error_detail"]
        )
        return {
            "sent": False,
            "smtp_status": "failed",
            "subject": subject,
            "error_detail": combined_err,
            "provider_used": "brevo+resend" if brevo_result else "resend",
        }

    return brevo_result or {
        "sent": False,
        "smtp_status": "failed",
        "subject": subject,
        "error_detail": "Unknown email delivery failure.",
        "provider_used": "",
    }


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
    return deliver_raw_email(
        recipient_email=recipient_email,
        recipient_name=requester_name,
        subject=subject,
        html_body=html_body,
        plain_text=plain_text,
        log_ref=request_code,
    )


def build_seva_thankyou_email_bodies(
    donor_name: str,
    category: str,
    amount: float,
    seva_code: str,
    upi_txn_id: str,
    sankalpam: str = "",
    seva_date: str = "",
) -> tuple[str, str, str]:
    subject = f"Bhajan Sankara — Thank You for Your Seva ({seva_code})"
    amt_str = f"₹{amount:,.2f}"
    date_label = seva_date or "Today"
    sankalpam_line = f"\n- Sankalpam / Purpose: {sankalpam.strip()}" if sankalpam and sankalpam.strip() else ""

    plain_text = (
        f"Namaskaram {donor_name},\n\n"
        f"With the divine blessings of Sri Kanchi Mahaperiyava & Sri Adi Shankaracharya, "
        f"we express our heartfelt gratitude for your generous Seva contribution to Bhajan Sankara.\n\n"
        f"Seva Contribution Receipt:\n"
        f"- Reference ID: {seva_code}\n"
        f"- Seva Category: {category}\n"
        f"- Amount Offered: {amt_str}\n"
        f"- UPI / Payment Ref: {upi_txn_id}\n"
        f"- Date: {date_label}"
        f"{sankalpam_line}\n\n"
        f"Your offering directly sustains our Annadhanam Seva, traditional bhajan instruments, and devotional gatherings.\n"
        f"May Sri Kanchi Mahaperiyava and Sri Adi Shankaracharya shower grace, peace, and prosperity upon you and your family.\n\n"
        f"With devotion,\nBhajan Sankara Collective\n"
        f"Email: bhajansankara@gmail.com | Web: https://bhajansankara.onrender.com\n"
    )

    esc = html.escape
    sankalpam_html = (
        f'<div><strong>Sankalpam / Purpose:</strong> {esc(sankalpam.strip())}</div>'
        if sankalpam and sankalpam.strip()
        else ""
    )

    html_body = f"""<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#FAF6EE;font-family:'Segoe UI',Arial,sans-serif;color:#161B26;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5D9C3;border-radius:16px;overflow:hidden;">
    <div style="background:#4A180D;color:#FAF6EE;padding:22px 24px;text-align:center;">
      <div style="font-size:11.5px;letter-spacing:0.12em;text-transform:uppercase;color:#F4C97A;font-weight:700;">
        Sri Kanchi Mahaperiyava &amp; Sri Adi Shankaracharya Blessings
      </div>
      <h1 style="margin:6px 0 0;font-size:22px;font-family:Georgia,serif;">Bhajan Sankara — Thank You for Your Seva</h1>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 12px;font-size:15.5px;">Namaskaram <strong>{esc(donor_name)}</strong>,</p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#3B4252;">
        We offer our heartfelt gratitude for your generous Seva contribution. Your support preserves traditional Bhajana Sampradayam, sacred instruments, and Annadhanam offerings.
      </p>
      <div style="background:#FAF6EE;border:1px solid #E5D9C3;border-left:4px solid #4A180D;border-radius:12px;padding:16px;font-size:14px;line-height:1.75;">
        <div><strong>Reference ID:</strong> {esc(seva_code)}</div>
        <div><strong>Seva Category:</strong> {esc(category)}</div>
        <div><strong>Amount Offered:</strong> <span style="color:#4A180D;font-weight:700;">{esc(amt_str)}</span></div>
        <div><strong>Transaction Ref:</strong> {esc(upi_txn_id)}</div>
        <div><strong>Date:</strong> {esc(date_label)}</div>
        {sankalpam_html}
      </div>
      <div style="margin-top:18px;padding:14px;background:#F3ECE0;border:1px solid #D9C8A9;border-radius:10px;color:#4A180D;font-size:13.5px;line-height:1.6;">
        <em>“May the boundless grace of Sri Kanchi Mahaperiyava and Sri Adi Shankaracharya bless you and your family with health, harmony, and spiritual joy.”</em>
      </div>
      <p style="margin:20px 0 0;font-size:13px;color:#525969;border-top:1px solid #E5D9C3;padding-top:14px;">
        With devotion,<br/>
        <strong>Bhajan Sankara Collective</strong><br/>
        <span style="font-size:12px;color:#6B7280;">bhajansankara@gmail.com</span>
      </p>
    </div>
  </div>
</body>
</html>"""

    return subject, plain_text, html_body


def send_seva_thankyou_email(
    recipient_email: str,
    donor_name: str,
    category: str,
    amount: float,
    seva_code: str,
    upi_txn_id: str,
    sankalpam: str = "",
    seva_date: str = "",
) -> dict[str, Any]:
    recipient = (recipient_email or "").strip()
    subject, plain_text, html_body = build_seva_thankyou_email_bodies(
        donor_name=donor_name,
        category=category,
        amount=amount,
        seva_code=seva_code,
        upi_txn_id=upi_txn_id,
        sankalpam=sankalpam,
        seva_date=seva_date,
    )
    if not recipient:
        return {
            "sent": False,
            "smtp_status": "skipped_no_email",
            "subject": subject,
            "error_detail": "No donor email address provided.",
            "provider_used": "",
        }
    return deliver_raw_email(
        recipient_email=recipient,
        recipient_name=donor_name,
        subject=subject,
        html_body=html_body,
        plain_text=plain_text,
        log_ref=seva_code,
    )
