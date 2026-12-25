"use client";

// Dynamic-dashboard admin sections (Maulana, 2026-12-15): taxonomy
// (Kategori), integrations (SMTP + WhatsApp), admins & permissions,
// payouts, expanded content moderation, and the anti-abuse review
// queue. One primary action per
// section, compact forms, flat ice blue / graphite. The API enforces
// the role matrix; integrations/admins are super-admin only in the UI
// too and are never even fetched for plain admins.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "@/components/LocaleLink";
import { useAuth } from "@/lib/auth";
import { moderationInspectHref } from "@/components/AdminModerationInspect";
import { formatCount, useI18n } from "@/lib/i18n";
import { formatIdr, humanizeKey } from "@/lib/apiShape";
import {
  AdminBadge,
  AdminEmptyNote,
  AdminIconButton,
  AdminLoadingRows,
  AdminSectionError,
  AdminSheet,
  AdminShowMore,
  AdminTableWrap,
  AdminToolbar,
  useVisibleCount,
  RoleBadge,
  SuperOnlyNote,
  adminErrorMessage,
  formatAdminDate,
} from "@/components/AdminUi";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ErrorBox,
  SuccessBox,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/MarketplaceUi";
import {
  MODERATION_TYPES,
  adminAbuseFlagAction,
  adminAbuseQueue,
  adminAbuseScan,
  adminCreateAdmin,
  adminCreateTaxonomyFacet,
  adminCreateTaxonomyTag,
  adminDeleteTaxonomyFacet,
  adminDeleteTaxonomyTag,
  adminGetIntegrations,
  adminGetTaxonomy,
  adminListAdmins,
  adminListPayouts,
  adminModerationAction,
  adminModerationContent,
  adminPayoutAction,
  adminRevealPayoutDestination,
  adminUpdatePayoutSettings,
  adminRevokeAdmin,
  adminTestSmtp,
  adminTestWhatsapp,
  adminUpdateAdminPermissions,
  adminUpdateIntegrations,
  adminUpdateTaxonomyFacet,
  adminUpdateTaxonomyTag,
  type AdminAccount,
  type AdminIntegrations,
  type AdminPayout,
  type AdminPayoutSettings,
  type AdminTaxonomyFacet,
  type AdminTaxonomyTag,
  type AvailablePermission,
  type IntegrationsInput,
  type ModerationAction,
  type ModerationItem,
  type ModerationType,
  type PayoutAction,
  type AbuseAction,
  type AbuseFlag,
  type AbuseSignal,
} from "@/lib/adminConsoleApi";
import type { Role } from "@/lib/api";
import { NovelCover } from "@/components/NovelCover";
import { AbuseFlagExplain } from "@/components/AbuseFlagExplain";
import {
  explainAbuseFlag,
  flagDisplayName,
  signalTypeLabel,
} from "@/lib/abuseFlagExplain";

const smallSecondary = `${secondaryButtonClass} aks-btn-sm`;
const smallGhost = "aks-btn-ghost aks-btn-sm";
const smallDanger = "aks-btn-danger aks-btn-sm";

// ---------------------------------------------------------------------------
// Taxonomy (Kategori): facet + tag CRUD
// ---------------------------------------------------------------------------

interface FacetForm {
  slug: string;
  labelId: string;
  labelEn: string;
  sortOrder: number;
}

interface TagForm {
  facet: string;
  slug: string;
  labelId: string;
  labelEn: string;
  sortOrder: number;
}

const emptyFacetForm: FacetForm = { slug: "", labelId: "", labelEn: "", sortOrder: 0 };
const emptyTagForm: TagForm = { facet: "", slug: "", labelId: "", labelEn: "", sortOrder: 0 };

export function TaxonomySection() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [facets, setFacets] = useState<AdminTaxonomyFacet[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [facetForm, setFacetForm] = useState<FacetForm>(emptyFacetForm);
  const [editingFacet, setEditingFacet] = useState<string | null>(null);
  const [tagForm, setTagForm] = useState<TagForm | null>(null);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // HP: one facet open at a time + search + bounded tag rows, so
  // the page is not a ±13.000px stack of every tag.
  const [openFacet, setOpenFacet] = useState<string | null>(null);
  const [taxQuery, setTaxQuery] = useState("");
  const [facetFormOpen, setFacetFormOpen] = useState(false);
  const [tagVisible, setTagVisible] = useState<Record<string, number>>({});
  const facetPages = useVisibleCount(15);

  const load = useCallback(async () => {
    setError(null);
    try {
      setFacets(await adminGetTaxonomy());
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);


  const facetLabel = (facet: AdminTaxonomyFacet) =>
    (lang === "id" ? facet.labelId : facet.labelEn) || facet.slug;
  const tagLabel = (tag: AdminTaxonomyTag) =>
    (lang === "id" ? tag.labelId : tag.labelEn) || tag.slug;

  async function run(
    key: string,
    action: () => Promise<void>,
    done: string,
    inSheet = false,
  ) {
    setBusyKey(key);
    setActionError(null);
    setFormError(null);
    setNotice(null);
    try {
      await action();
      setNotice(done);
      await load();
      return true;
    } catch (err) {
      // 409 facet_has_tags / tag_in_use land here with a plain
      // message — inside the sheet when the form lives there, so
      // the error is never hidden behind the modal.
      const message = adminErrorMessage(t, err);
      if (inSheet) setFormError(message);
      else setActionError(message);
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function onFacetSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await run(
      "facet-form",
      async () => {
        if (editingFacet) {
          await adminUpdateTaxonomyFacet(editingFacet, {
            label_id: facetForm.labelId.trim(),
            label_en: facetForm.labelEn.trim(),
            sort_order: facetForm.sortOrder,
          });
        } else {
          await adminCreateTaxonomyFacet({
            slug: facetForm.slug.trim(),
            label_id: facetForm.labelId.trim(),
            label_en: facetForm.labelEn.trim(),
            sort_order: facetForm.sortOrder,
          });
        }
      },
      `${t["admx.taxFacetSaved"]} ${facetForm.labelId.trim() || facetForm.slug}`,
      true,
    );
    setSaving(false);
    if (ok) {
      setFacetForm(emptyFacetForm);
      setEditingFacet(null);
      setFacetFormOpen(false);
    }
  }

  async function onTagSubmit(e: FormEvent) {
    e.preventDefault();
    if (!tagForm) return;
    setSaving(true);
    const ok = await run(
      "tag-form",
      async () => {
        if (editingTagId) {
          await adminUpdateTaxonomyTag(editingTagId, {
            label_id: tagForm.labelId.trim(),
            label_en: tagForm.labelEn.trim(),
            sort_order: tagForm.sortOrder,
          });
        } else {
          await adminCreateTaxonomyTag({
            facet: tagForm.facet,
            slug: tagForm.slug.trim(),
            label_id: tagForm.labelId.trim(),
            label_en: tagForm.labelEn.trim(),
            sort_order: tagForm.sortOrder,
          });
        }
      },
      `${t["admx.taxTagSaved"]} ${tagForm.labelId.trim() || tagForm.slug}`,
      true,
    );
    setSaving(false);
    if (ok) {
      setTagForm(null);
      setEditingTagId(null);
    }
  }

  async function onDeleteFacet(facet: AdminTaxonomyFacet) {
    if (
      !(await confirm(
        t["admx.taxConfirmDeleteFacet"].replace("{name}", facetLabel(facet)),
        { destructive: true },
      ))
    ) {
      return;
    }
    await run(
      `facet-del-${facet.slug}`,
      () => adminDeleteTaxonomyFacet(facet.slug),
      `${t["admx.deleted"]} ${facetLabel(facet)}`,
    );
  }

  async function onDeleteTag(tag: AdminTaxonomyTag) {
    if (
      !(await confirm(
        t["admx.taxConfirmDeleteTag"].replace("{name}", tagLabel(tag)),
        { destructive: true },
      ))
    ) {
      return;
    }
    await run(
      `tag-del-${tag.id}`,
      () => adminDeleteTaxonomyTag(tag.id),
      `${t["admx.deleted"]} ${tagLabel(tag)}`,
    );
  }

  if (error !== null && facets === null) {
    return <AdminSectionError error={error} onRetry={() => void load()} />;
  }

  const labelFields = (
    prefix: string,
    labelId: string,
    labelEn: string,
    sortOrder: number,
    patch: (next: { labelId?: string; labelEn?: string; sortOrder?: number }) => void,
  ) => (
    <>
      <div>
        <label className={labelClass} htmlFor={`${prefix}-label-id`}>
          {t["admx.taxLabelId"]}
        </label>
        <input
          id={`${prefix}-label-id`}
          className={inputClass}
          value={labelId}
          required
          onChange={(e) => patch({ labelId: e.target.value })}
        />
      </div>
      <div>
        <label className={labelClass} htmlFor={`${prefix}-label-en`}>
          {t["admx.taxLabelEn"]}
        </label>
        <input
          id={`${prefix}-label-en`}
          className={inputClass}
          value={labelEn}
          required
          onChange={(e) => patch({ labelEn: e.target.value })}
        />
      </div>
      <div>
        <label className={labelClass} htmlFor={`${prefix}-sort`}>
          {t["admx.taxSortOrder"]}
        </label>
        <input
          id={`${prefix}-sort`}
          type="number"
          className={inputClass}
          value={sortOrder}
          onChange={(e) => patch({ sortOrder: Number(e.target.value) || 0 })}
        />
      </div>
    </>
  );

  const taxNeedle = taxQuery.trim().toLowerCase();
  const visibleFacets = (facets ?? [])
    .map((facet) => ({
      facet,
      tags: taxNeedle
        ? facet.tags.filter(
            (tag) =>
              tag.slug.toLowerCase().includes(taxNeedle) ||
              tag.labelId.toLowerCase().includes(taxNeedle) ||
              tag.labelEn.toLowerCase().includes(taxNeedle),
          )
        : facet.tags,
    }))
    .filter(
      ({ facet, tags }) =>
        !taxNeedle ||
        tags.length > 0 ||
        facet.slug.toLowerCase().includes(taxNeedle) ||
        facet.labelId.toLowerCase().includes(taxNeedle) ||
        facet.labelEn.toLowerCase().includes(taxNeedle),
    );

  return (
    <div>
      {notice && <SuccessBox message={notice} />}
      {actionError && <ErrorBox message={actionError} />}
      {error !== null && facets !== null && (
        <AdminSectionError error={error} onRetry={() => void load()} />
      )}

      <AdminToolbar>
        <div className="min-w-[200px] flex-1">
          <label className={labelClass} htmlFor="tax-search">
            {lang === "id" ? "Cari faset / tag" : "Search facets / tags"}
          </label>
          <input
            id="tax-search"
            type="search"
            value={taxQuery}
            onChange={(e) => {
              setTaxQuery(e.target.value);
              facetPages.reset();
            }}
            className={inputClass}
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingFacet(null);
            setFacetForm(emptyFacetForm);
            setFormError(null);
            setFacetFormOpen(true);
          }}
          className={primaryButtonClass}
        >
          {t["admx.taxFacetNew"]}
        </button>
      </AdminToolbar>

      <AdminSheet
        open={facetFormOpen || editingFacet !== null}
        title={editingFacet ? t["admx.taxFacetEdit"] : t["admx.taxFacetNew"]}
        onClose={() => {
          setFacetFormOpen(false);
          setEditingFacet(null);
          setFacetForm(emptyFacetForm);
        }}
      >
      <form id="tax-facet-form" onSubmit={onFacetSubmit} className="grid gap-4">
        {formError && <ErrorBox message={formError} />}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelClass} htmlFor="tax-facet-slug">
              {t["admx.taxSlug"]}
            </label>
            <input
              id="tax-facet-slug"
              className={inputClass}
              value={facetForm.slug}
              required
              disabled={editingFacet !== null}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              autoComplete="off"
              onChange={(e) => setFacetForm((prev) => ({ ...prev, slug: e.target.value }))}
            />
            <p className="aks-meta mt-1.5">
              {t["admx.taxSlugHint"]}
            </p>
          </div>
          {labelFields(
            "tax-facet",
            facetForm.labelId,
            facetForm.labelEn,
            facetForm.sortOrder,
            (next) => setFacetForm((prev) => ({ ...prev, ...next })),
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.submitting : t["admx.taxFacetSave"]}
          </button>
          <button
            type="button"
            onClick={() => {
              setFacetFormOpen(false);
              setEditingFacet(null);
              setFacetForm(emptyFacetForm);
            }}
            className={secondaryButtonClass}
          >
            {t.cancel}
          </button>
        </div>
      </form>
      </AdminSheet>

      <AdminSheet
        open={tagForm !== null}
        title={`${editingTagId ? t["admx.taxTagEdit"] : t["admx.taxTagNew"]}${tagForm ? ` — ${tagForm.facet}` : ""}`}
        onClose={() => {
          setTagForm(null);
          setEditingTagId(null);
        }}
      >
        {tagForm && (
        <form id="tax-tag-form" onSubmit={onTagSubmit} className="grid gap-4">
          {formError && <ErrorBox message={formError} />}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelClass} htmlFor="tax-tag-slug">
                {t["admx.taxSlug"]}
              </label>
              <input
                id="tax-tag-slug"
                className={inputClass}
                value={tagForm.slug}
                required
                disabled={editingTagId !== null}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                autoComplete="off"
                onChange={(e) =>
                  setTagForm((prev) => (prev ? { ...prev, slug: e.target.value } : prev))
                }
              />
              <p className="aks-meta mt-1.5">
                {t["admx.taxSlugHint"]}
              </p>
            </div>
            {labelFields("tax-tag", tagForm.labelId, tagForm.labelEn, tagForm.sortOrder, (next) =>
              setTagForm((prev) => (prev ? { ...prev, ...next } : prev)),
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? t.submitting : t["admx.taxTagSave"]}
            </button>
            <button
              type="button"
              onClick={() => {
                setTagForm(null);
                setEditingTagId(null);
              }}
              className={secondaryButtonClass}
            >
              {t.cancel}
            </button>
          </div>
        </form>
        )}
      </AdminSheet>

      {facets === null ? (
        <AdminLoadingRows />
      ) : facets.length === 0 ? (
        <AdminEmptyNote text={t["admx.taxEmpty"]} />
      ) : (
        <div className="mt-6 border-b border-ink/10 dark:border-white/10">
          {visibleFacets.length === 0 && (
            <AdminEmptyNote
              text={lang === "id" ? "Tidak ada faset/tag yang cocok." : "No matching facets/tags."}
            />
          )}
          {visibleFacets
            .slice(0, facetPages.visible)
            .map(({ facet, tags: facetTags }) => {
            const facetOpen = taxNeedle !== "" || openFacet === facet.slug;
            const shownTags = facetTags.slice(0, tagVisible[facet.slug] ?? 12);
            return (
            <section key={facet.slug} className="border-t border-ink/10 py-4 dark:border-white/10" aria-label={facetLabel(facet)}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={facetOpen}
                      onClick={() =>
                        setOpenFacet(openFacet === facet.slug ? null : facet.slug)
                      }
                      className="aks-h3 inline-flex items-center gap-2 text-left"
                    >
                      <span aria-hidden="true">{facetOpen ? "▾" : "▸"}</span>
                      {facetLabel(facet)}
                    </button>
                    {facet.isSystem && <AdminBadge label={t["admx.taxSystem"]} tone="ice" />}
                    <AdminBadge
                      label={facet.isActive ? t.adminActive : t.adminInactive}
                      tone={facet.isActive ? "green" : "muted"}
                    />
                  </span>
                  <span className="aks-meta mt-0.5 block">
                    {`${facet.slug} · ${t["admx.taxTagCount"].replace("{count}", formatCount(facet.tags.length, lang))}`}
                  </span>
                </span>
                <span className="flex shrink-0 flex-wrap gap-1">
                  <AdminIconButton
                    icon="tag"
                    label={`${t["admx.taxTagNew"]}: ${facetLabel(facet)}`}
                    onClick={() => {
                      setEditingTagId(null);
                      setFormError(null);
                      setTagForm({ ...emptyTagForm, facet: facet.slug });
                    }}
                  />
                  <AdminIconButton
                    icon="edit"
                    label={`${t.adminEdit}: ${facetLabel(facet)}`}
                    onClick={() => {
                      setFormError(null);
                      setFacetFormOpen(true);
                      setEditingFacet(facet.slug);
                      setFacetForm({
                        slug: facet.slug,
                        labelId: facet.labelId,
                        labelEn: facet.labelEn,
                        sortOrder: facet.sortOrder,
                      });
                    }}
                  />
                  <AdminIconButton
                    icon={facet.isActive ? "deactivate" : "activate"}
                    label={`${facet.isActive ? t["admx.eventDeactivate"] : t["admx.eventActivate"]}: ${facetLabel(facet)}`}
                    busy={busyKey === `facet-toggle-${facet.slug}`}
                    onClick={() =>
                      void run(
                        `facet-toggle-${facet.slug}`,
                        () =>
                          adminUpdateTaxonomyFacet(facet.slug, {
                            is_active: !facet.isActive,
                          }),
                        `${facetLabel(facet)}: ${!facet.isActive ? t.adminActive : t.adminInactive}`,
                      )
                    }
                  />
                  <AdminIconButton
                    icon="delete"
                    label={`${t["admx.delete"]}: ${facetLabel(facet)}`}
                    busy={busyKey === `facet-del-${facet.slug}`}
                    onClick={() => void onDeleteFacet(facet)}
                  />
                </span>
              </div>

              {!facetOpen ? null : facetTags.length === 0 ? (
                <p className="aks-meta mt-3">
                  {t["admx.taxTagsEmpty"]}
                </p>
              ) : (
                <>
                <ul className="mt-3 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                  {shownTags.map((tag) => (
                    <li
                      key={tag.id || tag.slug}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink dark:text-white">
                            {tagLabel(tag)}
                          </span>
                          {!tag.isActive && (
                            <AdminBadge label={t.adminInactive} tone="muted" />
                          )}
                        </span>
                        <span className="aks-meta block">
                          {`${tag.slug} · ${t["admx.taxUsage"].replace("{count}", formatCount(tag.usageCount, lang))}`}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-wrap gap-1">
                        <AdminIconButton
                          icon="edit"
                          label={`${t.adminEdit}: ${tagLabel(tag)}`}
                          onClick={() => {
                            setEditingTagId(tag.id);
                            setFormError(null);
                            setTagForm({
                              facet: facet.slug,
                              slug: tag.slug,
                              labelId: tag.labelId,
                              labelEn: tag.labelEn,
                              sortOrder: tag.sortOrder,
                            });
                          }}
                        />
                        <AdminIconButton
                          icon={tag.isActive ? "deactivate" : "activate"}
                          label={`${tag.isActive ? t["admx.eventDeactivate"] : t["admx.eventActivate"]}: ${tagLabel(tag)}`}
                          busy={busyKey === `tag-toggle-${tag.id}`}
                          onClick={() =>
                            void run(
                              `tag-toggle-${tag.id}`,
                              () =>
                                adminUpdateTaxonomyTag(tag.id, {
                                  is_active: !tag.isActive,
                                }),
                              `${tagLabel(tag)}: ${!tag.isActive ? t.adminActive : t.adminInactive}`,
                            )
                          }
                        />
                        <AdminIconButton
                          icon="delete"
                          label={`${t["admx.delete"]}: ${tagLabel(tag)}`}
                          busy={busyKey === `tag-del-${tag.id}`}
                          onClick={() => void onDeleteTag(tag)}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
                <AdminShowMore
                  total={facetTags.length}
                  visible={shownTags.length}
                  onShowMore={() =>
                    setTagVisible((prev) => ({
                      ...prev,
                      [facet.slug]: (prev[facet.slug] ?? 12) + 12,
                    }))
                  }
                />
                </>
              )}
            </section>
            );
            })}
          <AdminShowMore
            total={visibleFacets.length}
            visible={facetPages.visible}
            onShowMore={facetPages.showMore}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Integrations (SMTP + WhatsApp, super admin)
// ---------------------------------------------------------------------------

interface IntegrationsForm {
  smtpHost: string;
  smtpPort: string;
  smtpUsername: string;
  smtpFrom: string;
  smtpPassword: string;
  clearSmtpPassword: boolean;
  waPhoneId: string;
  waBusinessId: string;
  waAccessToken: string;
  clearWaAccessToken: boolean;
  waVerifyToken: string;
  clearWaVerifyToken: boolean;
}

const emptyIntegrationsForm: IntegrationsForm = {
  smtpHost: "",
  smtpPort: "",
  smtpUsername: "",
  smtpFrom: "",
  smtpPassword: "",
  clearSmtpPassword: false,
  waPhoneId: "",
  waBusinessId: "",
  waAccessToken: "",
  clearWaAccessToken: false,
  waVerifyToken: "",
  clearWaVerifyToken: false,
};

export function IntegrationsSection() {
  const { t } = useI18n();
  const { user } = useAuth();
  const isOwner = user?.role === "super_admin";
  const [config, setConfig] = useState<AdminIntegrations | null>(null);
  const [form, setForm] = useState<IntegrationsForm>(emptyIntegrationsForm);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [smtpTestTo, setSmtpTestTo] = useState("");
  const [waTest, setWaTest] = useState({ to: "", template: "", language: "id" });
  const [testing, setTesting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const loaded = await adminGetIntegrations();
      setConfig(loaded);
      setForm({
        ...emptyIntegrationsForm,
        smtpHost: loaded.smtp.host,
        smtpPort: loaded.smtp.port > 0 ? String(loaded.smtp.port) : "",
        smtpUsername: loaded.smtp.username,
        smtpFrom: loaded.smtp.from,
        waPhoneId: loaded.whatsapp.phoneNumberId,
        waBusinessId: loaded.whatsapp.businessAccountId,
      });
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    if (isOwner) void load();
  }, [isOwner, load]);

  if (!isOwner) return <SuperOnlyNote />;
  if (error !== null && config === null) {
    return <AdminSectionError error={error} onRetry={() => void load()} />;
  }
  if (config === null) return <AdminLoadingRows />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setActionError(null);
    setNotice(null);
    const port = Number(form.smtpPort);
    if (form.smtpPort.trim() !== "" && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      setSaving(false);
      setActionError(`${t.errValidation} (smtp_port)`);
      document.getElementById("int-smtp-port")?.focus();
      return;
    }
    const input: IntegrationsInput = {
      smtp_host: form.smtpHost.trim(),
      ...(Number.isInteger(port) && port > 0 ? { smtp_port: port } : {}),
      smtp_username: form.smtpUsername.trim(),
      smtp_from: form.smtpFrom.trim(),
      whatsapp_phone_number_id: form.waPhoneId.trim(),
      whatsapp_business_account_id: form.waBusinessId.trim(),
      // Secrets are write-only: send only a typed replacement, or an
      // explicit clear flag. Blank never overwrites the stored value.
      ...(form.smtpPassword ? { smtp_password: form.smtpPassword } : {}),
      ...(form.clearSmtpPassword && !form.smtpPassword
        ? { clear_smtp_password: true }
        : {}),
      ...(form.waAccessToken
        ? { whatsapp_access_token: form.waAccessToken }
        : {}),
      ...(form.clearWaAccessToken && !form.waAccessToken
        ? { clear_whatsapp_access_token: true }
        : {}),
      ...(form.waVerifyToken
        ? { whatsapp_verify_token: form.waVerifyToken }
        : {}),
      ...(form.clearWaVerifyToken && !form.waVerifyToken
        ? { clear_whatsapp_verify_token: true }
        : {}),
    };
    try {
      await adminUpdateIntegrations(input);
      setNotice(t["admx.intSaved"]);
      await load();
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function onTest(kind: "smtp" | "whatsapp") {
    setTesting(kind);
    setActionError(null);
    setNotice(null);
    try {
      if (kind === "smtp") {
        await adminTestSmtp(smtpTestTo.trim());
      } else {
        await adminTestWhatsapp({
          to: waTest.to.trim(),
          template_name: waTest.template.trim(),
          language_code: waTest.language.trim() || "id",
        });
      }
      setNotice(t["admx.intTestSent"]);
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setTesting(null);
    }
  }

  const textField = (
    id: string,
    label: string,
    value: string,
    patch: (value: string) => void,
    extra: { type?: string; autoComplete?: string; inputMode?: "numeric" } = {},
  ) => (
    <div>
      <label className={labelClass} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        value={value}
        type={extra.type ?? "text"}
        autoComplete={extra.autoComplete ?? "off"}
        inputMode={extra.inputMode}
        onChange={(e) => patch(e.target.value)}
      />
    </div>
  );

  const secretField = (
    id: string,
    label: string,
    value: string,
    patch: (value: string) => void,
    configured: boolean,
    masked: string,
    clear: boolean,
    setClear: (value: boolean) => void,
  ) => (
    <div>
      <label className={labelClass} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        type="password"
        autoComplete="new-password"
        value={value}
        placeholder={configured ? masked || "••••••••" : ""}
        onChange={(e) => patch(e.target.value)}
      />
      <p className="aks-meta mt-1.5">
        {`${configured ? t["admx.intSecretConfigured"].replace("{masked}", masked || "••••••••") : t["admx.intSecretNotConfigured"]} ${t["admx.intSecretHint"]}`}
      </p>
      {configured && (
        <label className="mt-1 flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink/85 dark:text-white/85">
          <input
            type="checkbox"
            checked={clear}
            onChange={(e) => setClear(e.target.checked)}
            className="h-4 w-4 shrink-0 accent-ice-deep"
          />
          {t["admx.intClearSecret"]}
        </label>
      )}
    </div>
  );

  const envNote = (overrides: string[]) =>
    overrides.length > 0 ? (
      <p className="mt-2 border-l-2 border-coin bg-coin-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-coin-bright dark:bg-coin/10 dark:text-coin-bright">
        {t["admx.intEnvOverrides"].replace("{fields}", overrides.join(", "))}
      </p>
    ) : null;

  return (
    <div>
      {(notice || actionError) && (
        <div className="sticky top-[72px] z-30 -mx-1 bg-white/95 lg:top-[76px] px-1 py-2 backdrop-blur dark:bg-graphite/95">
          {notice && <SuccessBox message={notice} />}
          {actionError && <ErrorBox message={actionError} />}
        </div>
      )}
      {error !== null && (
        <AdminSectionError error={error} onRetry={() => void load()} />
      )}
      <p className="mt-2 border-l-2 border-ice bg-ice-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
        {`${t["admx.intEnvNote"]} ${config.encryptionConfigured ? t["admx.intEncryptionOn"] : t["admx.intEncryptionOff"]}`}
      </p>

      <form onSubmit={onSubmit} className="mt-4">
        <section className="border-t border-ink/10 py-5 dark:border-white/10" aria-label={t["admx.intSmtpTitle"]}>
          <h2 className="aks-h3">
            {t["admx.intSmtpTitle"]}
          </h2>
          {envNote(config.smtp.envOverrides)}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {textField("int-smtp-host", t["admx.intSmtpHost"], form.smtpHost, (v) =>
              setForm((prev) => ({ ...prev, smtpHost: v })),
            )}
            {textField(
              "int-smtp-port",
              t["admx.intSmtpPort"],
              form.smtpPort,
              (v) => setForm((prev) => ({ ...prev, smtpPort: v })),
              { type: "number", inputMode: "numeric" },
            )}
            {textField("int-smtp-username", t["admx.intSmtpUsername"], form.smtpUsername, (v) =>
              setForm((prev) => ({ ...prev, smtpUsername: v })),
            )}
            {textField("int-smtp-from", t["admx.intSmtpFrom"], form.smtpFrom, (v) =>
              setForm((prev) => ({ ...prev, smtpFrom: v })),
              { type: "email" },
            )}
            {secretField(
              "int-smtp-password",
              t["admx.intSmtpPasswordNew"],
              form.smtpPassword,
              (v) => setForm((prev) => ({ ...prev, smtpPassword: v })),
              config.smtp.passwordConfigured,
              config.smtp.passwordMasked,
              form.clearSmtpPassword,
              (v) => setForm((prev) => ({ ...prev, clearSmtpPassword: v })),
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <label className={labelClass} htmlFor="int-smtp-test-to">
                {t["admx.intTestTo"]}
              </label>
              <input
                id="int-smtp-test-to"
                type="email"
                className={inputClass}
                value={smtpTestTo}
                autoComplete="off"
                onChange={(e) => setSmtpTestTo(e.target.value)}
              />
            </div>
            <button
              type="button"
              disabled={testing !== null || smtpTestTo.trim() === ""}
              onClick={() => void onTest("smtp")}
              className={secondaryButtonClass}
            >
              {testing === "smtp" ? t.submitting : t["admx.intSendTest"]}
            </button>
          </div>
        </section>

        <section className="border-t border-ink/10 py-5 dark:border-white/10" aria-label={t["admx.intWhatsappTitle"]}>
          <h2 className="aks-h3">
            {t["admx.intWhatsappTitle"]}
          </h2>
          {envNote(config.whatsapp.envOverrides)}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {textField("int-wa-phone", t["admx.intWaPhoneId"], form.waPhoneId, (v) =>
              setForm((prev) => ({ ...prev, waPhoneId: v })),
            )}
            {textField("int-wa-business", t["admx.intWaBusinessId"], form.waBusinessId, (v) =>
              setForm((prev) => ({ ...prev, waBusinessId: v })),
            )}
            {secretField(
              "int-wa-access",
              t["admx.intWaAccessTokenNew"],
              form.waAccessToken,
              (v) => setForm((prev) => ({ ...prev, waAccessToken: v })),
              config.whatsapp.accessTokenConfigured,
              config.whatsapp.accessTokenMasked,
              form.clearWaAccessToken,
              (v) => setForm((prev) => ({ ...prev, clearWaAccessToken: v })),
            )}
            {secretField(
              "int-wa-verify",
              t["admx.intWaVerifyTokenNew"],
              form.waVerifyToken,
              (v) => setForm((prev) => ({ ...prev, waVerifyToken: v })),
              config.whatsapp.verifyTokenConfigured,
              config.whatsapp.verifyTokenMasked,
              form.clearWaVerifyToken,
              (v) => setForm((prev) => ({ ...prev, clearWaVerifyToken: v })),
            )}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {textField("int-wa-test-to", t["admx.intWaTestTo"], waTest.to, (v) =>
              setWaTest((prev) => ({ ...prev, to: v })),
            )}
            {textField("int-wa-template", t["admx.intWaTemplate"], waTest.template, (v) =>
              setWaTest((prev) => ({ ...prev, template: v })),
            )}
            {textField("int-wa-language", t["admx.intWaLanguage"], waTest.language, (v) =>
              setWaTest((prev) => ({ ...prev, language: v })),
            )}
          </div>
          <div className="mt-3">
            <button
              type="button"
              disabled={
                testing !== null || waTest.to.trim() === "" || waTest.template.trim() === ""
              }
              onClick={() => void onTest("whatsapp")}
              className={secondaryButtonClass}
            >
              {testing === "whatsapp" ? t.submitting : t["admx.intSendTest"]}
            </button>
          </div>
        </section>

        <div className="border-t border-ink/10 pt-5 dark:border-white/10">
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.submitting : t["admx.intSave"]}
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Admins & permissions (super admin)
// ---------------------------------------------------------------------------

export function AdminsSection() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user: me } = useAuth();
  const isOwner = me?.role === "super_admin";
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const adminPages = useVisibleCount(15);
  const [available, setAvailable] = useState<AvailablePermission[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    displayName: "",
    email: "",
    password: "",
    permissions: [] as string[],
  });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await adminListAdmins();
      setAdmins(data.admins);
      setAvailable(data.availablePermissions);
      setDrafts(
        Object.fromEntries(data.admins.map((admin) => [admin.id, admin.permissions])),
      );
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    if (isOwner) void load();
  }, [isOwner, load]);

  if (!isOwner) return <SuperOnlyNote />;
  if (error !== null && admins === null) {
    return <AdminSectionError error={error} onRetry={() => void load()} />;
  }

  const permissionLabel = (permission: AvailablePermission) =>
    (lang === "id" ? permission.labelId : permission.labelEn) || permission.key;

  function togglePermission(list: string[], key: string): string[] {
    return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
  }

  const permissionCheckboxes = (
    idPrefix: string,
    selected: string[],
    onToggle: (key: string) => void,
    disabled = false,
  ) => (
    <fieldset>
      <legend className={labelClass}>{t["admx.admAdminPermissions"]}</legend>
      <div className="mt-1.5 grid gap-x-6 sm:grid-cols-2">
        {available.map((permission) => {
          const locked = disabled || !permission.grantable;
          return (
            <label
              key={permission.key}
              className={`flex min-h-[38px] items-center gap-2.5 rounded-md px-2 py-1 text-sm font-semibold ${
                locked
                  ? "text-ink/45 dark:text-white/45"
                  : "cursor-pointer text-ink/85 hover:bg-ice-soft/60 dark:text-white/85 dark:hover:bg-white/5"
              }`}
            >
              <input
                id={`${idPrefix}-${permission.key}`}
                type="checkbox"
                checked={selected.includes(permission.key)}
                disabled={locked}
                onChange={() => onToggle(permission.key)}
                className="h-4 w-4 shrink-0 accent-ice-deep"
              />
              <span className="min-w-0">
                {permissionLabel(permission)}
                {!permission.grantable && (
                  <span className="aks-meta block text-xs">
                    {t["admx.admAdminNotGrantable"]}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setActionError(null);
    setFormError(null);
    setNotice(null);
    try {
      await adminCreateAdmin({
        email: form.email.trim(),
        password: form.password,
        display_name: form.displayName.trim(),
        permissions: form.permissions,
      });
      setForm({ displayName: "", email: "", password: "", permissions: [] });
      setCreateOpen(false);
      setNotice(`${t["admx.admAdminAdded"]} ${form.displayName.trim() || form.email.trim()}`);
      await load();
    } catch (err) {
      // Inside the sheet, never behind the modal.
      setFormError(adminErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function runAdminAction(
    id: string,
    action: () => Promise<void>,
    done: string,
  ) {
    setBusyId(id);
    setActionError(null);
    setNotice(null);
    try {
      await action();
      setNotice(done);
      await load();
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRevoke(admin: AdminAccount) {
    if (
      !(await confirm(
        t["admx.admAdminConfirmRevoke"].replace("{name}", admin.displayName || admin.email),
        { destructive: true },
      ))
    ) {
      return;
    }
    await runAdminAction(
      admin.id,
      () => adminRevokeAdmin(admin.id),
      t["admx.admAdminRevoked"],
    );
  }

  return (
    <div>
      {notice && <SuccessBox message={notice} />}
      {actionError && <ErrorBox message={actionError} />}
      {error !== null && admins !== null && (
        <AdminSectionError error={error} onRetry={() => void load()} />
      )}

      <AdminToolbar>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
          className={primaryButtonClass}
        >
          {t["admx.admAdminNew"]}
        </button>
      </AdminToolbar>
      <AdminSheet
        open={createOpen}
        title={t["admx.admAdminNew"]}
        onClose={() => setCreateOpen(false)}
      >
      <form onSubmit={onCreate} className="grid gap-4">
        {formError && <ErrorBox message={formError} />}
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={labelClass} htmlFor="admin-new-name">
              {t.displayName}
            </label>
            <input
              id="admin-new-name"
              className={inputClass}
              value={form.displayName}
              required
              autoComplete="off"
              onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="admin-new-email">
              {t.email}
            </label>
            <input
              id="admin-new-email"
              type="email"
              className={inputClass}
              value={form.email}
              required
              autoComplete="off"
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="admin-new-password">
              {t.password}
            </label>
            <input
              id="admin-new-password"
              type="password"
              className={inputClass}
              value={form.password}
              required
              autoComplete="new-password"
              onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
            />
            <p className="aks-meta mt-1.5">
              {t["admx.admAdminPasswordHint"]}
            </p>
          </div>
        </div>
        {available.length > 0 &&
          permissionCheckboxes("admin-new-perm", form.permissions, (key) =>
            setForm((prev) => ({
              ...prev,
              permissions: togglePermission(prev.permissions, key),
            })),
          )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.submitting : t["admx.admAdminAdd"]}
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(false)}
            className={secondaryButtonClass}
          >
            {t.cancel}
          </button>
        </div>
      </form>
      </AdminSheet>

      {admins === null ? (
        <AdminLoadingRows />
      ) : admins.length === 0 ? (
        <AdminEmptyNote text={t["admx.admAdminEmpty"]} />
      ) : (
        <div className="mt-6 border-b border-ink/10 dark:border-white/10">
          {admins.slice(0, adminPages.visible).map((admin) => {
            const isSuper = admin.role === "super_admin";
            const isSelf = me !== null && admin.id === me.id;
            const draft = drafts[admin.id] ?? admin.permissions;
            return (
              <section
                key={admin.id}
                className="border-t border-ink/10 py-5 dark:border-white/10"
                aria-label={admin.displayName || admin.email}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="aks-h3">
                        {admin.displayName || admin.email}
                      </strong>
                      <RoleBadge role={(isSuper ? "super_admin" : "admin") as Role} />
                      <AdminBadge
                        label={
                          admin.permissionsCustom
                            ? t["admx.admAdminPermissionsCustom"]
                            : t["admx.admAdminPermissionsDefault"]
                        }
                        tone={admin.permissionsCustom ? "ice" : "muted"}
                      />
                    </span>
                    <span
                      className="aks-meta mt-0.5 block max-w-xl truncate"
                      title={admin.email}
                    >
                      {`${admin.email}${admin.createdAt ? ` · ${formatAdminDate(admin.createdAt, lang)}` : ""}`}
                    </span>
                  </span>
                  {!isSuper && !isSelf && (
                    <button
                      type="button"
                      disabled={busyId === admin.id}
                      className={smallDanger}
                      onClick={() => void onRevoke(admin)}
                    >
                      {t["admx.admAdminRevoke"]}
                    </button>
                  )}
                </div>
                {available.length > 0 && (
                  <div className="mt-3">
                    {permissionCheckboxes(
                      `admin-perm-${admin.id}`,
                      draft,
                      (key) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [admin.id]: togglePermission(draft, key),
                        })),
                      isSuper,
                    )}
                    {!isSuper && (
                      <div className="mt-3 flex flex-wrap gap-1">
                        <button
                          type="button"
                          disabled={busyId === admin.id}
                          className={smallSecondary}
                          onClick={() =>
                            void runAdminAction(
                              admin.id,
                              () =>
                                adminUpdateAdminPermissions(admin.id, {
                                  permissions: draft,
                                }),
                              t["admx.admAdminPermissionsSaved"],
                            )
                          }
                        >
                          {busyId === admin.id
                            ? t.submitting
                            : t["admx.admAdminSavePermissions"]}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === admin.id || !admin.permissionsCustom}
                          className={smallSecondary}
                          onClick={() =>
                            void runAdminAction(
                              admin.id,
                              () =>
                                adminUpdateAdminPermissions(admin.id, { reset: true }),
                              t["admx.admAdminPermissionsSaved"],
                            )
                          }
                        >
                          {t["admx.admAdminResetPermissions"]}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {admins !== null && (
        <AdminShowMore total={admins.length} visible={adminPages.visible} onShowMore={adminPages.showMore} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Payouts (Penarikan) — earned-coin withdrawal queue + settings.
// Coins were held at request time; the owner approves, transfers
// manually, and marks paid with the transfer reference. Decisions
// are super_admin only (server-enforced, mirrored here).
// ---------------------------------------------------------------------------

const PAYOUT_STATUSES = ["", "pending", "approved", "paid", "rejected"] as const;

export function PayoutsSection() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const isOwner = user?.role === "super_admin";
  const confirm = useConfirm();
  const [status, setStatus] = useState<string>("pending");
  const [payouts, setPayouts] = useState<AdminPayout[] | null>(null);
  const payoutPages = useVisibleCount(20);
  const [settings, setSettings] = useState<AdminPayoutSettings | null>(null);
  const [canDecide, setCanDecide] = useState(false);
  const [note, setNote] = useState("");
  const [transferRef, setTransferRef] = useState("");
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback(async (statusFilter: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const data = await adminListPayouts(statusFilter);
      if (seq !== requestSeq.current) return;
      setPayouts(data.payouts);
      setSettings(data.settings);
      setCanDecide(data.canDecide);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(status);
  }, [load, status]);

  const statusLabel = (value: string) => {
    switch (value) {
      case "pending":
        return t["admx.payStatusPending"];
      case "approved":
        return t["admx.payStatusApproved"];
      case "rejected":
        return t["admx.payStatusRejected"];
      case "paid":
        return t["admx.payStatusPaid"];
      case "cancelled":
        return t["payout.statusCancelled"];
      default:
        return humanizeKey(value, lang);
    }
  };

  async function onAction(payout: AdminPayout, action: PayoutAction) {
    if (action === "reject" && note.trim().length < 3) {
      setNotice(null);
      setActionError(t["admx.errRejectReason"]);
      document.getElementById("payout-note")?.focus();
      return;
    }
    if (action === "mark-paid" && transferRef.trim().length < 3) {
      setNotice(null);
      setActionError(t["admx.payTransferRef"]);
      document.getElementById("payout-transfer-ref")?.focus();
      return;
    }
    const amount = formatIdr(payout.amountIdr, lang);
    const name = payout.displayName || payout.email;
    const confirmText =
      action === "approve"
        ? t["admx.payConfirmApprove"]
        : action === "reject"
          ? t["admx.payConfirmReject"]
          : t["admx.payConfirmMarkPaid"];
    if (
      !(await confirm(
        confirmText.replace("{amount}", amount).replace("{name}", name),
        { destructive: action === "reject" },
      ))
    ) {
      return;
    }
    setBusyId(payout.id);
    setActionError(null);
    setNotice(null);
    try {
      await adminPayoutAction(payout.id, action, note, transferRef);
      setNote("");
      setTransferRef("");
      const nextStatus =
        action === "approve" ? "approved" : action === "reject" ? "rejected" : "paid";
      setNotice(
        `${t["admx.payDone"]} ${name} · ${amount} · ${statusLabel(nextStatus)}`,
      );
      await load(status);
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  async function onReveal(payout: AdminPayout) {
    if (!(await confirm(t["admx.payRevealConfirm"]))) return;
    setBusyId(payout.id);
    setActionError(null);
    try {
      const data = await adminRevealPayoutDestination(payout.id);
      setRevealed((prev) => ({
        ...prev,
        [payout.id]: `${data.method} ${data.destination} · ${data.accountName}`,
      }));
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  async function onSaveSettings(event: FormEvent) {
    event.preventDefault();
    if (!settings || settingsBusy) return;
    setSettingsBusy(true);
    setActionError(null);
    setSettingsError(null);
    setNotice(null);
    try {
      const saved = await adminUpdatePayoutSettings(settings);
      setSettings(saved);
      setSettingsOpen(false);
      setNotice(t["admx.paySettingsSaved"]);
    } catch (err) {
      setSettingsError(adminErrorMessage(t, err));
    } finally {
      setSettingsBusy(false);
    }
  }

  return (
    <div>
      <p className="aks-meta mt-2 max-w-3xl leading-6">
        {t["admx.payManualNote"]}
      </p>
      {!isOwner && (
        <p className="aks-meta mt-2 font-semibold">
          {t["admx.payOwnerOnly"]}
        </p>
      )}

      <AdminSheet
        open={settingsOpen && isOwner && settings !== null}
        title={t["admx.paySettingsTitle"]}
        onClose={() => setSettingsOpen(false)}
      >
      {isOwner && settings && (
        <form onSubmit={onSaveSettings}>
          {settingsError && <ErrorBox message={settingsError} />}
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <div>
              <label className={labelClass} htmlFor="payout-rate">
                {t["admx.payRate"]}
              </label>
              <input
                id="payout-rate"
                className={inputClass}
                type="number"
                min={1}
                max={100000}
                value={settings.rateIdrPerCoin}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    rateIdrPerCoin: Number(e.target.value),
                  })
                }
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="payout-min">
                {t["admx.payMin"]}
              </label>
              <input
                id="payout-min"
                className={inputClass}
                type="number"
                min={1}
                max={1000000}
                value={settings.minCoins}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    minCoins: Number(e.target.value),
                  })
                }
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="payout-hold">
                {t["admx.payHoldDays"]}
              </label>
              <input
                id="payout-hold"
                className={inputClass}
                type="number"
                min={0}
                max={365}
                value={settings.holdDays}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    holdDays: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-ink dark:text-white">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) =>
                setSettings({ ...settings, enabled: e.target.checked })
              }
            />
            {t["admx.payEnabled"]}
          </label>
          <p className="aks-meta mt-2 leading-5">
            {t["admx.paySettingsHint"]}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={settingsBusy}
              className={primaryButtonClass}
            >
              {settingsBusy ? t.submitting : t["admx.paySettingsSave"]}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className={secondaryButtonClass}
            >
              {t.cancel}
            </button>
          </div>
        </form>
      )}
      </AdminSheet>

      <AdminToolbar className="grid max-w-none gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(notice || actionError) && (
          <div className="sm:col-span-2 lg:col-span-4">
            {notice && <SuccessBox message={notice} />}
            {actionError && <ErrorBox message={actionError} />}
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="payout-status">
            {t.admStatusLabel}
          </label>
          <select
            id="payout-status"
            className={inputClass}
            value={status}
            aria-busy={loading || undefined}
            onChange={(e) => setStatus(e.target.value)}
          >
            {PAYOUT_STATUSES.map((value) => (
              <option key={value || "all"} value={value}>
                {value === "" ? t["admx.payStatusAll"] : statusLabel(value)}
              </option>
            ))}
          </select>
        </div>
        {canDecide && (
          <>
            <div>
              <label className={labelClass} htmlFor="payout-note">
                {t["admx.payRejectReason"]}
              </label>
              <input
                id="payout-note"
                className={inputClass}
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="payout-transfer-ref">
                {t["admx.payTransferRef"]}
              </label>
              <input
                id="payout-transfer-ref"
                className={inputClass}
                value={transferRef}
                maxLength={200}
                onChange={(e) => setTransferRef(e.target.value)}
              />
            </div>
          </>
        )}
        {isOwner && settings && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={secondaryButtonClass}
          >
            {t["admx.paySettingsTitle"]}
          </button>
        )}
      </AdminToolbar>

      {error !== null && payouts === null ? (
        <AdminSectionError error={error} onRetry={() => void load(status)} />
      ) : payouts === null ? (
        <AdminLoadingRows />
      ) : payouts.length === 0 ? (
        <AdminEmptyNote text={t["admx.payEmpty"]} />
      ) : (
        <>
          {error !== null && (
            <AdminSectionError error={error} onRetry={() => void load(status)} />
          )}
          <AdminTableWrap className="mt-4 min-w-0">
            <table className="aks-table aks-admin-table">
              <thead>
                <tr>
                  <th scope="col">{t["admx.payoutsTitle"]}</th>
                  <th scope="col">{t.admStatusLabel}</th>
                  <th scope="col" className="text-right">
                    <span className="sr-only">{t["admx.payApprove"]}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {payouts.slice(0, payoutPages.visible).map((payout) => (
                  <tr key={payout.id}>
                    <td className="min-w-0">
                      <strong className="font-semibold tabular-nums text-ink dark:text-white">
                        {`${formatIdr(payout.amountIdr, lang)} · ${t["admx.payCoins"].replace("{coins}", formatCount(payout.coins, lang))}`}
                      </strong>
                      <span className="aks-meta mt-0.5 block">
                        {[
                          payout.displayName,
                          payout.email,
                          payout.destination
                            ? `${t["admx.payDestination"]}: ${payout.destination}`
                            : "",
                          payout.accountName
                            ? `${t["admx.payAccountName"]}: ${payout.accountName}`
                            : "",
                          formatAdminDate(payout.createdAt, lang),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {payout.plagiarismDebtCoins > 0 && (
                        <span className="aks-meta block font-semibold text-red-700 dark:text-red-300">
                          {t["admx.payDebt"].replace(
                            "{coins}",
                            formatCount(payout.plagiarismDebtCoins, lang),
                          )}
                        </span>
                      )}
                      {revealed[payout.id] && (
                        <span className="aks-meta block font-semibold text-ink dark:text-white">
                          {revealed[payout.id]}
                        </span>
                      )}
                      {payout.transferReference && (
                        <span className="aks-meta block">
                          {t["payout.transferRef"].replace(
                            "{ref}",
                            payout.transferReference,
                          )}
                        </span>
                      )}
                      {payout.note && (
                        <span className="aks-meta block">
                          {`${t["admx.payNote"]}: ${payout.note}`}
                        </span>
                      )}
                      {payout.reviewedBy && (
                        <span className="aks-meta block">
                          {t["admx.payReviewedBy"]
                            .replace("{name}", payout.reviewedBy)
                            .replace(
                              "{date}",
                              formatAdminDate(payout.reviewedAt, lang),
                            )}
                        </span>
                      )}
                    </td>
                    <td className="align-middle" data-label={t.admStatusLabel}>
                      <AdminBadge
                        label={statusLabel(payout.status)}
                        tone={
                          payout.status === "paid" ||
                          payout.status === "approved"
                            ? "green"
                            : payout.status === "rejected" ||
                                payout.status === "cancelled"
                              ? "muted"
                              : "ice"
                        }
                      />
                    </td>
                    <td
                      className="text-right align-middle"
                      data-label={t["admx.userActions"]}
                    >
                      {canDecide && (
                        <span className="inline-flex flex-wrap justify-end gap-1">
                          {(payout.status === "pending" ||
                            payout.status === "approved") &&
                            !revealed[payout.id] && (
                              <button
                                type="button"
                                disabled={busyId === payout.id}
                                className={smallGhost}
                                onClick={() => void onReveal(payout)}
                              >
                                {t["admx.payReveal"]}
                              </button>
                            )}
                          {payout.status === "pending" && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === payout.id}
                                className={smallSecondary}
                                onClick={() => void onAction(payout, "approve")}
                              >
                                {busyId === payout.id
                                  ? t.submitting
                                  : t["admx.payApprove"]}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === payout.id}
                                className={smallDanger}
                                onClick={() => void onAction(payout, "reject")}
                              >
                                {t["admx.payReject"]}
                              </button>
                            </>
                          )}
                          {payout.status === "approved" && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === payout.id}
                                className={smallSecondary}
                                onClick={() =>
                                  void onAction(payout, "mark-paid")
                                }
                              >
                                {busyId === payout.id
                                  ? t.submitting
                                  : t["admx.payMarkPaid"]}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === payout.id}
                                className={smallDanger}
                                onClick={() => void onAction(payout, "reject")}
                              >
                                {t["admx.payReject"]}
                              </button>
                            </>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <AdminShowMore total={payouts.length} visible={payoutPages.visible} onShowMore={payoutPages.showMore} />
          </AdminTableWrap>
        </>
      )}

    </div>
  );
}

// ---------------------------------------------------------------------------
// Expanded moderation
// ---------------------------------------------------------------------------

export function ModerationSection() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [type, setType] = useState<ModerationType>("novel");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ModerationItem[] | null>(null);
  const moderationPages = useVisibleCount(20);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);
  const reasonRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (nextType: ModerationType, q: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const loaded = await adminModerationContent(nextType, q);
      if (seq !== requestSeq.current) return;
      setItems(loaded);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(type, "");
    // Search runs on submit; switching type reloads with a blank query.
    setQuery("");
  }, [load, type]);

  const typeLabel = (value: ModerationType) => {
    switch (value) {
      case "chapter":
        return t["admx.modTypeChapter"];
      case "comment":
        return t["admx.modTypeComment"];
      case "audiobook":
        return t["admx.modTypeAudiobook"];
      case "cover":
        return t["admx.modTypeCover"];
      case "listing":
        return t["admx.modTypeListing"];
      case "profile":
        return t["admx.modTypeProfile"];
      default:
        return t["admx.modTypeNovel"];
    }
  };

  const isTakenDown = (item: ModerationItem) =>
    ["taken_down", "takedown", "hidden", "removed", "suspended"].includes(
      item.status.toLowerCase(),
    );
  const isDeleted = (item: ModerationItem) =>
    item.status.toLowerCase() === "deleted";

  async function onAction(item: ModerationItem, action: ModerationAction) {
    // Reason >= 3 chars is mandatory for takedown/delete (API
    // rule); validate here and focus the field so the click never
    // looks dead.
    if (action !== "restore" && reason.trim().length < 3) {
      setNotice(null);
      setActionError(t["admx.modReasonRequired"]);
      reasonRef.current?.focus();
      reasonRef.current?.scrollIntoView({ block: "center" });
      return;
    }
    const title = item.title || item.id;
    const confirmText =
      action === "takedown"
        ? t["admx.modConfirmTakedown"]
        : action === "restore"
          ? t["admx.modConfirmRestore"]
          : t["admx.modConfirmDelete"];
    if (
      !(await confirm(confirmText.replace("{title}", title), {
        destructive: action !== "restore",
      }))
    ) {
      return;
    }
    const key = `${item.type}-${item.id}-${action}`;
    setBusyKey(key);
    setActionError(null);
    setNotice(null);
    try {
      const result = await adminModerationAction(
        item.type || type,
        item.id,
        action,
        reason,
      );
      const actionLabel =
        action === "takedown"
          ? t["admx.takedown"]
          : action === "delete"
            ? t["admx.modDelete"]
            : t["admx.restore"];
      const statusLabel =
        action === "takedown"
          ? t["admx.takenDown"]
          : action === "delete"
            ? humanizeKey("deleted", lang)
            : t["admx.live"];
      setNotice(
        result.changed
          ? t["admx.modActionDoneStatus"]
              .replace("{action}", actionLabel)
              .replace("{title}", title)
              .replace("{status}", statusLabel)
          : t["admx.modActionNoChange"]
              .replace("{title}", title)
              .replace("{status}", statusLabel),
      );
      if (action !== "restore") setReason("");
      await load(type, query);
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div>
      <AdminToolbar>
      {(notice || actionError) && (
        <div className="w-full">
          {notice && <SuccessBox message={notice} />}
          {actionError && <ErrorBox message={actionError} />}
        </div>
      )}
      <form
        className="flex w-full flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(type, query);
        }}
      >
        <select
          value={type}
          onChange={(e) => setType(e.target.value as ModerationType)}
          aria-label={t["admx.navModeration"]}
          className={`${inputClass} w-auto shrink-0`}
        >
          {MODERATION_TYPES.map((value) => (
            <option key={value} value={value}>
              {typeLabel(value)}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t["admx.modSearchPlaceholder"]}
          aria-label={t["admx.modSearchPlaceholder"]}
          className={`${inputClass} min-w-[200px] flex-1`}
        />
        <button
          type="submit"
          disabled={loading}
          aria-busy={loading || undefined}
          className={`${primaryButtonClass} shrink-0`}
        >
          {loading ? t["admx.modLoading"] : t.adminSearch}
        </button>
      </form>

      <div className="w-full max-w-2xl">
        <label className={labelClass} htmlFor="mod-reason">
          {t["admx.modReason"]}
        </label>
        <input
          id="mod-reason"
          ref={reasonRef}
          className={inputClass}
          value={reason}
          maxLength={500}
          aria-invalid={actionError === t["admx.modReasonRequired"] || undefined}
          onChange={(e) => setReason(e.target.value)}
        />
        <p className="aks-meta mt-1.5">
          {t["admx.modReasonHint"]}
        </p>
      </div>
      </AdminToolbar>

      {error !== null && items === null ? (
        <AdminSectionError error={error} onRetry={() => void load(type, query)} />
      ) : items === null ? (
        <AdminLoadingRows />
      ) : items.length === 0 ? (
        <AdminEmptyNote text={t["admx.modEmpty"]} />
      ) : (
        <>
          {error !== null && (
            <AdminSectionError error={error} onRetry={() => void load(type, query)} />
          )}
          <AdminTableWrap className="mt-4 min-w-0">
            <table className="aks-table aks-admin-table">
              <thead>
                <tr>
                  <th scope="col">{t["admx.moderationTitle"]}</th>
                  <th scope="col">{t.admStatusLabel}</th>
                  <th scope="col" className="text-right">
                    <span className="sr-only">{t["admx.takedown"]}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
            {items.slice(0, moderationPages.visible).map((item) => {
              const takenDown = isTakenDown(item);
              const deleted = isDeleted(item);
              const busy = busyKey?.startsWith(`${item.type}-${item.id}-`) ?? false;
              return (
                <tr key={`${item.type}-${item.id}`}>
                  <td className="min-w-0">
                    <span className="flex items-start gap-3">
                      {(item.type === "novel" ||
                        item.type === "cover" ||
                        item.type === "chapter") && (
                        <NovelCover
                          title={item.title || item.id}
                          author={item.ownerName}
                          coverUrl={item.coverUrl || null}
                          coverTone=""
                          compact
                          className="aspect-[3/4] w-10 shrink-0"
                        />
                      )}
                      <span className="min-w-0">
                      <strong className="font-semibold text-ink dark:text-white">
                        {item.title || item.id}
                      </strong>
                    <span className="aks-meta mt-0.5 block">
                      {[
                        item.ownerName
                          ? t["admx.modOwner"].replace("{name}", item.ownerName)
                          : "",
                        item.detail,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span
                      className="mt-0.5 block max-w-[18rem] truncate font-mono text-xs text-ink/45 dark:text-white/45"
                      title={item.id}
                    >
                      {item.id}
                    </span>
                      </span>
                    </span>
                  </td>
                  <td className="align-middle" data-label={t.admStatusLabel}>
                      <AdminBadge
                        label={
                          deleted
                            ? humanizeKey(item.status, lang)
                            : takenDown
                              ? t["admx.takenDown"]
                              : item.status ? humanizeKey(item.status, lang) : t["admx.live"]
                        }
                        tone={deleted ? "red" : takenDown ? "muted" : "green"}
                      />
                  </td>
                  <td
                    className="text-right align-middle"
                    data-label={t["admx.userActions"]}
                  >
                  <span className="inline-flex flex-wrap justify-end gap-1">
                    {(item.novelSlug ||
                      (item.type === "novel" && item.id)) && (
                      <Link
                        href={moderationInspectHref(
                          item.novelSlug || item.id,
                        )}
                        className={smallSecondary}
                      >
                        {t["admx.modInspect"]}
                      </Link>
                    )}
                    {takenDown || deleted ? (
                      <button
                        type="button"
                        disabled={busy}
                        className={smallSecondary}
                        onClick={() => void onAction(item, "restore")}
                      >
                        {busy ? t.submitting : t["admx.restore"]}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        className={smallDanger}
                        onClick={() => void onAction(item, "takedown")}
                      >
                        {busy ? t.submitting : t["admx.takedown"]}
                      </button>
                    )}
                    {!deleted && (
                      <button
                        type="button"
                        disabled={busy}
                        className={smallDanger}
                        onClick={() => void onAction(item, "delete")}
                      >
                        {t["admx.modDelete"]}
                      </button>
                    )}
                  </span>
                  </td>
                </tr>
              );
            })}
              </tbody>
            </table>
            <AdminShowMore total={items.length} visible={moderationPages.visible} onShowMore={moderationPages.showMore} />
          </AdminTableWrap>
        </>
      )}

    </div>
  );
}

// ---------------------------------------------------------------------------
// Anti-abuse review queue (admin + super admin)
// ---------------------------------------------------------------------------

/** One flag's device/network signals, bounded (a farmed account
 * can carry very many) with an explicit show-more. */
function AbuseSignalList({ signals }: { signals: AbuseSignal[] }) {
  const { t, lang } = useI18n();
  const pages = useVisibleCount(5);
  if (signals.length === 0) return null;
  return (
    <div className="mt-3">
      <h3 className="aks-stat-label">{t["admx.abuseSignals"]}</h3>
      <ul className="mt-1.5 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
        {signals.slice(0, pages.visible).map((signal, index) => (
          <li
            key={`${signal.type}-${index}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-sm"
          >
            <span className="font-semibold text-ink dark:text-white">
              {`${signalTypeLabel(signal.type, lang)} `}
            </span>
            <span className="aks-meta break-all">
              {[
                signal.rawValue,
                // Hash-only signal: say so instead of a blank gap
                // staff might read as "no device".
                !signal.rawValue && !signal.device
                  ? lang === "en"
                    ? "hash only, raw value not stored"
                    : "hanya hash, nilai mentah tidak tersimpan"
                  : "",
                [signal.device, signal.browser].filter(Boolean).join(" · "),
                signal.sharedUsers > 0
                  ? t["admx.abuseSharedUsers"].replace(
                      "{count}",
                      formatCount(signal.sharedUsers, lang),
                    )
                  : "",
                signal.country
                  ? t["admx.abuseCountry"].replace(
                      "{country}",
                      signal.country,
                    )
                  : "",
                signal.lastSeen
                  ? t["admx.abuseLastSeen"].replace(
                      "{date}",
                      formatAdminDate(signal.lastSeen, lang),
                    )
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {signal.vpnSuspected && (
              <AdminBadge label={t["admx.abuseVpn"]} tone="red" />
            )}
            {signal.adblockSuspected && (
              <AdminBadge label={t["admx.abuseAdblock"]} tone="ice" />
            )}
          </li>
        ))}
      </ul>
      <AdminShowMore
        total={signals.length}
        visible={pages.visible}
        onShowMore={pages.showMore}
      />
    </div>
  );
}

function abuseActionLabel(t: ReturnType<typeof useI18n>["t"], lang: "id" | "en", action: AbuseAction) {
  switch (action) {
    case "reviewed":
      return t.admFlagReviewed;
    case "dismiss":
      return t["admx.abuseDismiss"];
    case "warn":
      return t["admx.abuseWarn"];
    case "confirm_hold":
      return t["admx.abuseHold"];
    case "release_hold":
      return t["admx.abuseReleaseHold"];
    case "throttle":
      return t["admx.abuseThrottle"];
    case "ban_permanent":
      return t["admx.abuseBan"];
    default:
      return humanizeKey(action, lang);
  }
};

function abuseResultStatusLabel(
t: ReturnType<typeof useI18n>["t"],
statusLabel: (value: string) => string,
action: AbuseAction,
resultStatus: string,
) {
  // DB status alone misleads (ban and hold both land on
  // "confirmed"); name the effect the staff member chose.
  if (action === "ban_permanent") return t["admx.abuseStatusBanned"];
  if (action === "throttle") return t["admx.abuseStatusThrottled"];
  if (action === "confirm_hold") return t["admx.abuseStatusConfirmed"];
  return statusLabel(resultStatus);
};

export function AntiAbuseSection() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [status, setStatus] = useState("open");
  const [flags, setFlags] = useState<AbuseFlag[] | null>(null);
  const flagPages = useVisibleCount(15);
  // Reason lives per flag, right above its action buttons: the
  // old single toolbar input sat far from the buttons, so staff
  // clicked an action, validation failed off-screen, and the
  // console looked dead (Maulana, 2026-12-16).
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [flagErrors, setFlagErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);
  // Phone accordion: one flag's evidence/signals/actions open at
  // a time, all collapsed by default — evidence-first, so Ban is
  // unreachable until the proof is on screen. Desktop keeps the
  // detail (and actions after it) visible as before.
  const [expandedFlagId, setExpandedFlagId] = useState<string | null>(null);

  const load = useCallback(async (statusFilter: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const loaded = await adminAbuseQueue(statusFilter);
      if (seq !== requestSeq.current) return;
      setFlags(loaded);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(status);
  }, [load, status]);

  const riskTone = (score: number): "red" | "ice" | "green" =>
    score >= 80 ? "red" : score >= 50 ? "ice" : "green";

  const statusLabel = (value: string) => {
    switch (value.toLowerCase()) {
      case "open":
        return t["admx.queueStatusOpen"];
      case "reviewed":
        return t["admx.abuseStatusReviewed"];
      case "dismissed":
        return t["admx.abuseStatusDismissed"];
      case "confirmed":
      case "confirm_hold":
      case "held":
        return t["admx.abuseStatusConfirmed"];
      case "banned":
        return t["admx.abuseStatusBanned"];
      case "throttled":
      case "throttle":
        return t["admx.abuseStatusThrottled"];
      default:
        return humanizeKey(value, lang);
    }
  };


  async function onScan() {
    setScanning(true);
    setActionError(null);
    setNotice(null);
    try {
      const scan = await adminAbuseScan();
      setNotice(
        scan.skippedLocked
          ? t["admx.abuseScanSkipped"]
          : t["admx.abuseScanDone"].replace(
              "{count}",
              formatCount(scan.flagsCreated, lang),
            ),
      );
      if (scan.flagsCreated > 0 && status !== "open" && status !== "all") {
        // New flags are open; jump to that queue so they are visible.
        setStatus("open");
      } else {
        await load(status);
      }
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setScanning(false);
    }
  }


  function applyResult(flag: AbuseFlag, action: AbuseAction, resultStatus: string) {
    const name = flagDisplayName(flag.displayName, flag.email, lang);
    if (resultStatus) {
      setFlags((current) =>
        current?.map((item) =>
          item.id === flag.id ? { ...item, status: resultStatus } : item,
        ) ?? current,
      );
    }
    setNotice(
      t["admx.abuseActionDoneStatus"]
        .replace("{action}", abuseActionLabel(t, lang, action))
        .replace("{name}", name)
        .replace("{status}", abuseResultStatusLabel(t, statusLabel, action, resultStatus)),
    );
  }

  async function onAction(flag: AbuseFlag, action: AbuseAction) {
    const reason = reasons[flag.id] ?? "";
    if (reason.trim().length < 3) {
      setNotice(null);
      setFlagErrors((current) => ({
        ...current,
        [flag.id]: t["admx.abuseReasonRequired"],
      }));
      const input = document.getElementById(`abuse-reason-${flag.id}`);
      input?.focus();
      input?.scrollIntoView({ block: "center" });
      return;
    }
    const name = flagDisplayName(flag.displayName, flag.email, lang);
    const confirmText =
      action === "dismiss"
        ? t["admx.abuseConfirmDismiss"]
        : action === "warn"
          ? t["admx.abuseConfirmWarn"]
          : action === "confirm_hold"
            ? t["admx.abuseConfirmHold"]
            : action === "release_hold"
              ? t["admx.abuseConfirmReleaseHold"]
              : action === "throttle"
                ? t["admx.abuseConfirmThrottle"]
                : t["admx.abuseConfirmBan"];
    if (
      !(await confirm(confirmText.replace("{name}", name), {
        destructive: action === "ban_permanent",
      }))
    ) {
      return;
    }
    setBusyKey(`${flag.id}-${action}`);
    setActionError(null);
    setNotice(null);
    setFlagErrors((current) => ({ ...current, [flag.id]: "" }));
    try {
      const result = await adminAbuseFlagAction(flag.id, action, reason);
      setReasons((current) => ({ ...current, [flag.id]: "" }));
      applyResult(flag, action, result.status);
      await load(status);
    } catch (err) {
      setFlagErrors((current) => ({
        ...current,
        [flag.id]: adminErrorMessage(t, err),
      }));
    } finally {
      setBusyKey(null);
    }
  }

  async function onReviewed(flag: AbuseFlag) {
    // One click, no confirm and no reason: marking reviewed is
    // queue hygiene, not a punishment (backend action "reviewed").
    setBusyKey(`${flag.id}-reviewed`);
    setActionError(null);
    setNotice(null);
    setFlagErrors((current) => ({ ...current, [flag.id]: "" }));
    try {
      const result = await adminAbuseFlagAction(flag.id, "reviewed", "");
      applyResult(flag, "reviewed", result.status || "reviewed");
      await load(status);
    } catch (err) {
      setFlagErrors((current) => ({
        ...current,
        [flag.id]: adminErrorMessage(t, err),
      }));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div>
      <p
        role="note"
        className="mt-2 border-l-2 border-ice bg-ice-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
      >
        {t["admx.abuseNote"]}
      </p>

      <AdminToolbar>
      {(notice || actionError) && (
        <div className="w-full">
          {notice && <SuccessBox message={notice} />}
          {actionError && <ErrorBox message={actionError} />}
        </div>
      )}
      <div className="flex w-full max-w-3xl flex-wrap items-end gap-3">
        <div>
          <label className={labelClass} htmlFor="abuse-status">
            {t.admStatusLabel}
          </label>
          <select
            id="abuse-status"
            className={inputClass}
            value={status}
            aria-busy={loading || undefined}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="open">{t["admx.abuseQueueOpen"]}</option>
            <option value="reviewed">{t["admx.abuseQueueReviewed"]}</option>
            <option value="dismissed">{t["admx.abuseQueueDismissed"]}</option>
            <option value="confirmed">{t["admx.abuseQueueConfirmed"]}</option>
            <option value="all">{t["admx.abuseQueueAll"]}</option>
          </select>
        </div>
        <button
          type="button"
          disabled={scanning}
          aria-busy={scanning || undefined}
          onClick={() => void onScan()}
          className={primaryButtonClass}
        >
          {scanning ? t.submitting : t["admx.abuseScan"]}
        </button>
        {loading && (
          <span className="aks-meta pb-2" role="status">
            {t["admx.abuseLoading"]}
          </span>
        )}
      </div>
      </AdminToolbar>

      {error !== null && flags === null ? (
        <AdminSectionError error={error} onRetry={() => void load(status)} />
      ) : flags === null ? (
        <AdminLoadingRows />
      ) : flags.length === 0 ? (
        <AdminEmptyNote text={t["admx.abuseEmpty"]} />
      ) : (
        <>
          {error !== null && (
            <AdminSectionError error={error} onRetry={() => void load(status)} />
          )}
          <div className="mt-4 border-b border-ink/10 dark:border-white/10">
            {flags.slice(0, flagPages.visible).map((flag) => {
              const busy = busyKey?.startsWith(`${flag.id}-`) ?? false;
              const flagStatus = flag.status.toLowerCase();
              const isOpen =
                flagStatus === "open" || flagStatus === "reviewed" || flag.status === "";
              const isConfirmed = flagStatus === "confirmed";
              const name = flagDisplayName(flag.displayName, flag.email, lang);
              const summary = explainAbuseFlag(
                flag.reason,
                flag.evidence,
                flag.riskScore,
                lang,
              );
              const expanded = expandedFlagId === flag.id;
              // Phone: actions form a full-width 2-column wrap so
              // every button stays inside the 390px viewport (the
              // old shrink-0 row pushed "Batasi 24 jam"/"Banned"
              // off-screen). Desktop keeps the inline row.
              const actionClass = `${smallGhost} min-w-0 flex-1 basis-[calc(50%-0.1875rem)] sm:flex-none sm:basis-auto`;
              const dangerClass = `${smallDanger} min-w-0 flex-1 basis-[calc(50%-0.1875rem)] sm:flex-none sm:basis-auto`;
              return (
                <section
                  key={flag.id}
                  className="border-t border-ink/10 py-4 dark:border-white/10 sm:py-5"
                  aria-label={name}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <strong className="aks-h3 break-words">{name}</strong>
                        <AdminBadge
                          label={t["admx.abuseRisk"].replace(
                            "{score}",
                            formatCount(flag.riskScore, lang),
                          )}
                          tone={riskTone(flag.riskScore)}
                        />
                        {flag.status && (
                          <AdminBadge
                            label={statusLabel(flag.status)}
                            tone={isOpen ? "ice" : "muted"}
                          />
                        )}
                      </span>
                      <span className="aks-meta mt-0.5 block max-w-xl break-all">
                        {[
                          flag.email && flag.email !== name ? flag.email : "",
                          flag.createdAt
                            ? formatAdminDate(flag.createdAt, lang)
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span className="mt-1.5 line-clamp-2 block text-sm leading-6 text-ink/85 dark:text-white/85 sm:hidden">
                        <strong className="font-semibold">{`${summary.label} `}</strong>
                        {summary.lines[0] ?? ""}
                      </span>
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setExpandedFlagId(expanded ? null : flag.id)
                    }
                    className="aks-btn-ghost aks-btn-sm mt-2 w-full justify-between sm:hidden"
                  >
                    <span>
                      {expanded
                        ? lang === "en"
                          ? "Hide evidence & signals"
                          : "Sembunyikan bukti & sinyal"
                        : lang === "en"
                          ? "Show evidence & signals"
                          : "Lihat bukti & sinyal"}
                    </span>
                    <span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
                  </button>

                  <div className={expanded ? "block" : "hidden sm:block"}>
                    <div className="mt-3">
                      <AbuseFlagExplain
                        reason={flag.reason}
                        evidence={flag.evidence}
                        riskScore={flag.riskScore}
                        relatedAccounts={flag.relatedAccounts}
                        deviceDetail={flag.deviceDetail}
                      />
                    </div>
                    <AbuseSignalList signals={flag.signals} />
                    {flag.userId && (
                      <p className="aks-meta mt-3 break-all">
                        {`${lang === "en" ? "User ID" : "ID pengguna"}: ${flag.userId}`}
                      </p>
                    )}
                    {/* Evidence first (audit HP): actions render
                        only after the evidence/signals above, and
                        on phones only once the flag is expanded —
                        Ban never precedes the proof. */}
                    {(isOpen || isConfirmed) && (
                      <>
                      <div className="mt-4 max-w-2xl">
                        <label
                          className={labelClass}
                          htmlFor={`abuse-reason-${flag.id}`}
                        >
                          {t["admx.abuseReason"]}
                        </label>
                        <input
                          id={`abuse-reason-${flag.id}`}
                          className={inputClass}
                          value={reasons[flag.id] ?? ""}
                          maxLength={500}
                          aria-invalid={flagErrors[flag.id] ? true : undefined}
                          aria-describedby={`abuse-reason-hint-${flag.id}`}
                          onChange={(e) =>
                            setReasons((current) => ({
                              ...current,
                              [flag.id]: e.target.value,
                            }))
                          }
                        />
                        <p
                          id={`abuse-reason-hint-${flag.id}`}
                          className="aks-meta mt-1.5"
                        >
                          {t["admx.abuseReasonHint"]}
                        </p>
                        {flagErrors[flag.id] && (
                          <div className="mt-2">
                            <ErrorBox message={flagErrors[flag.id]} />
                          </div>
                        )}
                      </div>
                      <span className="mt-4 flex w-full flex-wrap gap-1.5">
                        {isConfirmed ? (
                          <button
                            type="button"
                            disabled={busy}
                            className={actionClass}
                            onClick={() => void onAction(flag, "release_hold")}
                          >
                            {busyKey === `${flag.id}-release_hold` ? t.submitting : t["admx.abuseReleaseHold"]}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              className={actionClass}
                              onClick={() => void onReviewed(flag)}
                            >
                              {busyKey === `${flag.id}-reviewed` ? t.submitting : t.admFlagReviewed}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className={actionClass}
                              onClick={() => void onAction(flag, "dismiss")}
                            >
                              {busyKey === `${flag.id}-dismiss` ? t.submitting : t["admx.abuseDismiss"]}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className={actionClass}
                              onClick={() => void onAction(flag, "warn")}
                            >
                              {busyKey === `${flag.id}-warn` ? t.submitting : t["admx.abuseWarn"]}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className={actionClass}
                              onClick={() => void onAction(flag, "confirm_hold")}
                            >
                              {busyKey === `${flag.id}-confirm_hold` ? t.submitting : t["admx.abuseHold"]}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className={actionClass}
                              onClick={() => void onAction(flag, "throttle")}
                            >
                              {busyKey === `${flag.id}-throttle` ? t.submitting : t["admx.abuseThrottle"]}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className={dangerClass}
                              onClick={() => void onAction(flag, "ban_permanent")}
                            >
                              {busyKey === `${flag.id}-ban_permanent` ? t.submitting : t["admx.abuseBan"]}
                            </button>
                          </>
                        )}
                      </span>
                      </>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
          <AdminShowMore total={flags.length} visible={flagPages.visible} onShowMore={flagPages.showMore} />
        </>
      )}
    </div>
  );
}
