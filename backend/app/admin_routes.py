import base64
import csv
import hashlib
import hmac
import io
import json
import zipfile
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import inspect, text

from app.config import settings
from app.database import engine

router = APIRouter(prefix="/api/admin")

# 允许导出的表（与 models.py 对应，避免任意表暴露）
ALLOWED_TABLES = {
    "user_sessions",
    "click_events",
    "page_events",
    "chat_messages",
    "reply_timings",
}


class LoginRequest(BaseModel):
    password: str


def _sign(payload: str) -> str:
    return hmac.new(settings.admin_password.encode(), payload.encode(), hashlib.sha256).hexdigest()


def _make_token() -> str:
    expires = int((datetime.now(timezone.utc) + timedelta(hours=12)).timestamp())
    payload = base64.urlsafe_b64encode(json.dumps({"exp": expires}).encode()).decode()
    return f"{payload}.{_sign(payload)}"


def _verify_token(token: str) -> bool:
    try:
        payload, signature = token.split(".", 1)
        if not hmac.compare_digest(signature, _sign(payload)):
            return False
        data = json.loads(base64.urlsafe_b64decode(payload.encode()).decode())
        return data.get("exp", 0) > int(datetime.now(timezone.utc).timestamp())
    except Exception:
        return False


def _require_admin(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="需要管理员登录")
    if not _verify_token(authorization.removeprefix("Bearer ").strip()):
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    return True


@router.post("/login")
def login(payload: LoginRequest):
    if not payload.password or payload.password != settings.admin_password:
        raise HTTPException(status_code=401, detail="密码错误")
    return {"token": _make_token()}


@router.get("/tables")
def list_tables(_: bool = Depends(_require_admin)):
    inspector = inspect(engine)
    report = {}
    for table in ALLOWED_TABLES:
        if inspector.has_table(table):
            count = engine.connect().execute(text(f'SELECT COUNT(*) FROM "{table}"')).scalar_one()
            report[table] = {"count": count}
    return {"tables": report}


@router.get("/table/{table}")
def read_table(
    table: str,
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    _: bool = Depends(_require_admin),
):
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=404, detail="未知表")
    inspector = inspect(engine)
    if not inspector.has_table(table):
        raise HTTPException(status_code=404, detail="表不存在")
    columns = [col["name"] for col in inspector.get_columns(table)]
    with engine.connect() as conn:
        total = conn.execute(text(f'SELECT COUNT(*) FROM "{table}"')).scalar_one()
        rows = conn.execute(
            text(f'SELECT * FROM "{table}" ORDER BY 1 DESC LIMIT :limit OFFSET :offset'),
            {"limit": limit, "offset": offset},
        ).mappings().all()
    return {"table": table, "columns": columns, "rows": [dict(row) for row in rows], "total": total}


@router.get("/export/{table}")
def export_table(
    table: str,
    _: bool = Depends(_require_admin),
):
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=404, detail="未知表")
    inspector = inspect(engine)
    if not inspector.has_table(table):
        raise HTTPException(status_code=404, detail="表不存在")
    columns = [col["name"] for col in inspector.get_columns(table)]

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(columns)
    with engine.connect() as conn:
        for row in conn.execute(text(f'SELECT * FROM "{table}" ORDER BY 1')):
            writer.writerow([_csv_cell(value) for value in row])

    content = "\ufeff" + buffer.getvalue()
    filename = f"{table}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([content]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export-all")
def export_all(_: bool = Depends(_require_admin)):
    inspector = inspect(engine)
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
        for table in ALLOWED_TABLES:
            if not inspector.has_table(table):
                continue
            columns = [col["name"] for col in inspector.get_columns(table)]
            csv_buffer = io.StringIO()
            writer = csv.writer(csv_buffer)
            writer.writerow(columns)
            with engine.connect() as conn:
                for row in conn.execute(text(f'SELECT * FROM "{table}" ORDER BY 1')):
                    writer.writerow([_csv_cell(value) for value in row])
            zf.writestr(f"{table}.csv", "\ufeff" + csv_buffer.getvalue())

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return StreamingResponse(
        iter([archive.getvalue()]),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="anger_export_{stamp}.zip"'},
    )


def _csv_cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)