"use client";

// Studio Editor + Studio Translator: my worker-side contracts from
// /me/contracts. Editors edit chapter title/body in-place (PATCH);
// translators track milestones/escrow and deliver via the contract page.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  fetchContract,
  fetchMyContracts,
  type Contract,
} from "@/lib/marketplace";
import {
  fetchStudioChapter,
  fetchStudioChapters,
  patchChapter,
  type StudioChapterMeta,
} from "@/lib/studio";
import {
  ErrorBox,
  LoginPrompt,
  StatusBadge,
  SuccessBox,
  contractStatusLabel,
  contractStatusTone,
  languageName,
  schemeLabel,
  termsText,
} from "./MarketplaceUi";
import {
  ChapterEditorForm,
  EmptyState,
  LoadingCards,
  StudioHeader,
  StudioSection,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
  type ChapterFormValue,
} from "./StudioUi";

function useWorkerContracts(type: "editor" | "translation") {
  const { t } = useI18n();
  const { user } = useAuth();
  const [contracts, setContracts] = useState<Contract[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    setNeedsLogin(false);
    const [contractsResult] = await Promise.allSettled([fetchMyContracts()]);
    if (contractsResult.status === "fulfilled") {
      const mine = contractsResult.value.filter(
        (c) => c.type === type && c.worker.id === user.id,
      );
      if (type === "translation" && mine.length > 0) {
        // Milestone progress lives on the contract detail endpoint.
        const details = await Promise.allSettled(mine.map((c) => fetchContract(c.id)));
        setContracts(
          mine.map((c, i) =>
            details[i].status === "fulfilled"
              ? (details[i] as PromiseFulfilledResult<Contract>).value
              : c,
          ),
        );
      } else {
        setContracts(mine);
      }
    } else if (
      contractsResult.reason instanceof ApiError &&
      contractsResult.reason.status === 401
    ) {
      setNeedsLogin(true);
      setContracts([]);
    } else {
      setContracts([]);
      setError(studioErrorMessage(t, contractsResult.reason));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, type, reloadKey]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    contracts,
    error,
    needsLogin,
    retry: () => setReloadKey((k) => k + 1),
  };
}

function ContractMeta({ contract }: { contract: Contract }) {
  const { t, lang } = useI18n();
  const terms = termsText(t, contract, lang);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge label={schemeLabel(t, contract.scheme)} tone="ice" />
        <StatusBadge
          label={contractStatusLabel(t, contract.status)}
          tone={contractStatusTone(contract.status)}
        />
      </div>
      <h3 className="mt-2 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
        {contract.novel.title}
      </h3>
      <p className="aks-meta mt-1">
        {`${t.mpWriter}: ${contract.writer.displayName} · ${languageName(contract.sourceLanguage, lang)}${contract.targetLanguage ? ` → ${languageName(contract.targetLanguage, lang)}` : ""}`}
      </p>
      {terms && (
        <p className="mt-1.5 text-[15px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright">{terms}</p>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Editor studio
// ---------------------------------------------------------------------------

export function StudioEditorClient() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const { contracts, error, needsLogin, retry } =
    useWorkerContracts("editor");
  const [selected, setSelected] = useState<Contract | null>(null);
  const [chapters, setChapters] = useState<StudioChapterMeta[] | null>(null);
  const [chaptersError, setChaptersError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ChapterFormValue | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const header = (
    <StudioHeader
      title={t.studioEditorTitle}
      subtitle={t.studioEditorSubtitle}
      actions={
        <Link href="/marketplace" className={secondaryButtonClass}>
          {t.studioFindEditorJobs}
        </Link>
      }
    />
  );

  if (authLoading) {
    return (
      <div className="pb-4">
        {header}
        <LoadingCards />
      </div>
    );
  }
  if (!user || needsLogin) {
    return (
      <div className="pb-4">
        {header}
        <LoginPrompt next="/studio/editor" />
      </div>
    );
  }


  async function openChapters(contract: Contract) {
    setSelected(contract);
    setChapters(null);
    setChaptersError(null);
    setEditing(null);
    setNotice(null);
    try {
      setChapters(await fetchStudioChapters(contract.novel.slug));
    } catch (err) {
      setChapters([]);
      setChaptersError(studioErrorMessage(t, err));
    }
  }

  async function onEditChapter(chapter: StudioChapterMeta) {
    if (!selected) return;
    setChaptersError(null);
    try {
      const full = await fetchStudioChapter(selected.novel.slug, chapter.number);
      setEditing({
        number: full.number,
        title: full.title,
        body: full.body,
        isLocked: full.isLocked,
        isPublished: full.isPublished,
        unlockCostCoins: full.unlockCostCoins,
      });
    } catch (err) {
      setChaptersError(studioErrorMessage(t, err));
    }
  }

  return (
    <div className="pb-4">
      {header}
      {notice && <SuccessBox message={notice} />}
      {error && <ErrorBox message={error} onRetry={retry} />}


      <StudioSection title={t.studioEditorContracts}>
        {contracts === null ? (
          <LoadingCards count={2} />
        ) : contracts.length === 0 && !error ? (
          <EmptyState
            title={t.studioEditorEmpty}
            hint={t.studioEditorEmptyHint}
            action={
              <Link href="/marketplace" className={primaryButtonClass}>
                {t.studioFindEditorJobs}
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {contracts.map((contract) => (
              <article
                key={contract.id}
                className="flex flex-col py-4"
              >
                <ContractMeta contract={contract} />
                <p className="aks-meta mt-2 tabular-nums">
                  {`${t.ctEscrowReleased}: `}
                  <strong className="text-ink dark:text-white">
                    {`${formatCount(contract.escrow.released, lang)} ${t.coins}`}
                  </strong>
                  {` · ${t.ctEscrowHeld}: `}
                  <strong className="text-ink dark:text-white">
                    {`${formatCount(contract.escrow.held, lang)} ${t.coins}`}
                  </strong>
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void openChapters(contract)}
                    className={primaryButtonClass}
                  >
                    {t.studioEditChapters}
                  </button>
                  <Link href={`/contracts/${contract.id}`} className={secondaryButtonClass}>
                    {t.ctViewContract}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </StudioSection>

      {selected && (
        <StudioSection
          title={`${t.studioChaptersTitle} — ${selected.novel.title}`}
          subtitle={t.studioEditorChapterNote}
          actions={
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setEditing(null);
              }}
              className={secondaryButtonClass}
            >
              {t.studioBackToEditorContracts}
            </button>
          }
        >
          {chaptersError && <ErrorBox message={chaptersError} />}
          {chapters === null ? (
            <LoadingCards count={2} />
          ) : chapters.length === 0 && !chaptersError ? (
            <EmptyState title={t.studioNoChapters} />
          ) : (
            <ul className="divide-y divide-ink/10 dark:divide-white/10">
              {chapters.map((chapter) => (
                <li
                  key={chapter.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
                >
                  <span className="w-14 shrink-0 text-[15px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                    {`${chapter.number} `}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-reader text-[16px] font-semibold text-ink dark:text-white">
                      {`${chapter.title} `}
                    </span>
                    <span className="block aks-meta">
                      {`${formatCount(chapter.wordCount, lang)} ${t.words}`}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <StatusBadge
                      label={chapter.isPublished ? t.studioPublished : t.studioDraft}
                      tone={chapter.isPublished ? "green" : "muted"}
                    />
                    <StatusBadge
                      label={chapter.isLocked ? t.locked : t.free}
                      tone={chapter.isLocked ? "ice" : "navy"}
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => void onEditChapter(chapter)}
                    className="aks-btn-secondary"
                  >
                    {t.studioEdit}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {editing && (
            <div className="mt-6 border-t aks-divider pt-6">
              <h3 className="mb-4 aks-h2">
                {`${t.studioEditChapter} — ${t.chapter} ${editing.number}`}
              </h3>
              <ChapterEditorForm
                key={editing.number}
                initial={editing}
                mode="editor"
                submitLabel={t.studioSaveChapter}
                idPrefix="editor-chapter"
                onCancel={() => setEditing(null)}
                onSubmit={async (value) => {
                  const updated = await patchChapter(selected.novel.slug, value.number, {
                    title: value.title,
                    body: value.body,
                  });
                  setChapters((prev) =>
                    (prev ?? []).map((c) => (c.number === updated.number ? updated : c)),
                  );
                  setEditing(null);
                  setNotice(t.studioChapterSaved);
                }}
              />
            </div>
          )}
        </StudioSection>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Translator studio
// ---------------------------------------------------------------------------

export function StudioTranslatorClient() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const { contracts, error, needsLogin, retry } =
    useWorkerContracts("translation");
  const [notice, setNotice] = useState<string | null>(null);

  const header = (
    <StudioHeader
      title={t.studioTranslatorTitle}
      subtitle={t.studioTranslatorSubtitle}
      actions={
        <Link href="/marketplace" className={secondaryButtonClass}>
          {t.studioFindTranslationJobs}
        </Link>
      }
    />
  );

  if (authLoading) {
    return (
      <div className="pb-4">
        {header}
        <LoadingCards />
      </div>
    );
  }
  if (!user || needsLogin) {
    return (
      <div className="pb-4">
        {header}
        <LoginPrompt next="/studio/translator" />
      </div>
    );
  }


  return (
    <div className="pb-4">
      {header}
      {notice && <SuccessBox message={notice} />}
      {error && <ErrorBox message={error} onRetry={retry} />}


      <StudioSection title={t.studioTranslatorContracts}>
        {contracts === null ? (
          <LoadingCards count={2} />
        ) : contracts.length === 0 && !error ? (
          <EmptyState
            title={t.studioTranslatorEmpty}
            hint={t.studioTranslatorEmptyHint}
            action={
              <Link href="/marketplace" className={primaryButtonClass}>
                {t.studioFindTranslationJobs}
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {contracts.map((contract) => {
              const delivered = contract.milestones.length;
              const accepted = contract.milestones.filter(
                (m) => m.status === "accepted",
              ).length;
              return (
                <article
                  key={contract.id}
                  className="flex flex-col py-4"
                >
                  <ContractMeta contract={contract} />
                  <p className="aks-meta mt-1.5">
                    {contract.translatedNovel
                      ? `→ ${contract.translatedNovel.title}`
                      : t.studioNotYetTranslated}
                  </p>
                  <dl className="mt-3 flex flex-wrap gap-x-10 gap-y-3 border-y aks-divider py-3">
                    {[
                      {
                        label: t.studioDelivered,
                        value: `${delivered}/${contract.chaptersCount}`,
                      },
                      {
                        label: t.ctMilestoneAccepted,
                        value: `${accepted}/${contract.chaptersCount}`,
                      },
                      {
                        label: t.ctEscrowHeld,
                        value: formatCount(contract.escrow.held, lang),
                      },
                      {
                        label: t.ctEscrowReleased,
                        value: formatCount(contract.escrow.released, lang),
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="min-w-0"
                      >
                        <dt className="aks-stat-label break-words">
                          {stat.label}
                        </dt>
                        <dd className="aks-stat-num mt-0.5 !text-lg">
                          {stat.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/contracts/${contract.id}`} className={primaryButtonClass}>
                      {t.ctDeliver}
                    </Link>
                    <Link
                      href={`/contracts/${contract.id}`}
                      className={secondaryButtonClass}
                    >
                      {t.ctViewContract}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </StudioSection>
    </div>
  );
}
