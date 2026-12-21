"""Set an admin's password at startup when ADMIN_RESET_EMAIL and ADMIN_RESET_PASSWORD are set.

Used to recover admin access without database access. The password comes from a GitHub
Actions secret, never from the repository. Creates the admin if the email does not exist.
"""
import os
import uuid

import models
from auth import hash_password
from database import SessionLocal


# One-time recovery requested 2026-12-21: a bcrypt hash only (never the password). Applied once, then
# recorded in app_settings so a later password change is not overwritten on the next restart.
ONE_TIME_RESETS = [
    ("phonetic1018@gmail.com", "$2b$13$duDBsWhmOxO17MWX1veliORpGP1H4KMRpIs1lVI4Its67n0obP8mG"),
]


def apply_one_time_resets() -> None:
    db = SessionLocal()
    try:
        for email, pw_hash in ONE_TIME_RESETS:
            marker = f"admin_reset_applied:{email}:{pw_hash[-12:]}"
            if db.query(models.AppSetting).filter(models.AppSetting.key == marker).first():
                continue
            user = db.query(models.User).filter(models.User.email.ilike(email)).first()
            if user is None:
                user = models.User(id=f"u-admin-{uuid.uuid4().hex[:12]}", email=email, role="admin", status="active",
                                   password_hash=pw_hash)
                db.add(user)
            else:
                user.password_hash = pw_hash
                user.role = "admin"
                user.status = "active"
            db.add(models.AppSetting(key=marker, value="1"))
            db.commit()
            print(f"[Backend] One-time admin reset applied for {email}")
    finally:
        db.close()


def main() -> None:
    apply_one_time_resets()
    email = (os.getenv("ADMIN_RESET_EMAIL") or "").strip().lower()
    password = os.getenv("ADMIN_RESET_PASSWORD") or ""
    if not email or len(password) < 8:
        return
    db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.email.ilike(email)).first()
        if user is None:
            user = models.User(id=f"u-admin-{uuid.uuid4().hex[:12]}", email=email, role="admin", status="active",
                               password_hash=hash_password(password))
            db.add(user)
            print(f"[Backend] Created admin {email}")
        else:
            user.password_hash = hash_password(password)
            user.role = "admin"
            user.status = "active"
            print(f"[Backend] Reset admin password for {email}")
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    main()
