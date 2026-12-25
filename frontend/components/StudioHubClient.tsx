"use client";

// Studio hub (/studio, studio.<domain>/ ) + Writer studio
// (/studio/writer, studio.<domain>/writer). AKSPEN RUSA keeps
// only Studio Penulis (Rizieq, 2026-12-25: "role creator
// lainnya juga gada"): the gateway is greeting + month
// earnings, the Penulis door, Buku yang terbit, and the
// earnings chart. No Editor/Translator/Ilustrator/Voice Over
// cards, no Pekerjaan/marketplace, no worker contracts, no
// incoming creator offers. Old ?section=writer links redirect
// to Studio Penulis; other role sections stay on the gateway.

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, useI18n } from "@/lib/i18n";
import type { ImportedChapter } from "@/lib/manuscriptImport";
import {
  createChapter,
  fetchMyCapabilities,
  fetchMyNovels,
  fetchStudioChapters,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import { useStudioHost } from "@/components/useStudioHost";
import { novelTotals, topNovels } from "@/lib/studioSummary";
import { useHub2Text } from "./StudioQueue";
import { activeHubSections } from "./StudioQueueLogic";
import { ImportManuscriptModal } from "./ImportManuscriptModal";
import { ErrorBox, LoginPrompt, filterSelectClass } from "./MarketplaceUi";
import { PendingLink } from "./PendingLink";
import { useStudio2Text } from "./StudioEmptyState";
import { WriterStudio } from "./WriterStudio";
import {
  legacyFanshubChatUrl,
  resolveContinueChapter,
  resolveWriterLocation,
  writerLocationUrl,
  type WriterLocation,
} from "@/lib/writerStudio";
import { hubLegacyRedirect } from "@/lib/studioShell";
import {
  studioActivationHref,
  type StudioGateRole,
} from "@/lib/studioGate";
import {
  LoadingCards,
  StudioHeader,
  studioPageClass,
} from "./StudioUi";

interface HubRole {
  section: "writer";
  title: string;
  description: string;
  activateHint: string;
  active: boolean;
  studioHref: string;
  openLabel: string;
}

// Masuk Studio card icons — same flat stroke language as AppShell
// nav icons (24 viewBox, 1.75 stroke, currentColor). Only the
// Penulis door remains, plus gateway chrome (studio/earnings).
function HubRoleIcon({
  section,
  className = "h-12 w-12 shrink-0 sm:h-16 sm:w-16 lg:h-11 lg:w-11 xl:h-14 xl:w-14",
}: {
  section: "writer" | "studio" | "earnings" | "withdraw";
  className?: string;
}) {
  const paths: Record<
    "writer" | "studio" | "earnings" | "withdraw",
    ReactNode
  > = {
    studio: <path d="M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6" />,
    earnings: <path d="M3 3v18h18M8 17V9M13 17V5M18 17v-7" />,
    withdraw: (
      <>
        <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
        <path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z" />
        <circle cx="16.5" cy="14" r="1" fill="currentColor" stroke="none" />
      </>
    ),
    writer: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />,
  };
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {paths[section]}
    </svg>
  );
}

interface NovelChapters {
  novel: StudioNovel;
  chapters: StudioChapterMeta[];
}

/** Last-edited novel/chapter for THIS account (editor writes
 *  novelovia:lastWrite:<userId>; the old unscoped key is ignored so
 *  another account on this device is never routed into it). Used
 *  only for the explicit "continue writing" action. */
function readLastWrite(userId: string | undefined): {
  slug: string | null;
  chapter: string | null;
} {
  if (!userId) return { slug: null, chapter: null };
  try {
    const raw = localStorage.getItem(`novelovia:lastWrite:${userId}`);
    if (!raw) return { slug: null, chapter: null };
    const parsed = JSON.parse(raw) as { slug?: string; chapter?: string };
    return {
      slug: parsed.slug ?? null,
      chapter: parsed.chapter ?? null,
    };
  } catch {
    return { slug: null, chapter: null };
  }
}

/** Writer tab/part from the URL; legacy ?section=/?view= links
 *  map onto Beranda|Karya|Statistik (Maulana, 2026-12-17). */
function writerLocationFromUrl(): WriterLocation {
  const query = new URLSearchParams(window.location.search);
  return resolveWriterLocation(
    query.get("tab"),
    query.get("part"),
    query.get("section"),
    query.get("view"),
  );
}

export function StudioHubClient({
  mode = "hub",
}: {
  mode?: "hub" | "writer";
}) {
  const isWriterStudio = mode === "writer";
  const { t, lang } = useI18n();
  const s2 = useStudio2Text();
  const h2 = useHub2Text();
  const { user, loading: authLoading } = useAuth();
  const { href: creatorHrefForHost } = useStudioHost();
  const router = useRouter();
  const [writerLoc, setWriterLoc] = useState<WriterLocation>({
    tab: "home",
    part: null,
  });
  const [novels, setNovels] = useState<StudioNovel[] | null>(null);
  const [novelChapters, setNovelChapters] = useState<NovelChapters[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importSlug, setImportSlug] = useState<string>("");
  const [importBusy, setImportBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Sidebar gerbang accordion sama kayak Studio peran
  // (Rizieq, 2026-12-23): klik di luar -> ikon only,
  // klik salah satu ikon -> kebuka lagi.
  const [hubSidebarOpen, setHubSidebarOpen] = useState(true);
  const hubSidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!hubSidebarOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (window.innerWidth < 1024) return;
      if (
        hubSidebarRef.current &&
        !hubSidebarRef.current.contains(event.target as Node)
      ) {
        setHubSidebarOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [hubSidebarOpen]);
  const [needsLogin, setNeedsLogin] = useState(false);
  // Capability status, fetched by the hub itself:
  // the stored user object right after login carries no roles yet,
  // so trusting it alone marked active profiles "Belum aktif".
  const [capabilities, setCapabilities] = useState<string[]>([]);
  // Until capabilities land, "no active role" is not proven yet —
  // the gateway explanation must not flash for a real creator.
  const [capabilitiesLoaded, setCapabilitiesLoaded] = useState(false);
  // ?gate=<role> from the AppShell role gate: which studio the
  // account was turned away from, explained at the gateway.
  const [gateRole, setGateRole] = useState<StudioGateRole | null>(null);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("gate");
    // Only Studio Penulis exists in AKSPEN; a stale ?gate=<role>
    // for a removed studio explains nothing here.
    setGateRole(raw === "writer" ? raw : null);
  }, []);
  const [reloadKey, setReloadKey] = useState(0);
  const navigateWriter = useCallback((loc: WriterLocation) => {
    setWriterLoc(loc);
    window.history.pushState(null, "", creatorHrefForHost(writerLocationUrl(loc)));
    if (!loc.part) window.scrollTo({ top: 0, behavior: "auto" });
  }, [creatorHrefForHost]);

  // Initial routing: Hub redirects legacy role sections to that
  // role's studio; writer studio reads its section from the URL.
  // Back/forward support via popstate in both modes.
  useEffect(() => {
    const apply = () => {
      const query = new URLSearchParams(window.location.search);
      if (!isWriterStudio) {
        const redirect = hubLegacyRedirect(
          query.get("section"),
          query.get("view"),
        );
        if (redirect) {
          router.replace(creatorHrefForHost(redirect));
          return;
        }
        return;
      }
      const fanshubUrl = legacyFanshubChatUrl(
        query.get("part"),
        query.get("section"),
        query.get("view"),
      );
      if (fanshubUrl) {
        router.replace(creatorHrefForHost(fanshubUrl));
        return;
      }
      setWriterLoc(writerLocationFromUrl());
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, [isWriterStudio, router, creatorHrefForHost]);

  // Keyed by user id, not the user object: a /me roles refresh for
  // the same account must not refetch the whole hub.
  const userId = user?.id ?? null;
  const loadDashboard = useCallback(async () => {
    try {
      const mine = await fetchMyNovels();
      const recent = [...mine].sort((a, b) =>
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      );
      if (recent.length > 0) {
        setImportSlug((prev) => prev || recent[0].slug);
      }
      // Continue-writing target chapters (drafts included) in
      // BOTH modes: the gate used to skip this fetch and claim
      // "Bab baru" for novels with draft chapters (audit
      // 2026-12-24). One request for the target novel only —
      // last-written when it is still ours, else most recent.
      const last = readLastWrite(userId ?? undefined);
      const target =
        mine.find((novel) => novel.slug === last.slug) ?? recent[0] ?? null;
      let chapters: StudioChapterMeta[] = [];
      if (target) {
        try {
          chapters = await fetchStudioChapters(target.slug);
        } catch {
          // Resolver falls back to marker/latest published and
          // never claims "Bab baru" while chapters exist.
          chapters = [];
        }
      }
      setNovels(mine);
      setNovelChapters(target ? [{ novel: target, chapters }] : []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
      setNovels([]);
    }
  }, [userId, reloadKey]);

  useEffect(() => {
    if (userId) void loadDashboard();
  }, [userId, loadDashboard]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchMyCapabilities()
      .then((caps) => {
        if (!cancelled) setCapabilities(caps.map((c) => c.capability));
      })
      .catch(() => {
        // Roles from /me still apply; never blank the hub for this.
      })
      .finally(() => {
        if (!cancelled) setCapabilitiesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, reloadKey]);

  const continueTarget = useMemo(() => {
    if (!novels || novels.length === 0) return null;
    const last = readLastWrite(user?.id);
    const novel =
      novels.find((n) => n.slug === last.slug) ??
      [...novels].sort((a, b) =>
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      )[0];
    const chapters =
      novelChapters.find((entry) => entry.novel.slug === novel.slug)
        ?.chapters ?? [];
    // Same resolver at the gate and in Studio Penulis: marker
    // chapter when it still exists, else highest chapter
    // (drafts included), "new" only for a chapter-less novel,
    // null when chapters exist but numbers are unknown.
    const chapter = resolveContinueChapter({
      lastChapter: last.slug === novel.slug ? last.chapter : null,
      chapterNumbers: chapters.map((c) => c.number),
      latestChapterNumber: novel.latestChapterNumber,
      totalChapters: novel.publishedChapters + novel.draftChapters,
    });
    const meta =
      chapters.find((c) => String(c.number) === chapter) ?? null;
    return { novel, meta, chapter };
  }, [novels, novelChapters, user?.id]);

  const importNovel = novels?.find((n) => n.slug === importSlug) ?? null;

  async function handleImport(
    imported: ImportedChapter[],
    _fileName: string,
  ) {
    if (!importNovel) return;
    setImportBusy(true);
    setNotice(null);
    let created = 0;
    try {
      const existing = await fetchStudioChapters(importNovel.slug);
      let nextNumber =
        existing.length > 0
          ? Math.max(...existing.map((c) => c.number)) + 1
          : 1;
      let skipped = 0;
      let firstCreated: number | null = null;
      for (const chapter of imported) {
        if (!chapter.body.trim()) {
          skipped += 1;
          continue;
        }
        const saved = await createChapter(importNovel.slug, {
          number: nextNumber,
          chapterLabel: chapter.label || "Bab",
          title: chapter.title.trim() || t.wrUntitled,
          body: chapter.body,
          isLocked: false,
          isPublished: false,
        });
        if (firstCreated === null) firstCreated = saved.number;
        nextNumber = saved.number + 1;
        created += 1;
      }
      setImportOpen(false);
      setNotice(
        s2(
          "importDone",
          "{count} bab terimpor ke {novel} sebagai draf.{skipped}",
          "{count} chapters imported into {novel} as drafts.{skipped}",
          {
            count: created,
            novel: importNovel.title,
            skipped:
              skipped > 0
                ? s2(
                    "importSkipped",
                    " {count} bab kosong dilewati.",
                    " {count} empty chapters skipped.",
                    { count: skipped },
                  )
                : "",
          },
        ),
      );
      setReloadKey((k) => k + 1);
      if (firstCreated !== null) {
        router.push(creatorHrefForHost(`/studio/write/${importNovel.slug}/${firstCreated}`));
      }
    } catch (err) {
      // Partial import: chapters before the failure exist. Refresh
      // and report the count so the modal can warn against
      // re-importing (duplicates) instead of guessing.
      if (created > 0) setReloadKey((k) => k + 1);
      throw Object.assign(
        err instanceof Error ? err : new Error("import failed"),
        { createdCount: created },
      );
    } finally {
      setImportBusy(false);
    }
  }

  const pageTitle = isWriterStudio
    ? s2("writerStudioTitle", "Studio Penulis", "Writer Studio")
    : t.studioTitle;
  if (authLoading) {
    return (
      <div className={studioPageClass}>
        <StudioHeader title={pageTitle} />
        <LoadingCards />
      </div>
    );
  }

  if (!user || needsLogin) {
    return (
      <div className={studioPageClass}>
        <StudioHeader title={pageTitle} subtitle={t.studioLoginBody} />
        <LoginPrompt next={isWriterStudio ? "/studio/writer" : "/studio"} title={t.gateStudioTitle} description={t.gateStudioBody} />
      </div>
    );
  }

  const hasNovels = (novels?.length ?? 0) > 0;
  const chaptersPublished = (novels ?? []).reduce(
    (sum, novel) => sum + novel.publishedChapters,
    0,
  );
  // Activity-derived roles from /me UNION capabilities fetched
  // above (same server derivation); writer also counts once a
  // novel exists even if neither list has refreshed yet.
  const roles = user.roles ?? [user.role];
  const activeSections = activeHubSections({
    roles,
    capabilities,
    hasNovels,
  });
  const hubRoles: HubRole[] = [
    {
      section: "writer",
      title: t.studioRoleWriter,
      description: t.studioRoleWriterDesc,
      activateHint: t.hubActivateWriter,
      active: activeSections.writer,
      studioHref: "/studio/writer",
      openLabel: s2("openWriterStudio", "Buka Studio Penulis", "Open Writer Studio"),
    },
  ];
  // --- Ringkasan dashboard blocks (Maulana, 2026-12-15) ---
  // Real data only: author stats and own novels.
  const totals = novelTotals(novels ?? []);
  const top = topNovels(novels ?? [], 5);
  const publishedBooks = (novels ?? []).filter(
    (novel) => novel.publishedChapters > 0,
  );
  const novelPerfBlock = activeSections.writer ? (
    <section aria-label={t.hubDashNovelsTitle} className="mt-10">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 className="aks-h2">{t.hubDashNovelsTitle}</h3>
        <PendingLink
          href="/studio/novels"
          className="aks-link ml-auto text-sm font-semibold"
        >
          {t.studioManageNovelsTitle}
        </PendingLink>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-y aks-divider py-4 min-[480px]:grid-cols-3 xl:grid-cols-5">
        {[
          { label: t.hubDashReaders, value: totals.readers },
          { label: t.hubDashLikes, value: totals.likes },
          { label: t.hubDashChaptersPublished, value: totals.publishedChapters },
          { label: t.hubDashChaptersDraft, value: totals.draftChapters },
        ].map((stat) => (
          <div key={stat.label} className="min-w-0">
            <dt className="aks-stat-label">{stat.label}</dt>
            <dd className="aks-stat-num mt-1 tabular-nums">
              {formatCount(stat.value, lang)}
            </dd>
          </div>
        ))}
      </dl>
      {novels === null ? (
        <LoadingCards count={2} />
      ) : top.length === 0 ? (
        <p className="aks-empty mt-4 py-5">
          <span className="aks-empty-title">{t.hubDashNoNovels}</span>
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="aks-table [&_td:first-child]:pl-0 [&_td:last-child]:pr-5 [&_th:last-child]:pr-5">
            <thead>
              <tr>
                <th className="text-left">{t.hubDashNovelsTitle}</th>
                <th className="text-right">{t.hubDashReaders}</th>
                <th className="hidden text-right min-[480px]:table-cell">{t.hubDashLikes}</th>
                <th className="hidden text-right sm:table-cell">{t.hubDashRating}</th>
                <th className="text-right">{t.chapters}</th>
              </tr>
            </thead>
            <tbody>
              {top.map((novel) => (
                <tr key={novel.id}>
                  <td className="min-w-0">
                    <PendingLink
                      href={`/studio/novels/${novel.slug}`}
                      className="aks-link font-semibold"
                    >
                      {novel.title}
                    </PendingLink>
                  </td>
                  <td className="text-right tabular-nums">{formatCount(novel.readsCount, lang)}</td>
                  <td className="hidden text-right tabular-nums min-[480px]:table-cell">{formatCount(novel.likesCount, lang)}</td>
                  <td className="hidden text-right tabular-nums sm:table-cell">
                    {novel.likeRating !== null
                      ? novel.likeRating.toFixed(1)
                      : t.hubDashNoRating}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatCount(novel.publishedChapters, lang)}
                    {novel.draftChapters > 0
                      ? ` (+${formatCount(novel.draftChapters, lang)})`
                      : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  ) : null;

  // Creator gateway: greeting, month earnings card + Tarik,
  // the Studio Penulis door, Buku yang terbit, earnings chart.
  // Desktop sidebar left; phone cards.
  const penName = user.penName?.trim() || user.displayName;
  // Gate (AKSPEN): Halo, penghasilan bulan ini, Masuk Studio
  // Penulis, Buku yang terbit, Penghasilan grafik. No worker
  // contracts, no Pekerjaan, no other creator roles.
  const gateSections: ReactNode[] = [];
  if (activeSections.writer) {
    gateSections.push(
    <section
      key="published-books"
      aria-label={s2("hubPublishedBooks", "Buku yang terbit", "Published books")}
      className="min-w-0"
    >
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="aks-h2">
          {s2("hubPublishedBooks", "Buku yang terbit", "Published books")}
        </h2>
        <PendingLink
          href={creatorHrefForHost("/studio/writer?tab=works")}
          className="aks-link ml-auto text-sm font-semibold"
        >
          {s2("hubViewAllBooks", "Lihat semua karya", "View all works")}
        </PendingLink>
      </div>
      {publishedBooks.length === 0 ? (
        <p className="aks-empty mt-3 py-5">
          <span className="aks-empty-title">
            {s2(
              "hubNoPublishedBooks",
              "Belum ada buku yang terbit.",
              "No published books yet.",
            )}
          </span>
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
          {publishedBooks.slice(0, 4).map((novel) => (
            <li key={novel.id}>
              <PendingLink
                href={creatorHrefForHost(`/studio/novels/${novel.slug}`)}
                className="flex min-h-[52px] items-center gap-x-3 py-2.5 pl-1 pr-3 transition hover:bg-ice-soft/40 dark:hover:bg-white/[0.04]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink/90 dark:text-white/90">
                    {novel.title}
                  </span>
                  <span className="aks-meta block truncate">
                    {s2(
                      "hubChaptersPublished",
                      "{count} bab terbit",
                      "{count} published chapters",
                      {
                        count: formatCount(novel.publishedChapters, lang),
                      },
                    )}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-ink/70 dark:text-white/70">
                  {`${formatCount(novel.readsCount, lang)} ${t.hubDashReaders.toLowerCase()}`}
                </span>
              </PendingLink>
            </li>
          ))}
        </ul>
      )}
    </section>
    );
  }

  const activeRoles = hubRoles.filter((role) => role.active);
  // Turned away from a role studio by the AppShell gate: say so
  // here, with the activation path, instead of silently landing
  // on the gateway (audit 2026-12-24).
  const gateRoleInfo = gateRole
    ? hubRoles.find((role) => role.section === gateRole && !role.active)
    : undefined;
  const gateNotice = gateRoleInfo ? (
    <div
      role="status"
      className="mt-6 rounded-2xl border border-ice/30 bg-ice-soft px-4 py-3.5 dark:bg-ice/15 sm:px-5"
    >
      <p className="text-sm font-semibold leading-6 text-ice-deep dark:text-ice-bright">
        {s2(
          "hubGateNotice",
          "Studio {role} terbuka setelah peran {role} aktif di akunmu. {hint}",
          "The {role} Studio opens once the {role} role is active on your account. {hint}",
          { role: gateRoleInfo.title, hint: gateRoleInfo.activateHint },
        )}
      </p>
      <PendingLink
        href={creatorHrefForHost(studioActivationHref(gateRoleInfo.section))}
        className="aks-btn-primary mt-3 min-h-[44px] px-5"
      >
        {s2("hubGateActivate", "Aktifkan Peran {role}", "Activate the {role} Role", {
          role: gateRoleInfo.title,
        })}
      </PendingLink>
    </div>
  ) : null;
  // No creator role yet (reader, or a creator account that has
  // not started): the gateway explains the creator path and how
  // each role activates — no earnings card, Tarik, or dashboard
  // pretending the roles are already theirs.
  const showGatewayExplanation =
    !isWriterStudio && capabilitiesLoaded && activeRoles.length === 0;
  const gatewayExplanation = (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mt-6 sm:mt-8 lg:mt-10">
        <h1 className="aks-page-title break-words">
          {s2("hubGreeting", "Halo, {name}", "Hi, {name}", { name: penName })}
        </h1>
        <h2 className="aks-h2 mt-6">{t.hubCreatorPathTitle}</h2>
        <p className="aks-meta mt-2 max-w-2xl leading-6">
          {t.hubCreatorPathBody}
        </p>
      </header>
      {gateNotice}
      <ul className="mt-8 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
        {hubRoles.map((role) => (
          <li key={role.section}>
            <PendingLink
              href={creatorHrefForHost(studioActivationHref(role.section))}
              aria-label={`${role.title}: ${role.activateHint}`}
              className="flex min-h-[64px] items-center gap-3.5 px-1 py-3.5 transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]"
            >
              <span aria-hidden="true" className="shrink-0 text-ice-deep dark:text-ice-bright">
                <HubRoleIcon section={role.section} className="h-7 w-7 shrink-0" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-ink dark:text-white">
                  {role.title}
                </span>
                <span className="aks-meta mt-0.5 block leading-5">
                  {role.description} {role.activateHint}
                </span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-ink/40 dark:text-white/40">
                ›
              </span>
            </PendingLink>
          </li>
        ))}
      </ul>
    </div>
  );
  const sidebarLinkClass = `flex min-h-[44px] items-center rounded-full py-2 text-sm font-semibold text-ink/70 transition hover:bg-ice-soft/60 hover:text-ink active:scale-[0.99] dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white ${
    hubSidebarOpen ? "gap-3 px-4" : "justify-center px-0"
  }`;
  const summaryContent = (
    <div className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-8">
      {/* Desktop sidebar accordion: only Penghasilan, which the
          cards do not already own — the Penulis door and Tarik
          live in the cards/earnings card, never duplicated here. */}
      <aside
        ref={hubSidebarRef}
        className={`sticky top-24 mt-10 hidden shrink-0 lg:block motion-safe:transition-[width] motion-safe:duration-[380ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] ${
          hubSidebarOpen ? "w-[240px]" : "w-[68px]"
        }`}
      >
        <nav
          aria-label={t.navStudio}
          aria-expanded={hubSidebarOpen}
          className="flex flex-col gap-1 rounded-[28px] border border-ink/10 bg-white/80 p-2.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/80"
        >
          {/* Current page marker, not a dead button (audit
              2026-12-24): expanded it is a plain active label;
              collapsed it is the expand control. */}
          {hubSidebarOpen ? (
            <div
              aria-current="page"
              className="flex min-h-[44px] w-full items-center gap-3 rounded-full bg-ice-soft px-4 py-2 text-left text-sm font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/25 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
            >
              <HubRoleIcon section="studio" className="h-5 w-5 shrink-0" />
              <span className="aks-panel-in min-w-0 truncate">{t.navStudio}</span>
            </div>
          ) : (
            <button
              type="button"
              aria-current="page"
              aria-expanded={false}
              aria-label={t.navStudio}
              title={t.navStudio}
              onClick={() => setHubSidebarOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-center rounded-full bg-ice-soft py-2 text-sm font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/25 transition active:scale-[0.99] dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
            >
              <HubRoleIcon section="studio" className="h-5 w-5 shrink-0" />
            </button>
          )}
        </nav>
      </aside>

      <div className="min-w-0">
        {/* A: greeting */}
        <header className="mt-6 sm:mt-8 lg:mt-10">
          <h1 className="aks-page-title break-words">
            {s2("hubGreeting", "Halo, {name}", "Hi, {name}", { name: penName })}
          </h1>
          <p className="aks-meta mt-2">
            {s2(
              "hubGreetingSub",
              "Mau lanjut berkarya apa hari ini?",
              "What would you like to work on today?",
            )}
          </p>
        </header>
        {gateNotice}

        {/* Masuk Studio: the Penulis door only. */}
        <section aria-label={t.studioRolesTitle} className="mt-12">
          <h2 className="aks-h2">{t.studioRolesTitle}</h2>
          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
            {activeRoles.map((role) => {
              const stat = `${s2("hubWorksCount", "{count} karya", "{count} works", {
                count: formatCount(novels?.length ?? 0, lang),
              })} · ${s2("hubChaptersPublished", "{count} bab terbit", "{count} published chapters", {
                count: formatCount(chaptersPublished, lang),
              })}`;
              return (
                <li key={role.section} className="min-w-0">
                  <PendingLink
                    href={creatorHrefForHost(role.studioHref)}
                    aria-label={role.openLabel}
                    className="aks-card relative flex aspect-[16/10] min-w-0 flex-col items-center justify-center gap-2 border-2 border-ice-calm px-4 py-4 text-center transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:border-ice dark:hover:bg-white/[0.04]"
                  >
                    <span aria-hidden="true" className="text-ice-deep dark:text-ice-bright">
                      <HubRoleIcon
                        section={role.section}
                        className="h-8 w-8 shrink-0"
                      />
                    </span>
                    <span className="w-full min-w-0">
                      <span className="aks-h3 block truncate leading-tight">
                        {role.title}
                      </span>
                      {stat && (
                        <span className="aks-meta mt-1 block truncate">{stat}</span>
                      )}
                    </span>
                  </PendingLink>
                </li>
              );
            })}
          </ul>
        </section>

        {gateSections.length > 0 && (
          <div className="mt-14 grid items-start gap-x-12 gap-y-12 xl:grid-cols-2">
            {gateSections}
          </div>
        )}

      </div>
    </div>
  );

  const importModal = hasNovels ? (
    <>
      {importOpen && (novels?.length ?? 0) > 1 && (
        <div className="fixed inset-x-0 top-3 z-[90] mx-auto w-fit max-w-[92vw] rounded-lg bg-white px-4 py-2 shadow-card ring-1 ring-ink/10 dark:bg-graphite-surface dark:ring-white/15">
          <label className="aks-h3 flex items-center gap-2">
            {s2("importInto", "Impor ke novel", "Import into novel")}
            <select
              value={importSlug}
              onChange={(e) => setImportSlug(e.target.value)}
              className={`${filterSelectClass} !mt-0 !w-auto max-w-[220px] truncate text-sm`}
            >
              {(novels ?? []).map((novel) => (
                <option key={novel.id} value={novel.slug}>
                  {novel.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <ImportManuscriptModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onConfirmImport={handleImport}
        novelTitle={importNovel?.title}
        busy={importBusy}
      />
    </>
  ) : null;

  if (isWriterStudio) {
    return (
      <>
        {notice && (
          <p
            role="status"
            className="aks-fade-in mx-auto mt-4 w-full max-w-[880px] rounded-full border border-ice/40 bg-ice-soft px-4 py-2.5 text-center text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright lg:max-w-[1200px]"
          >
            {notice}
          </p>
        )}
        {novels === null ? (
          <div className={studioPageClass}>
            <LoadingCards />
          </div>
        ) : (
          <WriterStudio
            title={pageTitle}
            novels={novels}
            continueHref={
              continueTarget && continueTarget.chapter !== null
                ? `/studio/write/${continueTarget.novel.slug}/${continueTarget.chapter}`
                : null
            }
            location={writerLoc}
            onNavigate={navigateWriter}
            onNovelsChanged={() => setReloadKey((k) => k + 1)}
            onImport={() => setImportOpen(true)}
            blocks={{
              performance: novelPerfBlock ?? (
                <p className="aks-empty mt-8">
                  <span className="aks-empty-title">{t.hubDashNoNovels}</span>
                </p>
              ),
            }}
          />
        )}
        {importModal}
      </>
    );
  }

  // Hub: creator gateway (greeting, role doors, attention,
  // earnings chart) — Rizieq, 2026-12-19. Without any active
  // creator role it is the explanation gateway instead (audit
  // 2026-12-24); while capabilities are still loading and no
  // role is proven yet, hold the loading state rather than
  // flashing the explanation at a real creator.
  return (
    <div className={studioPageClass}>
      {novels === null || (!capabilitiesLoaded && activeRoles.length === 0) ? (
        <>
          <StudioHeader title={pageTitle} />
          <div className="mt-6">
            <LoadingCards />
          </div>
        </>
      ) : showGatewayExplanation ? (
        gatewayExplanation
      ) : (
        summaryContent
      )}
    </div>
  );
}
