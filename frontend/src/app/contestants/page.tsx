"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Users,
  Plus,
  Upload,
  Download,
  FileSpreadsheet,
  Search,
  Edit3,
  Trash2,
} from "lucide-react";
import { apiDownload, apiFetch } from "@/lib/api";
import type { Contestant } from "@/lib/types";
import { useContest } from "@/contexts/ContestContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  Drawer,
  EmptyState,
  LoadingState,
  PageHeader,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";

export default function ContestantsPage() {
  const { activeContest } = useContest();
  const { notify } = useToast();

  const [list, setList] = useState<Contestant[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [schoolFilter, setSchoolFilter] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Contestant | null>(null);
  const [importResult, setImportResult] = useState<{
    created: number;
    duplicates: string[];
  } | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    sbd: "",
    full_name: "",
    dob: "",
    class_name: "",
    school: "",
    organization: "",
    exam_room: "",
    status: "active" as "active" | "disqualified" | "absent",
  });

  const load = useCallback(async () => {
    if (!activeContest) {
      setList([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (schoolFilter) qs.set("school", schoolFilter);
      const rows = await apiFetch<Contestant[]>(
        `/api/contests/${activeContest.id}/contestants?${qs.toString()}`
      );
      setList(rows);
      setSelectedIds([]);
      setPage(1);
    } catch (err) {
      notify("error", "Không thể tải danh sách thí sinh", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, search, schoolFilter, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const schools = Array.from(new Set(list.map((c) => c.school).filter(Boolean))).sort();
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const paged = list.slice((page - 1) * pageSize, page * pageSize);

  const openCreate = () => {
    setEditing(null);
    setForm({
      sbd: "",
      full_name: "",
      dob: "",
      class_name: "",
      school: "",
      organization: "",
      exam_room: "",
      status: "active",
    });
    setDrawerOpen(true);
  };

  const openEdit = (c: Contestant) => {
    setEditing(c);
    setForm({
      sbd: c.sbd,
      full_name: c.full_name,
      dob: c.dob,
      class_name: c.class_name,
      school: c.school,
      organization: c.organization,
      exam_room: c.exam_room,
      status: c.status,
    });
    setDrawerOpen(true);
  };

  const handleImport = async (file: File) => {
    if (!activeContest) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch<{ created: number; duplicates: string[] }>(
        `/api/contests/${activeContest.id}/contestants/import`,
        { method: "POST", body: fd }
      );
      setImportResult(res);
      notify(
        "success",
        `Đã nhập ${res.created} thí sinh`,
        res.duplicates.length ? `Phát hiện ${res.duplicates.length} SBD trùng` : undefined
      );
      load();
    } catch (err) {
      notify("error", "Nhập danh sách thất bại", err instanceof Error ? err.message : "");
    }
  };

  if (!activeContest) {
    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn kỳ thi để quản lý danh sách thí sinh."
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý thí sinh"
        subtitle={`Kỳ thi: ${activeContest.name} · Ánh xạ tự động thư mục bài làm Themis theo Số báo danh (SBD).`}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                apiDownload(
                  `/api/contests/${activeContest.id}/contestants/template/excel`,
                  "Mau_Danh_Sach_Thi_Sinh.xlsx"
                )
              }
            >
              <FileSpreadsheet className="h-4 w-4" /> Tải mẫu Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Nhập Excel/CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                apiDownload(
                  `/api/contests/${activeContest.id}/contestants/export/excel`,
                  `ThiSinh_${activeContest.code}.xlsx`
                )
              }
            >
              <Download className="h-4 w-4" /> Xuất Excel
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Thêm thí sinh
            </Button>
          </>
        }
      />

      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImport(f);
          e.target.value = "";
        }}
      />

      {importResult && (
        <Card className="p-4 bg-[#F8F7F2] border-[#DED9CE] flex items-start justify-between gap-3 text-[14px]">
          <div>
            <div className="font-semibold text-[#16A34A]">
              Nhập thành công {importResult.created} thí sinh mới.
            </div>
            {importResult.duplicates.length > 0 && (
              <div className="mt-1 text-[#D97706]">
                Các SBD trùng bị bỏ qua: {importResult.duplicates.slice(0, 5).join("; ")}
                {importResult.duplicates.length > 5 && ` và ${importResult.duplicates.length - 5} dòng khác`}
              </div>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => setImportResult(null)}>Đóng</Button>
        </Card>
      )}

      {/* Search & Bulk Actions */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo SBD, họ tên, lớp, trường..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={schoolFilter}
          onChange={(e) => setSchoolFilter(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14.5px]"
        >
          <option value="">Tất cả trường</option>
          {schools.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        {selectedIds.length > 0 && (
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              await apiFetch(`/api/contests/${activeContest.id}/contestants/bulk-delete`, {
                method: "POST",
                body: JSON.stringify(selectedIds),
              });
              notify("success", `Đã xóa ${selectedIds.length} thí sinh`);
              load();
            }}
          >
            <Trash2 className="h-4 w-4" /> Xóa đã chọn ({selectedIds.length})
          </Button>
        )}
      </Card>

      {loading ? (
        <LoadingState />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="Chưa có thí sinh nào"
          description="Thêm thí sinh thủ công hoặc nhập hàng loạt từ tệp Excel/CSV."
          action={<Button onClick={openCreate}>Thêm thí sinh</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-[14.5px] border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F8F7F2] border-b border-[#DED9CE]">
                <tr className="text-left text-[#78716C]">
                  <th className="py-3 px-3 w-10">
                    <input
                      type="checkbox"
                      checked={paged.length > 0 && selectedIds.length === paged.length}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? paged.map((r) => r.id) : [])
                      }
                      className="accent-[#9B3F26]"
                    />
                  </th>
                  <th className="py-3 px-3 font-semibold">SBD</th>
                  <th className="py-3 px-3 font-semibold">Họ và tên</th>
                  <th className="py-3 px-3 font-semibold">Lớp</th>
                  <th className="py-3 px-3 font-semibold">Trường</th>
                  <th className="py-3 px-3 font-semibold">Đơn vị</th>
                  <th className="py-3 px-3 font-semibold">Phòng thi</th>
                  <th className="py-3 px-3 font-semibold">Trạng thái</th>
                  <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DED9CE]">
                {paged.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8F7F2]/60">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                          )
                        }
                        className="accent-[#9B3F26]"
                      />
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#9B3F26]">{c.sbd}</td>
                    <td className="py-2.5 px-3 font-medium text-[#292524]">{c.full_name}</td>
                    <td className="py-2.5 px-3 text-[#78716C]">{c.class_name || "—"}</td>
                    <td className="py-2.5 px-3 text-[#292524]">{c.school || "—"}</td>
                    <td className="py-2.5 px-3 text-[#78716C]">{c.organization || "—"}</td>
                    <td className="py-2.5 px-3 text-[#78716C]">{c.exam_room || "—"}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`rounded-[6px] px-2 py-0.5 text-[12.5px] font-medium ${
                          c.status === "active"
                            ? "bg-[#ECFDF3] text-[#16A34A]"
                            : c.status === "disqualified"
                            ? "bg-[#FEF2F2] text-[#DC2626]"
                            : "bg-[#F5F4EF] text-[#78716C]"
                        }`}
                      >
                        {c.status === "active"
                          ? "Dự thi"
                          : c.status === "disqualified"
                          ? "Đình chỉ"
                          : "Vắng"}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1">
                      <Button variant="ghost" size="sm" onClick={() => openEdit(c)}>
                        <Edit3 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[#DC2626] hover:bg-[#FEF2F2]"
                        onClick={async () => {
                          await apiFetch(`/api/contests/${activeContest.id}/contestants/${c.id}`, {
                            method: "DELETE",
                          });
                          notify("success", `Đã xóa thí sinh ${c.sbd}`);
                          load();
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-[#DED9CE] text-[14px] text-[#78716C]">
              <span>
                Hiển thị {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, list.length)} / {list.length} thí sinh
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Trước
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Add / Edit Contestant Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Cập nhật thí sinh ${editing.sbd}` : "Thêm thí sinh mới"}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (editing) {
                await apiFetch(`/api/contests/${activeContest.id}/contestants/${editing.id}`, {
                  method: "PATCH",
                  body: JSON.stringify(form),
                });
                notify("success", `Đã cập nhật thí sinh ${form.sbd}`);
              } else {
                await apiFetch(`/api/contests/${activeContest.id}/contestants`, {
                  method: "POST",
                  body: JSON.stringify(form),
                });
                notify("success", `Đã thêm thí sinh ${form.sbd}`);
              }
              setDrawerOpen(false);
              load();
            } catch (err) {
              notify("error", "Lưu thất bại", err instanceof Error ? err.message : "");
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Số báo danh (SBD) *</label>
              <input
                required
                value={form.sbd}
                onChange={(e) => setForm({ ...form, sbd: e.target.value })}
                className={`${inputClass} font-mono`}
                placeholder="VD: SBD005"
              />
            </div>
            <div>
              <label className={labelClass}>Ngày sinh</label>
              <input
                type="date"
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>Họ và tên *</label>
            <input
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Lớp</label>
              <input
                value={form.class_name}
                onChange={(e) => setForm({ ...form, class_name: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Phòng thi</label>
              <input
                value={form.exam_room}
                onChange={(e) => setForm({ ...form, exam_room: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>Trường</label>
            <input
              value={form.school}
              onChange={(e) => setForm({ ...form, school: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Đơn vị (Sở / Phòng GD&ĐT)</label>
            <input
              value={form.organization}
              onChange={(e) => setForm({ ...form, organization: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Trạng thái</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as "active" | "disqualified" | "absent" })}
              className={inputClass}
            >
              <option value="active">Dự thi</option>
              <option value="absent">Vắng thi</option>
              <option value="disqualified">Đình chỉ thi</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DED9CE]">
            <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>Hủy</Button>
            <Button type="submit">{editing ? "Lưu thay đổi" : "Thêm thí sinh"}</Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
