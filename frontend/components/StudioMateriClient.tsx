"use client";

// Studio Materi AKSPEN RUSA: studio khusus materi seperti
// editor novel, bukan form admin. Daftar materi kayak Karya,
// klik masuk editor full-screen satu artikel utuh (Rizieq,
// 2026-12-25: materi kayak artikel, bukan bagian-bagian kayak
// bab): header pill ringkas yang tidak kepotong di HP (kembali,
// judul truncate, menu ..., satu aksi utama Terbitkan),
// toolbar bawah sisip gambar + hitungan kata, pratinjau artikel.
// Tanpa status: Simpan = langsung terbit.
// Akses admin ke atas langsung boleh; guard server di API.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";
import { focusMenuItem, handleMenuKeyDown } from "@/components/menuKeyboard";
import Link from "@/components/LocaleLink";
import {
  adminCreateAkspenMaterial,
  adminCreateAkspenMaterialType,
  adminDeleteAkspenMaterial,
  adminDeleteAkspenMaterialType,
  adminListAkspenMaterialTypes,
  adminListAkspenMaterialsPage,
  adminPatchAkspenMaterial,
  adminUploadAkspenMaterialImage,
  akspenImageUrl,
  fetchMateriAccess,
  materiScheduledLabel,
  materiTypeId,
  scheduledFromLocalInput,
  scheduledToLocalInput,
  materiTypeLabel,
  type AkspenMaterial,
  type AkspenMaterialType,
} from "@/lib/akspen";
import { StudioMateriUjian } from "@/components/StudioMateriUjian";
import { AdminSelect } from "@/components/AdminUi";
import {
  insertMateriImage,
  joinMateriEditorSegments,
  materiBodyWordCount,
  parseMateriArticle,
  removeMateriEditorSegment,
  renderMateriInline,
  setMateriEditorSegmentSize,
  splitMateriEditorSegments,
  type MateriEditorSegment,
} from "@/lib/akspenMateri";
import { ChapterImageSizePanel } from "@/components/ChapterImageSizePanel";
import { ApiError } from "@/lib/api";

type Draft = {
  id?: string;
  title: string;
  slug: string;
  theme: string;
  /** Tipe dinamis terpilih ("" = tanpa tipe). */
  type_id: string;
  /** Materi lama sudah bertipe: mengosongkan harus terkirim. */
  hadType: boolean;
  summary: string;
  image_url: string;
  level: string;
  duration: string;
  keywords: string;
  sort_order: number;
  /** Jadwal publish, nilai datetime-local; "" = langsung. */
  scheduled_at: string;
  body: string;
};

// Alt bawaan sisip gambar ("Gambar materi") bukan keterangan
// sungguhan: jangan tampilkan sebagai caption, sama reader.
const GENERIC_MATERI_IMAGE_ALT = new Set(["gambar materi", "gambar", "image"]);

/**
 * Satu potongan teks editor tersegmentasi: textarea auto-grow
 * (scroll cuma satu di kolom editor), isinya slice body apa
 * adanya termasuk baris kosong pemisah di tepinya.
 */
function MateriSegmentTextarea({
  value,
  placeholder,
  ariaLabel,
  className,
  textareaRef,
  onChange,
  onFocus,
  onSelect,
}: {
  value: string;
  placeholder?: string;
  ariaLabel: string;
  className: string;
  textareaRef: (el: HTMLTextAreaElement | null) => void;
  onChange: (value: string) => void;
  onFocus: (el: HTMLTextAreaElement) => void;
  onSelect: (el: HTMLTextAreaElement) => void;
}) {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const grow = () => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    grow();
    window.addEventListener("resize", grow);
    return () => window.removeEventListener("resize", grow);
  }, [value]);
  return (
    <textarea
      ref={(el) => {
        innerRef.current = el;
        textareaRef(el);
      }}
      aria-label={ariaLabel}
      rows={1}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onFocus={(e) => onFocus(e.currentTarget)}
      onSelect={(e) => onSelect(e.currentTarget)}
      className={className}
    />
  );
}

/**
 * Blok gambar inline di editor: figure beneran selebar persen
 * tersimpan, klik (atau Enter/Spasi) memilihnya dan membuka
 * panel ukuran bersama. Gambar gagal dimuat tetap tampil
 * sebagai kotak yang bisa diklik buat resize/hapus, tidak
 * hilang diam-diam seperti di reader.
 */
function MateriEditorImage({
  segment,
  index,
  selected,
  onSelect,
}: {
  segment: Extract<MateriEditorSegment, { type: "image" }>;
  index: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const caption = GENERIC_MATERI_IMAGE_ALT.has(segment.alt.trim().toLowerCase())
    ? ""
    : segment.alt.trim();
  return (
    <figure
      data-materi-image-index={index}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`Gambar materi${caption ? `: ${caption}` : ""}. Klik untuk mengubah ukuran atau menghapus.`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onSelect();
      }}
      style={{ width: `${segment.sizePercent}%` }}
      className={`mx-auto my-2 max-w-full cursor-pointer select-none rounded-lg ${
        selected ? "outline outline-2 outline-offset-4 outline-ice" : ""
      }`}
    >
      {failed ? (
        <span className="flex min-h-[120px] items-center justify-center rounded-lg border border-dashed border-ink/20 bg-ink/[0.03] px-4 text-center font-sans text-[13px] font-semibold leading-5 text-ink/55 dark:border-white/20 dark:bg-white/[0.03] dark:text-white/55">
          Gambar gagal dimuat. Klik untuk mengubah ukuran atau menghapusnya.
        </span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={akspenImageUrl(segment.url)}
          alt={caption || "Gambar materi"}
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="mx-auto block h-auto max-h-[70dvh] w-full max-w-full rounded-lg border border-ink/10 bg-ink/[0.03] object-contain dark:border-white/10 dark:bg-white/[0.03]"
        />
      )}
      {caption ? (
        <figcaption className="mt-2 text-center font-sans text-[13px] font-medium leading-5 text-ink/55 dark:text-white/55">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

export function StudioMateriClient() {
  const confirm = useConfirm();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  // Mode editor cover: masuk Studio Materi tapi hanya cover
  // yang boleh diganti (backend menolak perubahan lain).
  const [coverOnly, setCoverOnly] = useState(false);
  // Cek akses gagal (jaringan/server) bukan berarti tidak
  // berizin: tampilkan retry, bukan vonis "hanya admin".
  const [accessError, setAccessError] = useState(false);
  const [accessKey, setAccessKey] = useState(0);
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [types, setTypes] = useState<AkspenMaterialType[]>([]);
  const [newTypeName, setNewTypeName] = useState("");
  const [typeBusy, setTypeBusy] = useState(false);
  const [typeError, setTypeError] = useState("");
  const [typePopup, setTypePopup] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Snapshot draft terakhir yang tersimpan di server (atau saat
  // editor dibuka): pembanding dirty supaya keluar editor tidak
  // diam-diam membuang perubahan.
  const [savedDraft, setSavedDraft] = useState<Draft | null>(null);
  const [menu, setMenu] = useState(false);
  const [meta, setMeta] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const metaPanelRef = useRef<HTMLElement>(null);
  const metaTriggerRef = useRef<HTMLElement | null>(null);
  // Chrome editor (navbar atas + toolbar bawah) hide saat
  // scroll turun, muncul scroll naik, kayak editor penulis.
  const [chromeVisible, setChromeVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  // Popup Edit di daftar: judul, deskripsi, cover, dll tanpa
  // masuk editor isi (Rizieq, 2026-12-26).
  const [editing, setEditing] = useState<AkspenMaterial | null>(null);
  const [editKeywords, setEditKeywords] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editUploading, setEditUploading] = useState(false);
  const [editError, setEditError] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  // Gagal muat bukan daftar kosong, dan form (Materi Baru)
  // tidak dibuka sebelum daftar asli termuat.
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [listQuery, setListQuery] = useState("");
  const [listFilter, setListFilter] = useState("all");
  const [listSort, setListSort] = useState("urutan");
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const [totalMateri, setTotalMateri] = useState<number | null>(null);
  const [masihAda, setMasihAda] = useState(false);
  const masihAdaRef = useRef(false);
  useEffect(() => { masihAdaRef.current = masihAda; }, [masihAda]);
  // Editor tersegmentasi: segmen gambar terpilih (panel ukuran
  // bersama terbuka), segmen teks + kursor terakhir buat
  // toolbar format/sisip, dan ref textarea per segmen.
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);
  const focusedSegmentRef = useRef<{ index: number; start: number; end: number } | null>(null);
  const segmentRefs = useRef(new Map<number, HTMLTextAreaElement>());
  // Draft terbaru buat proses async (simpan/unggah) yang selesai
  // setelah user lanjut mengetik: jangan timpa ketikan barunya.
  const draftRef = useRef<Draft | null>(null);
  useEffect(() => { draftRef.current = draft; }, [draft]);

  const reload = async (): Promise<AkspenMaterial[] | null> => {
    try {
      const page = await adminListAkspenMaterialsPage();
      setMaterials(page.materials);
      setTotalMateri(page.total);
      setMasihAda(page.hasMore);
      masihAdaRef.current = page.hasMore;
      setListState("ready");
      setLastLoadedAt(new Date());
      return page.materials;
    } catch {
      // Daftar lama (kalau ada) dipertahankan, bukan dikosongkan.
      setListState("error");
      setError("Daftar materi belum bisa dimuat.");
      return null;
    }
  };

  // Materi yang sedang dibuka dicatat di URL (?materi=<id>)
  // pakai replaceState: reload halaman tetap masuk editor
  // materi itu, bukan mental ke daftar (Rizieq, 2026-12-26).
  const syncEditorUrl = (id?: string) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("materi", id);
    else url.searchParams.delete("materi");
    window.history.replaceState(null, "", url);
  };
  const restoredRef = useRef(false);

  const reloadTypes = async () => {
    try {
      setTypes(await adminListAkspenMaterialTypes());
      setTypeError("");
    } catch {
      setTypeError("Daftar tipe materi belum bisa dimuat.");
    }
  };

  // Buka lagi materi di URL (?materi=<id>, mis. dari tombol Isi
  // admin). Gagal muat: URL dibiarkan, retry bisa membuka lagi;
  // id tidak ditemukan di daftar yang sukses dimuat baru dibersihkan.
  const restoreFromUrl = (list: AkspenMaterial[] | null) => {
    if (!list || restoredRef.current) return;
    restoredRef.current = true;
    const id = new URLSearchParams(window.location.search).get("materi");
    const found = id ? list.find((m) => m.id === id) : undefined;
    if (found) open(found);
    else if (id) {
      syncEditorUrl();
      setError(masihAdaRef.current
        ? "Materi dari tautan itu tidak ada di 500 materi pertama yang termuat."
        : "Materi dari tautan itu tidak ditemukan di daftar.");
    }
  };
  const retryLoad = async () => {
    setError("");
    void reloadTypes();
    restoreFromUrl(await reload());
  };

  useEffect(() => {
    fetchMateriAccess()
      .then((a) => {
        setAccessError(false);
        setAllowed(a.can_write_materials || Boolean(a.can_edit_cover));
        setCoverOnly(!a.can_write_materials && Boolean(a.can_edit_cover));
        if (a.can_write_materials || a.can_edit_cover) {
          void reloadTypes();
          void reload().then(restoreFromUrl);
        }
      })
      .catch(() => setAccessError(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessKey]);

  const addType = async () => {
    const name = newTypeName.trim();
    if (!name) { setTypeError("Nama tipe wajib diisi."); return; }
    if (types.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      setTypeError(`Tipe "${name}" sudah ada.`);
      return;
    }
    setTypeBusy(true); setTypeError("");
    try {
      await adminCreateAkspenMaterialType(name);
      setNewTypeName("");
      await reloadTypes();
    } catch (err) {
      setTypeError(
        err instanceof ApiError &&
          (err.code === "material_type_name_taken" ||
            err.code === "material_type_slug_taken")
          ? `Tipe "${name}" sudah ada.`
          : "Gagal menambah tipe. Coba lagi sebentar.",
      );
    } finally { setTypeBusy(false); }
  };

  const removeType = async (type: AkspenMaterialType) => {
    // Backend menolak hapus tipe yang masih dipakai (409):
    // materi tidak diam-diam jadi tanpa tipe.
    if ((type.material_count ?? 0) > 0) {
      setTypeError(
        `Tipe "${type.name}" masih dipakai ${type.material_count} materi. Pindahkan dulu materinya ke tipe lain, baru tipe ini bisa dihapus.`,
      );
      return;
    }
    if (!await confirm(`Hapus tipe "${type.name}"? Filter halaman Materi ikut berubah.`, { destructive: true, confirmLabel: "Hapus Tipe" })) return;
    setTypeBusy(true); setTypeError("");
    try {
      await adminDeleteAkspenMaterialType(type.id);
      await Promise.all([reloadTypes(), reload()]);
    } catch (err) {
      const used =
        err instanceof ApiError && err.code === "material_type_in_use"
          ? Number(err.data.material_count ?? 0)
          : 0;
      setTypeError(
        used > 0
          ? `Tipe "${type.name}" masih dipakai ${used} materi. Pindahkan dulu materinya ke tipe lain, baru tipe ini bisa dihapus.`
          : "Gagal menghapus tipe. Coba lagi sebentar.",
      );
      if (used > 0) void reloadTypes();
    } finally { setTypeBusy(false); }
  };

  const open = (m?: AkspenMaterial) => {
    // Materi baru hanya sesudah daftar termuat: sebelum itu
    // tipe default belum tentu ada dan duplikat gampang terjadi.
    if (!m && listState !== "ready") return;
    const next: Draft = m
      ? {
          id: m.id, title: m.title, slug: m.slug, theme: m.theme,
          type_id: materiTypeId(m), hadType: Boolean(materiTypeId(m)),
          summary: m.summary, image_url: m.image_url, level: m.level,
          duration: m.duration, keywords: m.keywords.join(", "),
          sort_order: m.sort_order,
          scheduled_at: scheduledToLocalInput(m.scheduled_at),
          body: m.body ?? "",
        }
      : {
          title: "", slug: "", theme: "Fondasi",
          type_id: types[0]?.id ?? "", hadType: false,
          summary: "", image_url: "",
          level: "Dasar", duration: "", keywords: "",
          sort_order: 0, scheduled_at: "", body: "",
        };
    setDraft(next);
    setSavedDraft(next);
    setSelectedImageIndex(null);
    focusedSegmentRef.current = null;
    setPreview(false); setMeta(false); setMenu(false);
    setNotice(""); setError("");
    syncEditorUrl(next.id);
  };

  const removeMaterial = async (m: AkspenMaterial) => {
    if (!await confirm(
      `Hapus materi "${m.title}"? Materi yang sudah dihapus tidak bisa dikembalikan.`,
      { destructive: true, confirmLabel: "Hapus Materi" },
    )) return;
    setDeletingId(m.id); setError("");
    try {
      await adminDeleteAkspenMaterial(m.id);
      await reload();
    } catch {
      setError(`Gagal menghapus materi "${m.title}". Coba lagi sebentar.`);
    } finally { setDeletingId(""); }
  };

  const openEdit = (m: AkspenMaterial) => {
    setEditing({ ...m, type_id: materiTypeId(m) });
    setEditKeywords(m.keywords.join(", "));
    setEditError("");
  };
  const setEdit = (patch: Partial<AkspenMaterial>) =>
    setEditing((e) => (e ? { ...e, ...patch } : e));
  const saveEdit = async () => {
    if (!editing || editBusy) return;
    if (!editing.title.trim()) { setEditError("Judul materi wajib diisi."); return; }
    setEditBusy(true); setEditError("");
    try {
      await adminPatchAkspenMaterial(editing.id, coverOnly
        ? { image_url: editing.image_url.trim() }
        : {
        title: editing.title.trim(), slug: editing.slug.trim(),
        theme: editing.theme.trim(), type_id: editing.type_id ?? "",
        summary: editing.summary.trim(), image_url: editing.image_url.trim(),
        level: editing.level.trim(), duration: editing.duration.trim(),
        keywords: editKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        sort_order: editing.sort_order,
        scheduled_at: editing.scheduled_at ?? null,
      });
      setEditing(null);
      setNotice("Materi tersimpan.");
      await reload();
    } catch {
      setEditError("Gagal menyimpan. Cek judul dan slug, lalu coba lagi.");
    } finally { setEditBusy(false); }
  };
  const uploadEditCover = async (file: File | undefined) => {
    if (!file || editBusy || editUploading) return;
    setEditUploading(true); setEditError("");
    try {
      setEdit({ image_url: await adminUploadAkspenMaterialImage(file) });
    } catch { setEditError("Cover gagal diunggah. Coba lagi sebentar."); }
    finally { setEditUploading(false); }
  };

  const dirty = Boolean(
    draft && savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft),
  );
  const closeEditor = async () => {
    if (busy || uploading) return;
    if (dirty && !await confirm(
      "Ada perubahan yang belum tersimpan. Keluar sekarang akan membuang perubahan itu.",
      { title: "Buang Perubahan?", destructive: true, confirmLabel: "Buang Perubahan" },
    )) return;
    setDraft(null);
    setSavedDraft(null);
    setSelectedImageIndex(null);
    focusedSegmentRef.current = null;
    setMenu(false); setMeta(false); setPreview(false);
    syncEditorUrl();
    void reload();
  };

  const words = useMemo(
    () => (draft ? materiBodyWordCount(draft.body) : 0),
    [draft],
  );
  const segments = useMemo(
    () => (draft ? splitMateriEditorSegments(draft.body) : []),
    [draft],
  );
  const selectedSegment =
    selectedImageIndex !== null ? segments[selectedImageIndex] : undefined;

  const save = async () => {
    if (!draft || busy) return;
    // Snapshot yang dikirim: ketikan selama proses simpan tidak
    // ikut terkirim, tapi juga tidak boleh tertimpa hasilnya.
    const sent = draft;
    if (!sent.title.trim()) { setMeta(true); setError("Judul materi wajib diisi."); return; }
    setBusy(true); setError(""); setNotice("");
    const input = {
      title: sent.title.trim(), slug: sent.slug.trim(), theme: sent.theme.trim(),
      // type_id hanya dikirim bila dipilih atau sedang
      // dikosongkan dari materi yang tadinya bertipe.
      ...(sent.type_id || sent.hadType ? { type_id: sent.type_id } : {}),
      summary: sent.summary.trim(), body: sent.body.trim(),
      image_url: sent.image_url.trim(), level: sent.level.trim(),
      duration: sent.duration.trim(),
      keywords: sent.keywords.split(",").map((k) => k.trim()).filter(Boolean),
      sort_order: sent.sort_order,
      scheduled_at: scheduledFromLocalInput(sent.scheduled_at),
    };
    try {
      const saved = sent.id
        ? await adminPatchAkspenMaterial(sent.id, coverOnly ? { image_url: sent.image_url.trim() } : input)
        : await adminCreateAkspenMaterial(input);
      const savedTypeId = materiTypeId(saved) || sent.type_id;
      const snapshot: Draft = {
        ...sent, id: saved.id, slug: saved.slug,
        scheduled_at: scheduledToLocalInput(saved.scheduled_at),
        type_id: savedTypeId, hadType: Boolean(savedTypeId),
      };
      const typedDuringSave = Boolean(
        draftRef.current &&
          JSON.stringify(draftRef.current) !== JSON.stringify(sent),
      );
      setSavedDraft(snapshot);
      // Functional: pertahankan semua ketikan terbaru, hanya
      // tempel id/slug/tipe hasil server pada field yang
      // tidak berubah selama simpan.
      setDraft((prev) => prev ? {
        ...prev,
        id: saved.id,
        slug: prev.slug === sent.slug ? saved.slug : prev.slug,
        type_id: prev.type_id === sent.type_id ? savedTypeId : prev.type_id,
        hadType: prev.type_id === sent.type_id ? Boolean(savedTypeId) : prev.hadType,
        scheduled_at: prev.scheduled_at === sent.scheduled_at
          ? scheduledToLocalInput(saved.scheduled_at) : prev.scheduled_at,
      } : prev);
      // Materi baru yang baru tersimpan: catat id-nya di URL
      // supaya reload tetap di editor materi ini.
      syncEditorUrl(saved.id);
      setNotice(
        typedDuringSave
          ? "Tersimpan. Ketikan terbarumu belum tersimpan."
          : materiScheduledLabel(saved)
            ? `Materi terjadwal. ${materiScheduledLabel(saved)}.`
            : sent.id ? "Perubahan tersimpan." : "Materi terbit.",
      );
      await reload();
    } catch {
      setError("Gagal menyimpan. Cek judul dan slug.");
    } finally { setBusy(false); }
  };

  // Sisip gambar: upload existing, lalu gambar masuk body
  // sebagai blok markdown yang sama dan langsung tampil inline
  // terpilih (panel ukuran terbuka), bukan teks/URL mentah.
  // Posisi: sesudah gambar terpilih, atau di kursor segmen
  // teks terakhir (digeser ke akhir paragraf bila di tengah
  // kata, di insertMateriImage), atau akhir artikel.
  const insertImage = async (file: File | undefined) => {
    if (!file || !draftRef.current || busy || uploading) return;
    const anchorSegment = focusedSegmentRef.current;
    const anchorImage = selectedImageIndex;
    setUploading(true); setError("");
    try {
      const url = await adminUploadAkspenMaterialImage(file);
      const current = draftRef.current;
      if (!current) return;
      // Ketikan selama unggah ada di body terbaru ini dan
      // tetap utuh: sisipan dihitung dari body terbaru.
      const currentSegments = splitMateriEditorSegments(current.body);
      const joined = joinMateriEditorSegments(currentSegments);
      const segmentOffset = (index: number) =>
        joinMateriEditorSegments(currentSegments.slice(0, index)).length;
      let at = joined.length;
      if (
        anchorImage !== null &&
        currentSegments[anchorImage]?.type === "image"
      ) {
        at = segmentOffset(anchorImage + 1);
      } else if (
        anchorSegment &&
        currentSegments[anchorSegment.index]?.type === "text"
      ) {
        const text = (currentSegments[anchorSegment.index] as { text: string }).text;
        at =
          segmentOffset(anchorSegment.index) +
          Math.min(anchorSegment.start, text.length);
      }
      const inserted = insertMateriImage(joined, url, at);
      setDraft((prev) => (prev ? { ...prev, body: inserted.body } : prev));
      setSelectedImageIndex(
        inserted.segmentIndex >= 0 ? inserted.segmentIndex : null,
      );
      setChromeVisible(true);
      requestAnimationFrame(() => {
        document
          .querySelector(`[data-materi-image-index="${inserted.segmentIndex}"]`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    } catch { setError("Gambar gagal diunggah. Coba lagi sebentar."); }
    finally { setUploading(false); }
  };

  const uploadCover = async (file: File | undefined) => {
    if (!file || !draftRef.current || busy || uploading) return;
    setUploading(true); setError("");
    try {
      const url = await adminUploadAkspenMaterialImage(file);
      setDraft((prev) => prev ? { ...prev, image_url: url } : prev);
      setNotice("Cover terunggah. Simpan untuk menerapkannya.");
    } catch { setError("Cover gagal diunggah. Coba lagi sebentar."); }
    finally { setUploading(false); }
  };

  // Editor materi kayak editor nulis novel (Rizieq, 2026-12-25):
  // full-screen, header pill, drawer detail, toolbar format
  // bawah, dan SATU scroll rapi di kolom tulis. Scroll halaman
  // di belakang dikunci, textarea tumbuh mengikuti isi (tidak
  // scroll sendiri), jadi scrollbar cuma satu di tepi kanan.
  const editorOpen = draft !== null;
  useEffect(() => {
    if (!editorOpen) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevGutter = html.style.scrollbarGutter;
    html.style.overflow = "hidden";
    html.style.scrollbarGutter = "auto";
    return () => {
      html.style.overflow = prevOverflow;
      html.style.scrollbarGutter = prevGutter;
    };
  }, [editorOpen]);

  // Buka editor / buka menu / drawer: chrome selalu tampil.
  useEffect(() => { setChromeVisible(true); lastScrollYRef.current = 0; }, [editorOpen, draft?.id]);
  useEffect(() => { if (menu || meta) setChromeVisible(true); }, [menu, meta]);
  const touchStartYRef = useRef<number | null>(null);
  const onEditorScroll = (e: React.UIEvent<HTMLElement>) => {
    const y = e.currentTarget.scrollTop;
    const delta = y - lastScrollYRef.current;
    if (y <= 4) setChromeVisible(true);
    else if (delta > 4 && y > 24 && !menu && !meta) setChromeVisible(false);
    else if (delta < -4) setChromeVisible(true);
    if (Math.abs(delta) > 4) lastScrollYRef.current = y;
  };
  // Isi masih pendek (materi baru) scroll-nya nyaris tidak
  // bergerak, jadi arah geser/rodanya tetap dibaca: geser ke
  // atas menyembunyikan chrome, geser ke bawah memunculkan.
  const onEditorWheel = (e: React.WheelEvent<HTMLElement>) => {
    if (menu || meta) return;
    if (e.deltaY > 4) setChromeVisible(false);
    else if (e.deltaY < -4) setChromeVisible(true);
  };
  const onEditorTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const startY = touchStartYRef.current;
    const y = e.touches[0]?.clientY;
    if (startY === null || y === undefined || menu || meta) return;
    if (startY - y > 24) { setChromeVisible(false); touchStartYRef.current = y; }
    else if (y - startY > 24) { setChromeVisible(true); touchStartYRef.current = y; }
  };

  // Lapisan teratas dulu: menu ⋯ di atas drawer Detail.
  // Escape menutup satu lapisan + fokus balik ke pemicunya;
  // Tab terjebak di drawer Detail selama terbuka. ModalShell
  // (konfirmasi/popup) di atas keduanya menangani Escape-nya
  // sendiri di fase capture, jadi di sini cukup abaikan bila
  // fokus sedang di dalam dialog modal.
  useEffect(() => {
    if (!menu && !meta) return;
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest('[role="dialog"][aria-modal="true"]')) return;
      if (e.key === "Escape" && e.isTrusted) {
        e.preventDefault();
        e.stopPropagation();
        if (menu) {
          setMenu(false);
          menuBtnRef.current?.focus({ preventScroll: true });
        } else {
          setMeta(false);
          const back =
            metaTriggerRef.current?.isConnected
              ? metaTriggerRef.current
              : menuBtnRef.current;
          back?.focus({ preventScroll: true });
        }
        return;
      }
      if (e.key !== "Tab" || menu || !meta || !metaPanelRef.current) return;
      const focusables = Array.from(
        metaPanelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) {
        e.preventDefault();
        metaPanelRef.current.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const inside = active !== null && metaPanelRef.current.contains(active);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu, meta]);

  // Drawer Detail terbuka: fokus masuk ke isinya (tombol tutup
  // dulu), pemicu diingat buat fokus balik saat Escape/tutup.
  useEffect(() => {
    if (!meta) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && !metaPanelRef.current?.contains(active)) {
      // Dibuka dari item menu ⋯: item itu unmount, pemicu
      // sebenarnya tombol menu.
      metaTriggerRef.current = menuPanelRef.current?.contains(active)
        ? menuBtnRef.current
        : active;
    }
    metaPanelRef.current
      ?.querySelector<HTMLElement>("button:not([disabled]), input, select, textarea")
      ?.focus({ preventScroll: true });
  }, [meta]);

  /** Segmen dari body terbaru (draft.body sumber kebenaran). */
  const currentSegments = (): MateriEditorSegment[] =>
    draftRef.current ? splitMateriEditorSegments(draftRef.current.body) : [];

  const setBodyFromSegments = (next: MateriEditorSegment[]) => {
    const body = joinMateriEditorSegments(next);
    setDraft((prev) => (prev ? { ...prev, body } : prev));
  };

  /** Ketik di satu potongan teks: segmen lain/gambar utuh. */
  const updateSegmentText = (index: number, text: string) => {
    const next = currentSegments().map((segment, i) =>
      i === index && segment.type === "text" ? { ...segment, text } : segment,
    );
    setBodyFromSegments(next);
  };

  const rememberFocus = (index: number, el: HTMLTextAreaElement) => {
    focusedSegmentRef.current = {
      index,
      start: el.selectionStart ?? 0,
      end: el.selectionEnd ?? el.selectionStart ?? 0,
    };
  };

  /** Klik gambar: pilih + panel ukuran; klik teks: panel tutup. */
  const selectMateriImage = (index: number) => {
    setSelectedImageIndex(index);
    setChromeVisible(true);
  };

  const applyMateriImageSize = (percent: number) => {
    if (selectedImageIndex === null) return;
    setBodyFromSegments(
      setMateriEditorSegmentSize(currentSegments(), selectedImageIndex, percent),
    );
  };

  const deleteSelectedMateriImage = () => {
    if (selectedImageIndex === null) return;
    const index = selectedImageIndex;
    setBodyFromSegments(removeMateriEditorSegment(currentSegments(), index));
    setSelectedImageIndex(null);
    requestAnimationFrame(() => {
      const target =
        segmentRefs.current.get(Math.max(0, index - 1)) ??
        segmentRefs.current.get(0);
      target?.focus({ preventScroll: true });
    });
  };

  // Escape menutup panel ukuran (lapisan menu/drawer di atas
  // menangani Escape-nya sendiri; modal juga).
  useEffect(() => {
    if (selectedImageIndex === null || menu || meta) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !e.isTrusted) return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      setSelectedImageIndex(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [selectedImageIndex, menu, meta]);

  /**
   * Segmen teks sasaran toolbar: yang terakhir fokus, atau
   * segmen teks terakhir bila belum ada fokus (mis. gambar
   * sedang terpilih). Kursor/seleksi di dalam segmen itu.
   */
  const toolbarTarget = () => {
    const segs = currentSegments();
    const focused = focusedSegmentRef.current;
    if (focused && segs[focused.index]?.type === "text") {
      const text = (segs[focused.index] as { text: string }).text;
      return {
        segments: segs,
        index: focused.index,
        text,
        start: Math.min(focused.start, text.length),
        end: Math.min(Math.max(focused.end, focused.start), text.length),
      };
    }
    for (let i = segs.length - 1; i >= 0; i--) {
      const segment = segs[i];
      if (segment.type === "text") {
        return {
          segments: segs,
          index: i,
          text: segment.text,
          start: segment.text.length,
          end: segment.text.length,
        };
      }
    }
    return null;
  };

  const refocusSegment = (index: number, start: number, end: number) => {
    requestAnimationFrame(() => {
      const ta = segmentRefs.current.get(index);
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(start, end);
      focusedSegmentRef.current = { index, start, end };
    });
  };

  /** Bungkus teks terpilih format inline editor novel (** * __ ~~). */
  const wrapFormat = (before: string, after: string, placeholder: string) => {
    if (!draftRef.current || preview) return;
    const target = toolbarTarget();
    if (!target) return;
    const selected = target.text.slice(target.start, target.end) || placeholder;
    const nextText = `${target.text.slice(0, target.start)}${before}${selected}${after}${target.text.slice(target.end)}`;
    setBodyFromSegments(
      target.segments.map((segment, i) =>
        i === target.index && segment.type === "text"
          ? { ...segment, text: nextText }
          : segment,
      ),
    );
    refocusSegment(
      target.index,
      target.start + before.length,
      target.start + before.length + selected.length,
    );
  };

  /** Sisip blok sendiri (subjudul ## / pemisah ***) di kursor segmen. */
  const insertBlock = (text: string, selectLength = 0) => {
    if (!draftRef.current || preview) return;
    const target = toolbarTarget();
    if (!target) return;
    const beforeText = target.text.slice(0, target.start);
    const afterText = target.text.slice(target.start);
    const lead = beforeText && !beforeText.endsWith("\n\n") ? "\n\n" : "";
    const tail = afterText && !afterText.startsWith("\n\n") ? "\n\n" : "";
    const nextText = `${beforeText}${lead}${text}${tail}${afterText}`;
    setBodyFromSegments(
      target.segments.map((segment, i) =>
        i === target.index && segment.type === "text"
          ? { ...segment, text: nextText }
          : segment,
      ),
    );
    const pos = beforeText.length + lead.length;
    refocusSegment(target.index, pos + text.length - selectLength, pos + text.length);
  };

  if (allowed === null) return (
    <div className="py-16 text-center">
      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
        {accessError ? "Akses Studio Materi belum bisa dicek. Coba lagi sebentar lagi." : "Memuat Studio Materi…"}
      </p>
      {accessError ? (
        <button type="button" className="aks-btn-secondary aks-btn-sm mt-4"
          onClick={() => { setAccessError(false); setAccessKey((k) => k + 1); }}>Muat Ulang</button>
      ) : null}
    </div>
  );
  if (!allowed) return (
    <div className="aks-card aks-card-pad mx-auto my-16 max-w-md text-center">
      <h1 className="font-reader text-[24px] font-bold text-ink dark:text-white">Studio Materi</h1>
      <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">Studio Materi hanya untuk admin berizin bidang Materi atau Editor Cover. Minta Super User mencentang bidang itu di Panel Admin, section Member.</p>
      <Link href="/" className="aks-btn-secondary aks-btn-sm mt-4 inline-flex">Kembali ke Beranda</Link>
    </div>
  );

  const visibleMaterials = materials
    .filter((m) => {
      const q = listQuery.trim().toLowerCase();
      if (q && !`${m.title} ${m.theme} ${materiTypeLabel(m)}`.toLowerCase().includes(q)) return false;
      if (listFilter === "terjadwal") return Boolean(materiScheduledLabel(m));
      if (listFilter === "terbit") return !materiScheduledLabel(m);
      if (listFilter.startsWith("tipe:")) return materiTypeId(m) === listFilter.slice(5);
      return true;
    })
    .sort((a, b) =>
      listSort === "judul"
        ? a.title.localeCompare(b.title, "id")
        : listSort === "judul-za"
          ? b.title.localeCompare(a.title, "id")
          : (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.title.localeCompare(b.title, "id"),
    );
  // Label tombol simpan eksplisit: Simpan = terbit, kecuali
  // jadwal masa depan = terjadwal (belum tampil publik).
  const saveLabelFor = (scheduledAt: string | null | undefined) => {
    if (!scheduledAt) return "Simpan & Terbitkan";
    const at = new Date(scheduledAt);
    return !Number.isNaN(at.getTime()) && at.getTime() > Date.now()
      ? "Simpan & Jadwalkan"
      : "Simpan & Terbitkan";
  };

  if (!draft) return (
    <div className="w-full py-6 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="aks-kicker">AKSPEN RUSA · Studio Materi</p>
          <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">Materi Saya</h1>
          <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        </div>
        {coverOnly ? null : (
          <button type="button" disabled={listState !== "ready"}
            title={listState !== "ready" ? "Tunggu daftar materi termuat dulu" : undefined}
            className="aks-btn-primary shadow-lift disabled:opacity-60" onClick={() => open()}>+ Materi Baru</button>
        )}
      </header>
      {coverOnly ? (
        <p role="status" className="mt-4 rounded-[16px] bg-ice-soft/70 px-4 py-3 text-sm font-semibold leading-6 text-ink/75 dark:bg-white/[0.06] dark:text-white/80">
          Mode Editor Cover: kamu hanya bisa mengganti cover materi. Judul, isi, dan pengaturan lain tidak ikut berubah saat disimpan.
        </p>
      ) : null}
      {error ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm font-semibold text-danger">{error}</p>
          {listState === "error" ? (
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void retryLoad()}>Muat Ulang</button>
          ) : null}
        </div>
      ) : null}
      {typeError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{typeError}</p> : null}

      {/* Tipe materi ringkas: satu baris, kelola di popup. */}
      <div className="mt-6 flex items-center justify-between gap-3 rounded-[20px] border border-ink/10 bg-white/70 px-4 py-2.5 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70">
        <p className="min-w-0 truncate text-sm font-bold text-ink dark:text-white">
          Tipe Materi
          <span className="ml-2 font-semibold tabular-nums text-ink/50 dark:text-white/50">{`${types.length} tipe`}</span>
        </p>
        <button type="button" className="aks-btn-secondary aks-btn-sm shrink-0" onClick={() => setTypePopup(true)}>
          Kelola Tipe
        </button>
      </div>
      {typePopup ? (
        <ModalShell label="Kelola Tipe Materi" onClose={() => setTypePopup(false)} closeOnBack frosted panelClassName="max-w-lg">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-reader text-[20px] font-bold text-ink dark:text-white">Tipe Materi</h2>
            <button type="button" aria-label="Tutup" onClick={() => setTypePopup(false)} className="aks-icon-btn">×</button>
          </div>
          <p className="mt-1 text-sm text-ink/60 dark:text-white/60">Filter halaman Materi.</p>
          {types.length === 0 ? (
            <p className="mt-4 text-sm font-medium text-ink/60 dark:text-white/60">
              {typeError ? "Daftar tipe belum termuat." : "Belum ada tipe."}
            </p>
          ) : (
            <ul className="mt-4 flex max-h-[40vh] flex-wrap gap-2 overflow-y-auto">
              {types.map((type) => (
                <li key={type.id}>
                  <span className="inline-flex items-center gap-1 rounded-full border border-ink/10 bg-white/70 py-1 pl-3.5 pr-1 text-[13px] font-semibold text-ink/80 dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/85">
                    {type.name}
                    {(type.material_count ?? 0) > 0 ? (
                      <span className="tabular-nums text-ink/50 dark:text-white/50">{`· ${type.material_count}`}</span>
                    ) : null}
                    <button type="button" disabled={typeBusy} onClick={() => void removeType(type)} aria-label={`Hapus tipe ${type.name}`} className="flex h-11 w-11 items-center justify-center rounded-full text-base leading-none text-ink/50 transition hover:bg-danger-soft hover:text-danger disabled:opacity-50 dark:text-white/50">×</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void addType(); }}>
            <label className="min-w-[200px] flex-1">
              <span className="aks-label">Tipe baru</span>
              <input className="aks-input" value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} placeholder="Contoh: Kepenulisan, Bahasa…" maxLength={60} />
            </label>
            <button type="submit" disabled={typeBusy || !newTypeName.trim()} className="aks-btn-primary disabled:opacity-60">+ Tambah</button>
          </form>
          {typeError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{typeError}</p> : null}
        </ModalShell>
      ) : null}

      {notice ? <p role="status" className="mt-4 text-sm font-semibold text-success">{notice}</p> : null}
      {materials.length === 0 && listState !== "ready" ? (
        <div className="aks-card aks-card-pad mt-8 text-center text-sm text-ink/65 dark:text-white/65"
          role="status" aria-busy={listState === "loading"}>
          {listState === "loading" ? (
            <>
              <span className="sr-only">Memuat daftar materi…</span>
              <span aria-hidden="true" className="mx-auto block max-w-md space-y-3">
                <span className="aks-skeleton block h-6 w-2/5" />
                <span className="aks-skeleton block h-4 w-full" />
                <span className="aks-skeleton block h-4 w-4/6" />
              </span>
            </>
          ) : "Daftar materi belum termuat. Coba Muat Ulang di atas."}
        </div>
      ) : materials.length === 0 ? (
        <div className="aks-card aks-card-pad mt-8 text-center text-sm text-ink/65 dark:text-white/65">Belum ada materi. Klik Materi Baru untuk menulis.</div>
      ) : (
        <>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="search"
            value={listQuery}
            onChange={(e) => setListQuery(e.target.value)}
            placeholder="Cari judul / tema / tipe…"
            aria-label="Cari materi"
            className="aks-input !mt-0 min-h-[44px] w-full rounded-full sm:max-w-xs"
          />
          <div className="flex gap-2">
            <AdminSelect ariaLabel="Filter materi" className="min-w-0 flex-1 sm:w-48 sm:flex-none"
              value={listFilter} onChange={setListFilter}
              options={[
                { value: "all", label: "Semua materi" },
                { value: "terbit", label: "Sudah terbit" },
                { value: "terjadwal", label: "Terjadwal" },
                ...types.map((t) => ({ value: `tipe:${t.id}`, label: `Tipe: ${t.name}` })),
              ]} />
            <AdminSelect ariaLabel="Urutkan materi" className="min-w-0 flex-1 sm:w-44 sm:flex-none"
              value={listSort} onChange={setListSort}
              options={[
                { value: "urutan", label: "Urutan tampil" },
                { value: "judul", label: "Judul A–Z" },
                { value: "judul-za", label: "Judul Z–A" },
              ]} />
          </div>
          <span className="aks-meta font-semibold tabular-nums sm:ml-auto" role="status">
            {`${visibleMaterials.length} / ${materials.length} materi`}
          </span>
        </div>
        {visibleMaterials.length === 0 ? (
          <div className="aks-card aks-card-pad mt-4 text-center">
            <p className="text-sm text-ink/65 dark:text-white/65">Tidak ada materi yang cocok.</p>
            <button type="button" className="aks-btn-secondary aks-btn-sm mt-3"
              onClick={() => { setListQuery(""); setListFilter("all"); }}>Reset Pencarian</button>
          </div>
        ) : (
        /* Tabel daftar materi: 2 baris tampil, sisanya scroll
           di dalam kotak (Rizieq, 2026-12-26). Klik nama/cover
           masuk editor isi, Edit popup detail, Hapus di sebelahnya. */
        <div className="mt-6 max-h-[calc(42px+2*78px)] overflow-y-auto overscroll-contain rounded-[20px] border border-ink/10 bg-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70">
          <table className="w-full table-fixed border-collapse text-left text-sm">
            <colgroup><col /><col className="w-[136px] sm:w-[160px]" /></colgroup>
            <thead className="sticky top-0 z-10 bg-ice-soft/90 backdrop-blur-xl dark:bg-graphite-raised/95">
              <tr>
                <th scope="col" className="h-[41px] px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">Materi</th>
                <th scope="col" className="h-[41px] px-3.5 py-2.5 text-right text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {visibleMaterials.map((m) => (
                <tr key={m.id} className="h-[76px] border-t border-ink/[0.07] hover:bg-ice-soft/50 dark:border-white/[0.07] dark:hover:bg-white/[0.05]">
                  <td className="max-w-0 px-3.5 py-2">
                    <button type="button" onClick={() => open(m)} className="flex w-full min-w-0 items-center gap-3 text-left">
                      {m.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.image_url} alt="" className="h-[60px] w-10 shrink-0 rounded-[8px] object-cover" />
                      ) : (
                        <span className="flex h-[60px] w-10 shrink-0 items-center justify-center rounded-[8px] bg-navy p-1 text-center font-reader text-[10px] font-bold leading-tight text-white">
                          <span className="line-clamp-3 break-words">{m.title}</span>
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-ink dark:text-white">{m.title}</span>
                        <span className="block truncate text-[12px] font-semibold text-ink/55 dark:text-white/55">{[m.theme, materiTypeLabel(m), materiScheduledLabel(m)].filter(Boolean).join(" · ")}</span>
                      </span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right sm:px-3.5">
                    <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => openEdit(m)}>Edit</button>
                    <button
                      type="button"
                      disabled={deletingId === m.id}
                      className="aks-btn-ghost aks-btn-sm text-danger disabled:opacity-50"
                      onClick={() => void removeMaterial(m)}
                    >
                      {deletingId === m.id ? "Menghapus…" : "Hapus"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
        </>
      )}
      <p className="mt-3 text-sm text-ink/60 dark:text-white/60" role="status">
        {listState === "ready"
          ? masihAda
            ? `${materials.length} dari ${totalMateri ?? "lebih dari 500"} materi termuat — daftar dibatasi 500 pertama.`
            : `${materials.length} materi`
          : listState === "loading"
            ? "Memuat materi…"
            : materials.length > 0
              ? `${materials.length} materi termuat terakhir; daftar terbaru belum termuat.`
              : "Jumlah materi belum diketahui."}
      </p>

      {lastLoadedAt ? (
        <p className="mt-1 text-[12px] text-ink/50 dark:text-white/50">
          {`Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
          <button type="button" className="ml-2 font-bold text-ice-deep dark:text-ice-bright" onClick={() => void retryLoad()}>Muat Ulang</button>
        </p>
      ) : null}
      {editing ? (
        <ModalShell label="Edit Materi" onClose={() => { if (!editBusy && !editUploading) setEditing(null); }} closeOnBack frosted panelClassName="max-w-lg">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-reader text-[20px] font-bold text-ink dark:text-white">Edit Materi</h2>
            <button type="button" aria-label="Tutup" disabled={editBusy || editUploading} onClick={() => setEditing(null)} className="aks-icon-btn disabled:opacity-50">×</button>
          </div>
          <form className="mt-4" onSubmit={(e) => { e.preventDefault(); void saveEdit(); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2"><span className="aks-label">Judul</span>
                <input className="aks-input" value={editing.title} onChange={(e) => setEdit({ title: e.target.value })} /></label>
              <label className="block sm:col-span-2"><span className="aks-label">Deskripsi</span>
                <textarea className="aks-input" rows={3} value={editing.summary} onChange={(e) => setEdit({ summary: e.target.value })} /></label>
              <div className="sm:col-span-2">
                <span className="aks-label">Cover</span>
                <div className="mt-1.5 flex items-start gap-3">
                  {editing.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={editing.image_url} alt="Pratinjau cover" className="aspect-[2/3] w-20 shrink-0 rounded-[12px] object-cover" />
                  ) : (
                    <span className="flex aspect-[2/3] w-20 shrink-0 items-center justify-center rounded-[12px] bg-navy p-2 text-center font-reader text-[12px] font-bold text-white">Tanpa cover</span>
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <input className="aks-input" placeholder="URL cover" value={editing.image_url} onChange={(e) => setEdit({ image_url: e.target.value })} />
                    <label className={`aks-btn-secondary aks-btn-sm inline-flex ${editBusy || editUploading ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
                      {editUploading ? "Mengunggah…" : "Unggah Cover"}
                      <input type="file" accept="image/*" className="hidden" disabled={editBusy || editUploading} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void uploadEditCover(f); }} />
                    </label>
                    {editing.image_url ? (
                      <button type="button" disabled={editBusy || editUploading} onClick={() => setEdit({ image_url: "" })} className="aks-btn-ghost aks-btn-sm text-danger disabled:opacity-50">Hapus Cover</button>
                    ) : null}
                  </div>
                </div>
              </div>
              <label className="block"><span className="aks-label">Tema</span>
                <input className="aks-input" value={editing.theme} onChange={(e) => setEdit({ theme: e.target.value })} /></label>
              <div><span className="aks-label">Tipe Materi</span>
                <AdminSelect ariaLabel="Tipe Materi" className="mt-1.5" value={editing.type_id ?? ""}
                  onChange={(v) => setEdit({ type_id: v })}
                  options={[
                    { value: "", label: "Tanpa Tipe" },
                    ...(editing.type_id && !types.some((t) => t.id === editing.type_id)
                      ? [{ value: editing.type_id, label: "Tipe saat ini" }]
                      : []),
                    ...types.map((t) => ({ value: t.id, label: t.name })),
                  ]} /></div>
              <label className="block"><span className="aks-label">Level</span>
                <input className="aks-input" value={editing.level} onChange={(e) => setEdit({ level: e.target.value })} /></label>
              <label className="block"><span className="aks-label">Durasi baca</span>
                <input className="aks-input" placeholder="10 menit" value={editing.duration} onChange={(e) => setEdit({ duration: e.target.value })} /></label>
              <label className="block"><span className="aks-label">Slug</span>
                <input className="aks-input" value={editing.slug} onChange={(e) => setEdit({ slug: e.target.value })} /></label>
              <label className="block"><span className="aks-label">Urutan tampil</span>
                <input type="number" className="aks-input" value={editing.sort_order} onChange={(e) => setEdit({ sort_order: Number(e.target.value) })} /></label>
              <div className="sm:col-span-2">
                <label className="block"><span className="aks-label">Jadwal publish</span>
                  <input type="datetime-local" className="aks-input"
                    value={scheduledToLocalInput(editing.scheduled_at)}
                    onChange={(e) => setEdit({ scheduled_at: scheduledFromLocalInput(e.target.value) })} /></label>
                <p className="mt-1 text-[12px] leading-5 text-ink/55 dark:text-white/55">
                  Kosongkan untuk langsung terbit. Sebelum jadwalnya, materi belum tampil publik.
                  {editing.scheduled_at ? (
                    <button type="button" className="ml-2 font-bold text-ice-deep dark:text-ice-bright"
                      onClick={() => setEdit({ scheduled_at: null })}>Terbit langsung</button>
                  ) : null}
                </p>
              </div>
              <label className="block sm:col-span-2"><span className="aks-label">Kata kunci (pisah koma)</span>
                <input className="aks-input" value={editKeywords} onChange={(e) => setEditKeywords(e.target.value)} /></label>
            </div>
            {editError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{editError}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="submit" disabled={editBusy || editUploading} className="aks-btn-primary shadow-lift disabled:opacity-60">
                {editBusy ? "Menyimpan…" : saveLabelFor(editing.scheduled_at)}</button>
              <button type="button" disabled={editBusy || editUploading} className="aks-btn-ghost disabled:opacity-50" onClick={() => setEditing(null)}>Batal</button>
            </div>
          </form>
        </ModalShell>
      ) : null}
    </div>
  );

  return (
    <div data-allow-select className="fixed inset-0 z-[70] flex flex-col bg-[#f7f9fc] text-ink dark:bg-graphite dark:text-white">
      {/* Header pill melayang: hide scroll turun, muncul scroll
          naik, kayak editor penulis. */}
      <div inert={!chromeVisible} className={`absolute inset-x-0 top-0 z-30 flex flex-col items-center transition-all duration-300 ${chromeVisible ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-[130%] opacity-0"}`}>
      <header className="relative mx-auto mt-3 flex w-[calc(100vw-1.5rem)] max-w-[980px] items-center gap-1 rounded-full border border-ink/10 bg-white/70 py-1.5 pl-1.5 pr-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/70 sm:gap-2 sm:pl-2 sm:pr-2">
        <button
          type="button"
          aria-label="Kembali ke daftar materi"
          disabled={busy || uploading}
          onClick={() => void closeEditor()}
          className="flex h-11 min-h-11 w-11 min-w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold text-ink/70 transition hover:bg-ink/5 hover:text-ice-deep disabled:opacity-50 dark:text-white/70 dark:hover:bg-white/5 dark:hover:text-ice-bright"
        >
          ←
        </button>
        <span className="min-w-0 flex-1 truncate text-sm font-bold">
          {`${draft.title || "Materi baru"} `}
          {dirty ? <span aria-label="Ada perubahan belum tersimpan" title="Ada perubahan belum tersimpan" className="text-ice-deep dark:text-ice-bright"> •</span> : null}
        </span>
        <span className="hidden shrink-0 text-[12px] font-semibold tabular-nums text-ink/50 dark:text-white/50 sm:inline">
          {`${words} kata${dirty ? " · belum tersimpan" : ""}`}
        </span>
        <button
          ref={menuBtnRef}
          type="button"
          aria-label="Menu materi"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const where = e.key === "ArrowDown" ? "first" : "last";
            if (menu) {
              focusMenuItem(menuPanelRef.current, where);
            } else {
              setMenu(true);
              requestAnimationFrame(() =>
                focusMenuItem(menuPanelRef.current, where),
              );
            }
          }}
          className="flex h-11 min-h-11 w-11 min-w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold text-ink/70 transition hover:bg-ink/5 hover:text-ice-deep dark:text-white/70 dark:hover:bg-white/5 dark:hover:text-ice-bright"
        >
          ⋯
        </button>
        <button
          type="button"
          disabled={busy || uploading}
          onClick={() => void save()}
          className="min-h-11 shrink-0 rounded-full bg-ice-calm px-4 py-2.5 text-sm font-bold text-white shadow-lift transition hover:brightness-110 disabled:opacity-60"
        >
          {busy ? "Menyimpan…" : saveLabelFor(draft.scheduled_at)}
        </button>
        {menu ? (
          <>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              className="fixed inset-0 z-10 cursor-default"
              onClick={() => setMenu(false)}
            />
            <div
              ref={menuPanelRef}
              role="menu"
              aria-label="Menu materi"
              onKeyDown={(e) =>
                handleMenuKeyDown(e, menuPanelRef.current, {
                  onClose: () => setMenu(false),
                  trigger: menuBtnRef.current,
                })
              }
              className="aks-popover aks-panel-in absolute right-2 top-[calc(100%+0.5rem)] z-30 w-52 overflow-hidden rounded-[20px] border border-ink/10 bg-white p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised"
            >
              {[
                { label: "Detail materi", run: () => setMeta(!meta) },
                { label: preview ? "Kembali menulis" : "Pratinjau artikel", run: () => setPreview(!preview) },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  data-menu-item
                  role="menuitem"
                  disabled={busy || uploading}
                  onClick={() => { setMenu(false); item.run(); }}
                  className="flex min-h-11 w-full items-center rounded-full px-3.5 py-2.5 text-left text-sm font-semibold transition hover:bg-ice-soft hover:text-ice-deep disabled:opacity-50 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </header>
      <p className="mx-auto mt-2 max-w-[calc(100vw-2rem)] shrink-0 break-words rounded-full bg-white/80 px-3 py-1 text-center text-[12px] font-semibold tabular-nums text-ink/60 shadow-sm backdrop-blur dark:bg-graphite-raised dark:text-white/60 sm:hidden">{`${words} kata${dirty ? " · belum tersimpan" : ""}`}</p>
      </div>
      {/* Notice/error editor tetap terlihat walau chrome hide
          saat scroll (area C): di luar container chrome. */}
      {notice || error ? (
        <div className="pointer-events-none absolute inset-x-0 top-[calc(4.75rem+env(safe-area-inset-top))] z-40 flex flex-col items-center gap-1.5 px-3">
          {notice ? <p role="status" className="max-w-[calc(100vw-2rem)] break-words rounded-[18px] bg-success-soft/95 px-3.5 py-1.5 text-center text-[12px] font-bold text-success shadow-lift backdrop-blur">{notice}</p> : null}
          {error ? <p role="alert" className="max-w-[calc(100vw-2rem)] break-words rounded-[18px] bg-danger-soft/95 px-3.5 py-1.5 text-center text-[12px] font-bold text-danger shadow-lift backdrop-blur">{error}</p> : null}
        </div>
      ) : null}

      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden">
        {meta ? (
          <>
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            className="absolute inset-0 z-10 cursor-default bg-ink/[0.04] dark:bg-black/20"
            onClick={() => setMeta(false)}
          />
          <aside ref={metaPanelRef} role="dialog" aria-label="Detail Materi" tabIndex={-1} className="aks-popover aks-panel-in absolute right-[max(0.75rem,calc(50vw_-_490px))] top-24 z-20 max-h-[calc(100%-7rem)] w-[min(86vw,340px)] space-y-3 overflow-y-auto overscroll-contain rounded-[24px] border border-ink/10 bg-white p-4 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-reader text-[18px] font-bold">Detail Materi</h2>
              <button
                type="button"
                aria-label="Tutup detail materi"
                onClick={() => setMeta(false)}
                className="flex h-11 min-h-11 w-11 min-w-11 shrink-0 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/5 hover:text-ink dark:text-white/60 dark:hover:bg-white/5 dark:hover:text-white"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {([
              ["Judul", "title"], ["Tema", "theme"], ["Level", "level"], ["Durasi baca", "duration"], ["Kata kunci (pisah koma)", "keywords"],
            ] as const).map(([label, key]) => (
              <label key={key} className="block"><span className="aks-label">{label}</span>
                <input className="aks-input" value={draft[key]} onChange={(e) => { const value = e.target.value; setDraft((prev) => prev ? { ...prev, [key]: value } : prev); }} /></label>
            ))}
            <div><span className="aks-label">Tipe Materi</span>
              <AdminSelect ariaLabel="Tipe Materi" className="mt-1.5" value={draft.type_id}
                onChange={(value) => setDraft((prev) => prev ? { ...prev, type_id: value } : prev)}
                options={[
                  { value: "", label: "Tanpa Tipe" },
                  ...(draft.type_id && !types.some((t) => t.id === draft.type_id)
                    ? [{ value: draft.type_id, label: "Tipe saat ini" }]
                    : []),
                  ...types.map((t) => ({ value: t.id, label: t.name })),
                ]} />
              <span className="mt-1 block text-[12px] leading-5 text-ink/55 dark:text-white/55">
                Pilihan mengikuti daftar Tipe Materi di halaman daftar Studio Materi.
              </span></div>
            <label className="block"><span className="aks-label">Ringkasan</span>
              <textarea className="aks-input" rows={3} value={draft.summary} onChange={(e) => { const value = e.target.value; setDraft((prev) => prev ? { ...prev, summary: value } : prev); }} /></label>
            <div>
              <label className="block"><span className="aks-label">Jadwal publish</span>
                <input type="datetime-local" className="aks-input" value={draft.scheduled_at}
                  onChange={(e) => { const value = e.target.value; setDraft((prev) => prev ? { ...prev, scheduled_at: value } : prev); }} /></label>
              <p className="mt-1 text-[12px] leading-5 text-ink/55 dark:text-white/55">
                Kosongkan untuk langsung terbit. Sebelum jadwalnya, materi belum tampil publik.
                {draft.scheduled_at ? (
                  <button type="button" className="ml-2 font-bold text-ice-deep dark:text-ice-bright"
                    onClick={() => setDraft((prev) => prev ? { ...prev, scheduled_at: "" } : prev)}>Terbit langsung</button>
                ) : null}
              </p>
            </div>
            {draft.image_url ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={draft.image_url} alt="" className="aspect-[2/3] w-28 rounded-[14px] object-cover" /> : null}
            <label className="block"><span className="aks-label">Cover / infografis</span>
              <input
                className="aks-input disabled:opacity-50"
                type="file"
                accept="image/*"
                disabled={busy || uploading}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void uploadCover(f); }}
              />
              {uploading ? <span role="status" className="mt-1 block text-[12px] font-semibold text-ink/55 dark:text-white/55">Mengunggah gambar…</span> : null}
            </label>
          </aside>
          </>
        ) : null}

        {/* Satu-satunya scroll editor: selebar layar, scrollbar
            di tepi kanan; kolom tulisnya yang dibatasi 720. */}
        <main onScroll={onEditorScroll} onWheel={onEditorWheel} onTouchStart={(e) => { touchStartYRef.current = e.touches[0]?.clientY ?? null; }} onTouchMove={onEditorTouchMove} className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
         <div className="mx-auto w-full max-w-[720px] px-5 pb-40 pt-32 sm:pt-28">
          <input
            aria-label="Judul materi"
            onFocus={() => setSelectedImageIndex(null)}
            value={draft.title}
            onChange={(e) => { const value = e.target.value; setDraft((prev) => prev ? { ...prev, title: value } : prev); }}
            className="w-full bg-transparent text-center font-reader text-[26px] font-bold leading-tight outline-none sm:text-[30px]"
            placeholder="Judul materi"
          />
          {preview ? (
            <article className="mt-6 font-reader text-[18px] leading-8">
              {parseMateriArticle(draft.body).map((block, i) =>
                block.type === "heading" ? (
                  <h2 key={i} className="mb-4 mt-10 text-[24px] font-bold leading-snug first:mt-0" dangerouslySetInnerHTML={{ __html: renderMateriInline(block.text) }} />
                ) : block.type === "image" ? (
                  <figure
                    key={i}
                    className="mx-auto my-6 max-w-full"
                    style={{ width: `${block.sizePercent}%` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={akspenImageUrl(block.url)} alt={block.alt} className="mx-auto block h-auto max-h-[70dvh] w-full max-w-full rounded-[18px] object-contain" />
                    {block.alt && !GENERIC_MATERI_IMAGE_ALT.has(block.alt.trim().toLowerCase()) ? (
                      <figcaption className="mt-2 text-center font-sans text-[13px] font-medium leading-5 text-ink/55 dark:text-white/55">{block.alt}</figcaption>
                    ) : null}
                  </figure>
                ) : block.type === "list" ? (
                  block.ordered ? (
                    <ol key={i} className="mb-5 list-decimal space-y-2 pl-6">{block.items.map((item, j) => <li key={j} dangerouslySetInnerHTML={{ __html: renderMateriInline(item) }} />)}</ol>
                  ) : (
                    <ul key={i} className="mb-5 list-disc space-y-2 pl-6">{block.items.map((item, j) => <li key={j} dangerouslySetInnerHTML={{ __html: renderMateriInline(item) }} />)}</ul>
                  )
                ) : block.type === "quote" ? (
                  <blockquote key={i} className="mb-5 border-l-4 border-ice-calm/50 pl-4 italic" dangerouslySetInnerHTML={{ __html: renderMateriInline(block.text) }} />
                ) : (
                  <p key={i} className="mb-5 text-justify indent-8" dangerouslySetInnerHTML={{ __html: renderMateriInline(block.text) }} />
                ),
              )}
            </article>
          ) : (
            /* Editor tersegmentasi konsisten editor bab: potongan
               teks tetap textarea markdown (heading/list/quote
               apa adanya), blok gambar tampil figure inline
               beneran yang bisa diklik buat scale — user tidak
               melihat markdown/URL gambar. */
            <div className="mt-6">
              {segments.map((segment, i) =>
                segment.type === "image" ? (
                  <MateriEditorImage
                    key={`${i}-${segment.url}`}
                    segment={segment}
                    index={i}
                    selected={selectedImageIndex === i}
                    onSelect={() => selectMateriImage(i)}
                  />
                ) : (
                  <MateriSegmentTextarea
                    key={i}
                    value={segment.text}
                    ariaLabel={
                      segments.length === 1
                        ? "Isi artikel materi"
                        : `Isi artikel materi, bagian teks ${segments.slice(0, i + 1).filter((seg) => seg.type === "text").length}`
                    }
                    placeholder={
                      segments.length === 1
                        ? "Tulis artikel materi di sini…\n\nPakai toolbar bawah buat tebal, miring, subjudul, dan sisip gambar."
                        : segment.text.trim()
                          ? undefined
                          : "Tulis paragraf di sini…"
                    }
                    textareaRef={(el) => {
                      if (el) segmentRefs.current.set(i, el);
                      else segmentRefs.current.delete(i);
                    }}
                    onChange={(value) => updateSegmentText(i, value)}
                    onFocus={(el) => {
                      rememberFocus(i, el);
                      setSelectedImageIndex(null);
                    }}
                    onSelect={(el) => rememberFocus(i, el)}
                    className={`w-full resize-none overflow-hidden bg-transparent font-reader text-[18px] leading-8 outline-none ${
                      segments.length === 1
                        ? "min-h-[55vh]"
                        : segment.text.trim()
                          ? ""
                          : "min-h-[44px]"
                    }`}
                  />
                ),
              )}
            </div>
          )}

          {/* Ujian per materi: Tes Pemahaman + Praktik, nempel
              di bawah artikel seperti tampilnya ke member. */}
          {draft.id ? (
            <StudioMateriUjian materialId={draft.id} />
          ) : (
            <p className="mt-12 rounded-[24px] border border-dashed border-ink/15 bg-white/50 p-5 text-center text-sm font-semibold leading-6 text-ink/60 backdrop-blur dark:border-white/15 dark:bg-white/[0.04] dark:text-white/60">
              Simpan materi ini dulu, baru Tes Pemahaman dan Praktiknya bisa diatur di sini.
            </p>
          )}
         </div>
        </main>
      </div>

      {/* Panel ukuran gambar materi terpilih: komponen bersama
          yang sama persis dengan editor bab novel, nempel di
          atas toolbar bawah. */}
      {!preview && selectedSegment?.type === "image" ? (
        <ChapterImageSizePanel
          sizePercent={selectedSegment.sizePercent}
          onChange={applyMateriImageSize}
          onDelete={deleteSelectedMateriImage}
          onDone={() => setSelectedImageIndex(null)}
          className="fixed bottom-[6.25rem] left-2 right-2 z-50 sm:bottom-24 sm:left-[calc(50%-10rem)] sm:right-auto sm:w-80"
        />
      ) : null}

      {/* Toolbar bawah melayang kayak editor novel: format
          inline, subjudul, pemisah, sisip gambar, drawer detail,
          pratinjau, hitungan kata. Ikon saja di HP biar muat. */}
      <footer aria-label="Toolbar editor materi" inert={!chromeVisible} className={`absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mx-auto grid w-[calc(100vw-1rem)] max-w-[720px] grid-cols-6 gap-1 rounded-[24px] border border-ink/10 bg-white/85 p-1.5 shadow-lift backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-graphite-raised/85 sm:flex sm:w-fit sm:max-w-[calc(100vw-1.5rem)] sm:items-center sm:rounded-full ${chromeVisible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-[150%] opacity-0"}`}>
        {!preview ? (
          <>
            {([
              { label: "Tebal", short: "Tebal", glyph: "B", cls: "font-black", run: () => wrapFormat("**", "**", "teks tebal") },
              { label: "Miring", short: "Miring", glyph: "I", cls: "font-reader italic font-bold", run: () => wrapFormat("*", "*", "teks miring") },
              { label: "Garis bawah", short: "Garis", glyph: "U", cls: "font-bold underline underline-offset-4", run: () => wrapFormat("__", "__", "teks bergaris bawah") },
              { label: "Coret", short: "Coret", glyph: "S", cls: "font-bold line-through", run: () => wrapFormat("~~", "~~", "teks dicoret") },
            ] as const).map((b) => (
              <button
                key={b.label}
                type="button"
                aria-label={b.label}
                title={b.label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={b.run}
                className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:w-11 sm:rounded-full"
              >
                <span aria-hidden="true" className={`text-[19px] leading-none ${b.cls}`}>{b.glyph}</span>
                <span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:hidden">{b.short}</span>
              </button>
            ))}
            <span aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-ink/10 dark:bg-white/10 sm:block" />
            <button
              type="button"
              aria-label="Sisip subjudul"
              title="Sisip subjudul"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock("## Subjudul", "Subjudul".length)}
              className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px]"
            >
              <span aria-hidden="true" className="font-reader text-[19px] font-black leading-none">H</span>
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:text-[13px]">Subjudul</span>
            </button>
            <button
              type="button"
              aria-label="Sisip pemisah"
              title="Sisip pemisah"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock("***")}
              className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] sm:w-11"><span aria-hidden="true" className="text-[18px] leading-none">•••</span><span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:hidden">Pemisah</span></button>
            <button type="button" aria-label="Daftar poin" title="Daftar poin" onMouseDown={(e) => e.preventDefault()} onClick={() => insertBlock("- Poin pertama\n- Poin kedua", "Poin pertama".length)} className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] sm:w-11"><span aria-hidden="true" className="text-[18px] leading-none">☰</span><span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:hidden">Poin</span></button>
            <button type="button" aria-label="Daftar nomor" title="Daftar nomor" onMouseDown={(e) => e.preventDefault()} onClick={() => insertBlock("1. Langkah pertama\n2. Langkah kedua", "Langkah pertama".length)} className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] sm:w-11"><span aria-hidden="true" className="text-[18px] leading-none">1.</span><span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:hidden">Nomor</span></button>
            <button type="button" aria-label="Kutipan" title="Kutipan" onMouseDown={(e) => e.preventDefault()} onClick={() => insertBlock("> Kutipan", "Kutipan".length)} className="flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] sm:w-11"><span aria-hidden="true" className="text-[18px] leading-none">”</span><span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:hidden">Kutip</span></button>
            <label
              title="Sisip gambar"
              aria-disabled={busy || uploading}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold text-ink/75 transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] ${busy || uploading ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="9" cy="10" r="1.6" />
                <path d="m4 18 5-5 3 3 3-3 5 5" />
              </svg>
              <span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:text-[13px]">{uploading ? "Unggah…" : "Gambar"}</span>
              <input type="file" accept="image/*" className="hidden" disabled={busy || uploading} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void insertImage(f); }} />
            </label>
            <span aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-ink/10 dark:bg-white/10 sm:block" />
          </>
        ) : null}
        <button
          type="button"
          aria-label="Detail materi"
          aria-pressed={meta}
          title="Detail materi"
          onClick={() => setMeta(!meta)}
          className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] ${
            meta
              ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
              : "text-ink/75 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
            <path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="10" cy="12" r="2" />
            <circle cx="18" cy="17" r="2" />
          </svg>
          <span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:text-[13px]">Detail</span>
        </button>
        <button
          type="button"
          aria-label={preview ? "Kembali menulis" : "Pratinjau artikel"}
          aria-pressed={preview}
          title={preview ? "Kembali menulis" : "Pratinjau artikel"}
          onClick={() => setPreview(!preview)}
          className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 font-bold transition active:scale-95 hover:bg-ice-soft hover:text-ice-deep dark:hover:bg-ice/15 dark:hover:text-ice-bright sm:h-11 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:text-[13px] ${
            preview
              ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
              : "text-ink/75 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <span aria-hidden="true" className="text-[10px] font-semibold leading-none sm:text-[13px]">{preview ? "Menulis" : "Pratinjau"}</span>
        </button>
      </footer>
    </div>
  );
}
