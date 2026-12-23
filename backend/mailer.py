import logging
import smtplib
import ssl
from contextlib import contextmanager, suppress
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr
from os import getenv
from urllib.parse import unquote, urlsplit

from fastapi import HTTPException


def mail_configured():
    return bool(getenv("SMTP_URL", "").strip() and getenv("MAIL_FROM", "").strip())


@contextmanager
def mail_connection():
    """Authenticate once. Never include addresses, server replies or credentials in logs."""
    stage = "configuration"
    smtp = None
    try:
        server = urlsplit(getenv("SMTP_URL", "").strip())
        timeout = int(getenv("SMTP_TIMEOUT_SECONDS", "25"))
        if (
            server.scheme not in ("smtps", "smtp")
            or not server.hostname
            or not mail_configured()
            or server.path not in ("", "/")
            or server.query
            or server.fragment
            or not 1 <= timeout <= 90
        ):
            raise ValueError
        tls = server.scheme == "smtps"
        port = server.port or (465 if tls else 587)
        username = unquote(server.username or "")
        password = unquote(server.password or "")
        if server.hostname == "smtp.gmail.com":
            password = password.replace(" ", "")
            if (
                not username
                or not password
                or (port == 465 and not tls)
                or (port == 587 and tls)
            ):
                raise ValueError
        ctx = ssl.create_default_context()
        stage = "connection"
        transports = [(tls, port)]
        if server.hostname == "smtp.gmail.com" and port in (465, 587):
            transports.append((not tls, 587 if tls else 465))
        for index, (implicit, smtp_port) in enumerate(transports):
            try:
                if implicit:
                    smtp = smtplib.SMTP_SSL(
                        server.hostname, smtp_port, context=ctx, timeout=timeout
                    )
                else:
                    smtp = smtplib.SMTP(server.hostname, smtp_port, timeout=timeout)
                    stage = "starttls"
                    smtp.starttls(context=ctx)
                break
            except (
                ssl.SSLError,
                smtplib.SMTPResponseException,
                smtplib.SMTPNotSupportedError,
            ):
                raise
            except (ConnectionError, TimeoutError, smtplib.SMTPServerDisconnected):
                # Only switch ports before credentials or message data have been sent.
                if index + 1 == len(transports):
                    raise
                if smtp is not None:
                    smtp.close()
                    smtp = None
                stage = "alternate TLS connection"
        if username:
            stage = "authentication"
            smtp.login(username, password)
        stage = "submission"
        yield smtp
    except (OSError, ValueError, TypeError, smtplib.SMTPException) as exc:
        logging.getLogger(__name__).warning(
            "SMTP %s failed (%s, status %s)",
            stage,
            type(exc).__name__,
            getattr(exc, "smtp_code", "unavailable"),
        )
        if isinstance(exc, PermissionError):
            logging.getLogger(__name__).warning(
                "Outbound SMTP denied. Check network permissions for the backend process."
            )
        raise HTTPException(
            503,
            "We could not send a code. Please retry shortly or contact support if this continues.",
        ) from None
    finally:
        if smtp is not None:
            # QUIT may time out after the server accepted DATA. The code is already valid.
            with suppress(OSError, smtplib.SMTPException):
                smtp.quit()
            with suppress(OSError, smtplib.SMTPException):
                smtp.close()


def send_code(address, purpose, code):
    if purpose != "reset":
        raise ValueError("Only password recovery supports codes")
    with mail_connection() as smtp:
        mail = EmailMessage()
        mail["To"] = address
        mail["From"] = getenv("MAIL_FROM").strip()
        mail["Date"] = formatdate(localtime=False, usegmt=True)
        mail["Message-ID"] = make_msgid(domain=parseaddr(mail["From"])[1].split("@")[-1])
        mail["Auto-Submitted"] = "auto-generated"
        action = "reset your password"
        mail["Subject"] = "VOYANTA AI password reset code"
        mail.set_content(
            f"Your code to {action} is {code}. It expires in 10 minutes. Never share this code. If you did not request it, ignore this email."
        )
        # Only retry explicit temporary rejections. A disconnect after DATA
        # is ambiguous and must never trigger a duplicate message.
        try:
            refused = smtp.send_message(mail)
        except smtplib.SMTPDataError as exc:
            if not 400 <= exc.smtp_code < 500 or exc.smtp_code == 421:
                raise
            from time import sleep

            sleep(1)
            refused = smtp.send_message(mail)
        if refused:
            raise smtplib.SMTPException("Recipient rejected")
