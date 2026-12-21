"""Set an admin's password at startup when ADMIN_RESET_EMAIL and ADMIN_RESET_PASSWORD are set.

Used to recover admin access without database access. The password comes from a GitHub
Actions secret, never from the repository. Creates the admin if the email does not exist.
"""
import os
import uuid

import models
from auth import hash_password
from database import SessionLocal


def main() -> None:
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
