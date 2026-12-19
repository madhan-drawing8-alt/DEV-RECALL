"""Optional transactional SMTP email service for password recovery."""

from dataclasses import dataclass
from email.message import EmailMessage
import smtplib

from app.core.config import Settings


@dataclass(frozen=True)
class EmailDeliveryResult:
    """Outcome metadata for an email dispatch attempt (never contains secrets/tokens)."""

    configured: bool
    sent: bool
    detail: str | None = None


class EmailDeliveryService:
    """Dispatches password reset links when SMTP credentials are configured."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def is_configured(self) -> bool:
        """Return True only when explicit SMTP delivery configuration is complete."""
        return self._settings.is_email_delivery_configured

    def build_reset_link(self, raw_token: str) -> str:
        """Construct the frontend password reset link without logging or exposing tokens."""
        base = self._settings.frontend_base_url.rstrip("/")
        return f"{base}/reset-password?token={raw_token}"

    def send_password_reset_email(
        self,
        *,
        recipient_email: str,
        recipient_name: str | None,
        raw_token: str,
        expire_minutes: int,
    ) -> EmailDeliveryResult:
        """Send a password reset email if SMTP is configured; otherwise return unconfigured."""
        if not self.is_configured:
            return EmailDeliveryResult(
                configured=False,
                sent=False,
                detail="Transactional email delivery is not configured on this server.",
            )

        assert self._settings.smtp_host is not None
        assert self._settings.email_from is not None

        reset_link = self.build_reset_link(raw_token)
        greeting = f"Hi {recipient_name}," if recipient_name else "Hello,"

        msg = EmailMessage()
        msg["Subject"] = "DEVRECALL Password Reset Request"
        msg["From"] = self._settings.email_from
        msg["To"] = recipient_email
        msg.set_content(
            f"{greeting}\n\n"
            "We received a request to reset your DEVRECALL password.\n\n"
            f"Reset link (valid for {expire_minutes} minutes, single-use):\n"
            f"{reset_link}\n\n"
            "If you did not request this reset, you can safely ignore this message.\n"
        )

        try:
            with smtplib.SMTP(
                self._settings.smtp_host,
                self._settings.smtp_port,
                timeout=10,
            ) as server:
                server.ehlo()
                if self._settings.smtp_use_tls:
                    server.starttls()
                    server.ehlo()
                if (
                    self._settings.smtp_username
                    and self._settings.smtp_password is not None
                ):
                    server.login(
                        self._settings.smtp_username,
                        self._settings.smtp_password.get_secret_value(),
                    )
                server.send_message(msg)
        except OSError as exc:
            return EmailDeliveryResult(
                configured=True,
                sent=False,
                detail=f"SMTP delivery failed: {exc.__class__.__name__}",
            )

        return EmailDeliveryResult(configured=True, sent=True)
