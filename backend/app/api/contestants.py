from __future__ import annotations

import csv
import io
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, require_teacher
from app.core.audit import write_audit_log
from app.database import get_db
from app.models import Contest, Contestant, User
from app.schemas.common import ContestantCreate, ContestantOut, ContestantUpdate

router = APIRouter(prefix="/api/contests/{contest_id}/contestants", tags=["Quản lý Thí sinh"])


@router.get("", response_model=list[ContestantOut])
async def list_contestants(
    contest_id: str,
    search: str = Query(default=""),
    school: str = Query(default=""),
    class_name: str = Query(default=""),
    exam_room: str = Query(default=""),
    status_filter: str = Query(default=""),
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> list[ContestantOut]:
    rows = (
        await db.execute(select(Contestant).where(Contestant.contest_id == contest_id).order_by(Contestant.sbd))
    ).scalars().all()
    if search.strip():
        q = search.strip().lower()
        rows = [
            r for r in rows
            if q in r.sbd.lower() or q in r.full_name.lower() or q in r.school.lower() or q in r.class_name.lower()
        ]
    if school.strip():
        rows = [r for r in rows if r.school == school]
    if class_name.strip():
        rows = [r for r in rows if r.class_name == class_name]
    if exam_room.strip():
        rows = [r for r in rows if r.exam_room == exam_room]
    if status_filter.strip():
        rows = [r for r in rows if r.status == status_filter]
    return [ContestantOut.model_validate(r) for r in rows]


@router.post("", response_model=ContestantOut, status_code=status.HTTP_201_CREATED)
async def create_contestant(
    contest_id: str,
    payload: ContestantCreate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> ContestantOut:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    sbd = payload.sbd.strip()
    dup = (
        await db.execute(select(Contestant).where(Contestant.contest_id == contest_id, Contestant.sbd == sbd))
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=409, detail=f"Số báo danh '{sbd}' đã tồn tại trong kỳ thi.")

    c = Contestant(
        contest_id=contest_id,
        sbd=sbd,
        full_name=payload.full_name.strip(),
        dob=payload.dob.strip(),
        class_name=payload.class_name.strip(),
        school=payload.school.strip(),
        organization=payload.organization.strip(),
        exam_room=payload.exam_room.strip(),
        status=payload.status,
    )
    db.add(c)
    await db.flush()
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="contestant.create", resource_type="contestant", resource_id=c.id,
        message=f"Thêm thí sinh {c.sbd} - {c.full_name}.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return ContestantOut.model_validate(c)


@router.patch("/{contestant_id}", response_model=ContestantOut)
async def update_contestant(
    contest_id: str,
    contestant_id: str,
    payload: ContestantUpdate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> ContestantOut:
    c = (
        await db.execute(select(Contestant).where(Contestant.id == contestant_id, Contestant.contest_id == contest_id))
    ).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy thí sinh.")

    data = payload.model_dump(exclude_unset=True)
    if "sbd" in data and data["sbd"] and data["sbd"].strip() != c.sbd:
        dup = (
            await db.execute(
                select(Contestant).where(Contestant.contest_id == contest_id, Contestant.sbd == data["sbd"].strip())
            )
        ).scalar_one_or_none()
        if dup:
            raise HTTPException(status_code=409, detail=f"Số báo danh '{data['sbd']}' bị trùng.")
    for k, v in data.items():
        setattr(c, k, v.strip() if isinstance(v, str) else v)

    await write_audit_log(
        db, user=user, contest_id=contest_id, action="contestant.update", resource_type="contestant", resource_id=c.id,
        message=f"Cập nhật thí sinh {c.sbd}.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return ContestantOut.model_validate(c)


@router.delete("/{contestant_id}")
async def delete_contestant(
    contest_id: str,
    contestant_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    c = (
        await db.execute(select(Contestant).where(Contestant.id == contestant_id, Contestant.contest_id == contest_id))
    ).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy thí sinh.")
    sbd = c.sbd
    await db.delete(c)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="contestant.delete", resource_type="contestant", resource_id=contestant_id,
        message=f"Xóa thí sinh {sbd}.", ip_address=get_client_ip(request), severity="warning"
    )
    await db.commit()
    return {"message": f"Đã xóa thí sinh {sbd}."}


@router.post("/bulk-delete")
async def bulk_delete_contestants(
    contest_id: str,
    ids: list[str],
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    rows = (
        await db.execute(
            select(Contestant).where(Contestant.contest_id == contest_id, Contestant.id.in_(ids))
        )
    ).scalars().all()
    count = len(rows)
    for r in rows:
        await db.delete(r)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="contestant.bulk_delete", resource_type="contestant",
        message=f"Xóa hàng loạt {count} thí sinh.", ip_address=get_client_ip(request), severity="warning"
    )
    await db.commit()
    return {"deleted": count}


@router.get("/template/excel")
async def download_excel_template(
    contest_id: str,
    _user: User = Depends(require_teacher),
) -> StreamingResponse:
    wb = Workbook()
    ws = wb.active
    ws.title = "DanhSachThiSinh"
    headers = ["SBD", "Họ và tên", "Ngày sinh", "Lớp", "Trường", "Đơn vị", "Phòng thi", "Trạng thái"]
    ws.append(headers)
    fill = PatternFill(start_color="9B3F26", end_color="9B3F26", fill_type="solid")
    for c in ws[1]:
        c.fill = fill
        c.font = Font(bold=True, color="FFFFFF")
    ws.append(["SBD005", "Hoàng Minh Đức", "2009-05-18", "11 Tin", "THPT Chuyên Khoa học Tự nhiên", "ĐHQG Hà Nội", "Phòng 01", "active"])
    ws.append(["SBD006", "Vũ Ngọc Lan", "2010-02-20", "10 Tin", "THPT Chuyên Trần Phú", "Sở GD&ĐT Hải Phòng", "Phòng 02", "active"])
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 22
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Mau_Danh_Sach_Thi_Sinh.xlsx"'},
    )


@router.post("/import")
async def import_contestants_file(
    contest_id: str,
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Import contestants from Excel (.xlsx) or CSV (.csv) with duplicate SBD detection."""
    filename = (file.filename or "").lower()
    raw = await file.read()
    parsed_rows: list[list[str]] = []

    if filename.endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        ws = wb.active
        for row in ws.iter_rows(values_only=True):
            parsed_rows.append([str(cell).strip() if cell is not None else "" for cell in row])
    elif filename.endswith(".csv"):
        text = raw.decode("utf-8-sig", errors="replace")
        reader = csv.reader(io.StringIO(text))
        for row in reader:
            parsed_rows.append([c.strip() for c in row])
    else:
        raise HTTPException(status_code=400, detail="Chỉ hỗ trợ tệp Excel (.xlsx) hoặc CSV (.csv).")

    if not parsed_rows:
        raise HTTPException(status_code=400, detail="Tệp không có dữ liệu.")

    # Skip header row if first cell looks like header
    start = 1 if parsed_rows[0] and parsed_rows[0][0].lower() in ("sbd", "số báo danh", "so bao danh", "code") else 0

    existing_sbds = {
        c.sbd.upper()
        for c in (await db.execute(select(Contestant).where(Contestant.contest_id == contest_id))).scalars().all()
    }
    seen_in_file: set[str] = set()
    created = 0
    duplicates: list[str] = []
    skipped_empty = 0

    for idx, r in enumerate(parsed_rows[start:], start=start + 1):
        if len(r) < 2 or not r[0] or not r[1]:
            skipped_empty += 1
            continue
        sbd = r[0]
        sbd_key = sbd.upper()
        if sbd_key in existing_sbds or sbd_key in seen_in_file:
            duplicates.append(f"Dòng {idx}: SBD '{sbd}' bị trùng")
            continue
        seen_in_file.add(sbd_key)
        db.add(
            Contestant(
                contest_id=contest_id,
                sbd=sbd,
                full_name=r[1],
                dob=r[2] if len(r) > 2 else "",
                class_name=r[3] if len(r) > 3 else "",
                school=r[4] if len(r) > 4 else "",
                organization=r[5] if len(r) > 5 else "",
                exam_room=r[6] if len(r) > 6 else "",
                status=(r[7] if len(r) > 7 and r[7] in ("active", "disqualified", "absent") else "active"),
            )
        )
        created += 1

    await write_audit_log(
        db, user=user, contest_id=contest_id, action="contestant.import", resource_type="contestant",
        message=f"Nhập {created} thí sinh từ tệp '{file.filename}' ({len(duplicates)} trùng SBD).",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return {
        "created": created,
        "duplicates": duplicates,
        "skipped_empty": skipped_empty,
    }


@router.get("/export/excel")
async def export_contestants_excel(
    contest_id: str,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    rows = (
        await db.execute(select(Contestant).where(Contestant.contest_id == contest_id).order_by(Contestant.sbd))
    ).scalars().all()
    wb = Workbook()
    ws = wb.active
    ws.title = "DanhSachThiSinh"
    ws.append(["SBD", "Họ và tên", "Ngày sinh", "Lớp", "Trường", "Đơn vị", "Phòng thi", "Trạng thái"])
    for r in rows:
        ws.append([r.sbd, r.full_name, r.dob, r.class_name, r.school, r.organization, r.exam_room, r.status])
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Danh_Sach_Thi_Sinh.xlsx"'},
    )
