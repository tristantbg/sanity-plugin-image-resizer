import {CheckmarkCircleIcon} from '@sanity/icons/CheckmarkCircle'
import {CogIcon} from '@sanity/icons/Cog'
import {ErrorOutlineIcon} from '@sanity/icons/ErrorOutline'
import {RefreshIcon} from '@sanity/icons/Refresh'
import {
  Box,
  Button,
  Card,
  Container,
  Dialog,
  Flex,
  Heading,
  Select,
  Spinner,
  Stack,
  Switch,
  Text,
  TextInput,
} from '@sanity/ui'
import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {useClient} from 'sanity'
import {useTranslation} from 'sanity/i18n'

import {
  type EditorSetting,
  type ImageAsset,
  type ProcessStatus,
  type ToolSettings,
  API_VERSION,
  CONCURRENCY_OPTIONS,
  CONFIG,
  PermanentError,
  buildReplacementPatch,
  buildScanFilter,
  copyAssetMetadata,
  formatSize,
  isLargerThanOriginal,
  isUnprocessable,
  loadSettings,
  loadSkipped,
  processImage,
  rememberSkipped,
  saveSetting,
  toImageAssets,
} from '../helpers'
import {imageResizerLocaleNamespace} from '../i18n'
import {AssetCard} from './components/AssetCard'

/** Conversion switches of the Settings dialog, in display order. */
const TOGGLES = [
  {key: 'pngToWebp', label: 'settings.png-to-webp'},
  {key: 'jpgToWebp', label: 'settings.jpg-to-webp'},
  {key: 'tiffToJpg', label: 'settings.tiff-to-jpg'},
] as const

/** Limit fields of the Settings dialog. `unit` converts the typed number to the stored one. */
const LIMITS = [
  {key: 'imageMaxSize', label: 'settings.max-size', unit: 1e6},
  {key: 'imageMaxWidth', label: 'settings.max-width', unit: 1},
] as const

type StatusFilter = 'all' | ProcessStatus

/** Status filter buttons, in display order. */
const STATUS_FILTERS = [
  {status: 'all', label: 'status.all', tone: 'default'},
  {status: 'idle', label: 'status.pending', tone: 'caution'},
  {status: 'processing', label: 'status.processing', tone: 'primary'},
  {status: 'done', label: 'status.done', tone: 'positive'},
  {status: 'skipped', label: 'status.skipped', tone: 'default'},
  {status: 'hidden', label: 'status.hidden', tone: 'default'},
  {status: 'error', label: 'status.failed', tone: 'critical'},
] as const

/** Skipped now or in an earlier scan, and worth another try (the ones whose card has a Retry button). */
const isRetryable = (a: ImageAsset) =>
  (a.status === 'skipped' || a.status === 'hidden') && !isUnprocessable(a.mimeType)

/**
 * Studio tool that scans all image assets for constraint violations
 * (TIFF format, oversized filesize, and over-wide images that are *also*
 * heavy) and lets editors batch-resize them in-place — re-encoding,
 * resizing and re-linking references.
 */
export function ImageResizerView() {
  const client = useClient({apiVersion: API_VERSION})
  const {t} = useTranslation(imageResizerLocaleNamespace)
  const [assets, setAssets] = useState<ImageAsset[]>([])
  const [loading, setLoading] = useState(true)
  const [scanError, setScanError] = useState<string | null>(null)
  const [totalMatches, setTotalMatches] = useState(0)
  const [processingAll, setProcessingAll] = useState(false)
  const [batchTotal, setBatchTotal] = useState(0)
  const [stopping, setStopping] = useState(false)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [settings, setSettings] = useState<ToolSettings>(loadSettings)
  const {pngToWebp, jpgToWebp, tiffToJpg, concurrency, imageMaxSize, imageMaxWidth} = settings
  /** Settings the plugin options let editors change */
  const editable = CONFIG.editorSettings
  const [showSettings, setShowSettings] = useState(false)
  /** Batch waiting for confirmation: the pending images, or the skipped ones to retry */
  const [confirmBatch, setConfirmBatch] = useState<'pending' | 'skipped' | null>(null)

  /** Applies one choice of the editor and saves it in their browser. */
  const setSetting = <K extends EditorSetting>(key: K, value: ToolSettings[K]) => {
    saveSetting(key, value)
    setSettings((prev) => ({...prev, [key]: value}))
  }

  // Ref keeps processAll's sequential loop in sync with latest state
  const assetsRef = useRef(assets)
  useEffect(() => {
    assetsRef.current = assets
  }, [assets])

  // Cancellation flag — checked between items in the batch loop
  const cancelRef = useRef(false)

  // Ids included in the current batch run (drives the progress bar)
  const [batchIds, setBatchIds] = useState<ReadonlySet<string>>(() => new Set())

  // Ref mirrors counts.processing for use inside non-React callbacks
  const processingCountRef = useRef(0)
  // Ref for the i18n confirm message, updated reactively
  const confirmMsgRef = useRef('')

  // ── data fetching ───────────────────────────────────────────────────────

  // Id of the latest scan, so a slower earlier one can't overwrite its results
  const scanRef = useRef(0)

  /** Fetches the image assets worth processing (largest first). */
  const fetchAssets = useCallback(async () => {
    const scan = ++scanRef.current
    setLoading(true)
    setScanError(null)
    try {
      const scanSettings = {pngToWebp, jpgToWebp, tiffToJpg, imageMaxSize, imageMaxWidth}
      const filter = buildScanFilter(scanSettings)
      // Fetch as many extra as were skipped, so those never use up the scan
      // limit and push out the images behind them.
      const skipped = loadSkipped()
      // The list is essential; the count only feeds the truncation banner, so a
      // failing count must never blank an otherwise-successful scan.
      const [listRes, countRes] = await Promise.allSettled([
        client.fetch<Omit<ImageAsset, 'violations' | 'status'>[]>(
          `*[_type == "sanity.imageAsset" && (${filter})] | order(size desc) [0...${CONFIG.scanLimit + skipped.size}] {
            _id, url, originalFilename, mimeType, size,
            "width": metadata.dimensions.width
          }`,
        ),
        client.fetch<number>(`count(*[_type == "sanity.imageAsset" && (${filter})])`),
      ])
      if (scan !== scanRef.current) return
      if (listRes.status === 'rejected') throw listRes.reason
      const raw = listRes.value
      setTotalMatches(countRes.status === 'fulfilled' ? (countRes.value ?? raw.length) : raw.length)
      setAssets(toImageAssets(raw, skipped, scanSettings, CONFIG.scanLimit))
    } catch (err: unknown) {
      setScanError(err instanceof Error ? err.message : String(err))
      setAssets([])
      setTotalMatches(0)
    } finally {
      if (scan === scanRef.current) setLoading(false)
    }
  }, [client, pngToWebp, jpgToWebp, tiffToJpg, imageMaxSize, imageMaxWidth])

  useEffect(() => {
    // Initial scan on mount (and re-scan when a setting changes what is flagged).
    // oxlint-disable-next-line react/set-state-in-effect -- fetch-on-mount
    void fetchAssets()
  }, [fetchAssets])

  // ── single-asset processing ─────────────────────────────────────────────

  /** Helper to update a single asset's state by ID. */
  const updateAsset = useCallback(
    (id: string, patch: Partial<ImageAsset>) =>
      setAssets((prev) => prev.map((a) => (a._id === id ? {...a, ...patch} : a))),
    [],
  )

  /**
   * Processes one asset end-to-end:
   * 1. Re-encode / resize via Sanity Image API transformations
   * 2. Upload the transformed image as a new asset (+ copy metadata)
   * 3. Re-link every referencing document in a single atomic transaction
   * 4. Delete the old asset once it is no longer referenced
   */
  const processAsset = useCallback(
    async (asset: ImageAsset) => {
      updateAsset(asset._id, {status: 'processing', error: undefined})

      try {
        // 1 — Resize / convert via Sanity Image API
        const {blob, outFormat} = await processImage(
          asset.url,
          asset.mimeType,
          asset.width,
          settings,
        )

        // Stop before anything is uploaded or deleted
        if (isLargerThanOriginal(asset, blob.size)) {
          const reason = t('asset.skip-not-smaller', {
            // Extra digit: close sizes would often round to the same value
            newSize: formatSize(blob.size, true),
            oldSize: formatSize(asset.size, true),
          })
          rememberSkipped(asset, settings, reason)
          updateAsset(asset._id, {status: 'skipped', error: reason})
          return
        }

        // 2 — Upload replacement asset
        const baseName = asset.originalFilename?.replace(/\.[^.]+$/, '') || 'image'
        const newAsset = await client.assets.upload('image', blob, {
          filename: `${baseName}.${outFormat}`,
          contentType: blob.type,
        })

        // 2b — Copy metadata to the new asset and fetch all referencing
        //      documents concurrently (independent operations). `raw` so drafts
        //      and release versions are re-linked too.
        const [refDocs] = await Promise.all([
          client.fetch<{_id: string; [k: string]: unknown}[]>(
            `*[references($id)]`,
            {id: asset._id},
            {perspective: 'raw'},
          ),
          copyAssetMetadata(client, asset._id, newAsset._id),
        ])

        // 3 — Re-link every referencing document in one atomic transaction
        if (refDocs.length > 0) {
          const tx = client.transaction()
          let patched = 0
          for (const doc of refDocs) {
            const patch = buildReplacementPatch(doc, asset._id, newAsset._id)
            if (Object.keys(patch).length > 0) {
              tx.patch(doc._id, {set: patch})
              patched++
            }
          }
          if (patched > 0) await tx.commit()
        }

        const result: Partial<ImageAsset> = {
          status: 'done',
          newUrl: newAsset.url,
          newSize: blob.size,
          newWidth: Math.min(asset.width, settings.imageMaxWidth),
          newFilename: `${baseName}.${outFormat}`,
        }

        // 4 — Delete the old asset. Sanity refuses to delete an asset that is
        //     still referenced, so a leftover reference can never be orphaned:
        //     we keep the old asset and surface a warning instead.
        try {
          await client.delete(asset._id)
          updateAsset(asset._id, result)
        } catch {
          updateAsset(asset._id, {
            status: 'error',
            error: t('asset.refs-remaining'),
          })
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        // Trying again cannot fix it: no Retry, and left out of later scans
        const permanent = err instanceof PermanentError
        if (permanent) rememberSkipped(asset, settings, message)
        updateAsset(asset._id, {status: permanent ? 'skipped' : 'error', error: message})
      }
    },
    [client, updateAsset, settings, t],
  )

  // ── batch processing ────────────────────────────────────────────────────

  /**
   * Processes all pending / failed assets (or, with `retrySkipped`, the
   * skipped ones) with up to `concurrency` tasks running in parallel using a
   * simple worker-pool pattern.
   */
  const processAll = useCallback(
    async (retrySkipped: boolean) => {
      cancelRef.current = false
      const pending = assetsRef.current.filter(
        retrySkipped ? isRetryable : (a) => a.status === 'idle' || a.status === 'error',
      )
      if (pending.length === 0) return

      const ids = new Set(pending.map((a) => a._id))
      // Back to pending, or the progress bar would count them as already done
      if (retrySkipped) {
        setAssets((prev) =>
          prev.map((a) => (ids.has(a._id) ? {...a, status: 'idle', error: undefined} : a)),
        )
      }
      setBatchIds(ids)
      setBatchTotal(pending.length)
      setStopping(false)
      setProcessingAll(true)

      let idx = 0
      const next = async (): Promise<void> => {
        while (idx < pending.length) {
          if (cancelRef.current) break
          const asset = pending[idx++]
          // oxlint-disable-next-line no-await-in-loop -- worker pulls jobs sequentially
          await processAsset(asset)
        }
      }

      // Spawn `concurrency` workers that all pull from the same queue
      await Promise.all(Array.from({length: concurrency}, () => next()))

      setProcessingAll(false)
    },
    [processAsset, concurrency],
  )

  /** Cancels the batch queue (in-flight items finish, no new ones start). */
  const stopProcessing = useCallback(() => {
    cancelRef.current = true
    setStopping(true)
  }, [])

  // ── derived state (memoised) ────────────────────────────────────────────

  /** Aggregated counts + totals computed in a single pass. */
  const counts = useMemo(() => {
    const acc = {
      all: 0,
      idle: 0,
      processing: 0,
      done: 0,
      skipped: 0,
      hidden: 0,
      error: 0,
      retryable: 0,
      flaggedBytes: 0,
      reclaimedBytes: 0,
    }
    for (const a of assets) {
      acc[a.status]++
      if (isRetryable(a)) acc.retryable++
      if (a.status === 'hidden') continue
      acc.all++
      acc.flaggedBytes += a.size
      if (a.newSize != null) acc.reclaimedBytes += Math.max(0, a.size - a.newSize)
    }
    return acc
  }, [assets])

  /** Completed items within the current batch run (for the progress bar). */
  const batchDone = useMemo(
    () =>
      assets.filter((a) => batchIds.has(a._id) && a.status !== 'idle' && a.status !== 'processing')
        .length,
    [assets, batchIds],
  )

  const batchPct = batchTotal > 0 ? Math.min(100, Math.round((batchDone / batchTotal) * 100)) : 0

  /** Assets a batch run would act on: idle plus previously failed (retry). */
  const actionable = counts.idle + counts.error

  /** True while any image is in flight, whether from a batch or a single card. */
  const busy = processingAll || counts.processing > 0

  // A filter that no longer matches anything falls back to showing everything.
  const activeFilter = counts[statusFilter] > 0 ? statusFilter : 'all'
  const visibleAssets =
    activeFilter === 'all'
      ? assets.filter((a) => a.status !== 'hidden')
      : assets.filter((a) => a.status === activeFilter)

  // ── navigation guards ───────────────────────────────────────────────────

  // Keep refs in sync for use inside non-React callbacks
  useEffect(() => {
    processingCountRef.current = counts.processing
    confirmMsgRef.current = t('nav.confirm-leave', {count: counts.processing})
  }, [counts.processing, t])

  // Warn before browser close / refresh while processing
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (processingCountRef.current === 0) return
      e.preventDefault()
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [])

  // Intercept in-app navigation (Sanity router uses history.pushState)
  useEffect(() => {
    const original = history.pushState.bind(history)
    history.pushState = function (...args: Parameters<typeof history.pushState>) {
      if (processingCountRef.current > 0) {
        if (!window.confirm(confirmMsgRef.current)) return
        cancelRef.current = true
      }
      original(...args)
    }
    return () => {
      history.pushState = original
    }
  }, [])

  // Cancel queue when the component unmounts (e.g. forced navigation)
  useEffect(() => {
    return () => {
      cancelRef.current = true
    }
  }, [])

  // ── render ──────────────────────────────────────────────────────────────

  const isTruncated = totalMatches > assets.length
  const showSummary = !loading && !scanError && assets.length > 0

  return (
    <Container width={4} paddingX={4} paddingY={5} sizing="border">
      <Stack gap={5}>
        {/* ── Header ─────────────────────────────────────────────────── */}
        <Flex align="flex-start" justify="space-between" gap={4} wrap="wrap">
          <Stack gap={3} flex={1} style={{minWidth: 240}}>
            <Heading as="h1" size={3}>
              {t('header.title')}
            </Heading>
            <Text size={1} muted style={{maxWidth: '60ch'}}>
              {t('header.description', {
                maxWidth: imageMaxWidth,
                maxSize: imageMaxSize / 1e6,
              })}
            </Text>
          </Stack>
          <Flex gap={2} align="center" wrap="wrap" style={{flexShrink: 0}}>
            {editable.length > 0 && (
              <Button
                icon={CogIcon}
                mode="bleed"
                aria-label={t('action.settings')}
                title={t('action.settings')}
                onClick={() => setShowSettings(true)}
                disabled={busy}
              />
            )}
            <Button
              icon={RefreshIcon}
              text={t('action.refresh')}
              mode="ghost"
              onClick={fetchAssets}
              disabled={loading || busy}
            />
            {counts.retryable > 0 && !processingAll && (
              <Button
                text={t('action.retry-skipped', {count: counts.retryable})}
                mode="ghost"
                onClick={() => setConfirmBatch('skipped')}
                disabled={loading || busy}
              />
            )}
            {actionable > 0 && !processingAll && (
              <Button
                text={t('action.process-all', {count: actionable})}
                tone="primary"
                onClick={() => setConfirmBatch('pending')}
                disabled={loading || busy}
              />
            )}
          </Flex>
        </Flex>

        {/* ── Summary: totals, status filter, batch progress ─────────── */}
        {showSummary && (
          <Card padding={4} radius={3} border style={{position: 'sticky', top: 0, zIndex: 1}}>
            <Stack gap={4}>
              <Flex align="center" justify="space-between" gap={4} wrap="wrap">
                <Stack gap={2}>
                  <Text size={1} weight="medium">
                    {t('totals.flagged', {
                      size: formatSize(counts.flaggedBytes),
                      count: counts.all,
                    })}
                  </Text>
                  {counts.reclaimedBytes > 0 && (
                    <Text size={1} muted>
                      {t('totals.reclaimed', {
                        size: formatSize(counts.reclaimedBytes),
                      })}
                    </Text>
                  )}
                </Stack>
                <Flex gap={1} wrap="wrap">
                  {STATUS_FILTERS.map(
                    ({status, label, tone}) =>
                      (status === 'all' || counts[status] > 0) && (
                        <Button
                          key={status}
                          text={t(label, {count: counts[status]})}
                          tone={tone}
                          mode="bleed"
                          fontSize={1}
                          padding={2}
                          selected={activeFilter === status}
                          aria-pressed={activeFilter === status}
                          onClick={() => setStatusFilter(status)}
                        />
                      ),
                  )}
                </Flex>
              </Flex>

              {processingAll && batchTotal > 0 && (
                <Stack gap={2}>
                  <Flex align="center" justify="space-between" gap={3}>
                    <Text size={1} muted>
                      {t('progress.batch', {
                        done: batchDone,
                        total: batchTotal,
                      })}{' '}
                      ({batchPct}%)
                    </Text>
                    <Button
                      text={t(stopping ? 'action.stopping' : 'action.finish-ongoing', {
                        count: counts.processing,
                      })}
                      tone="caution"
                      mode="ghost"
                      fontSize={1}
                      padding={2}
                      onClick={stopProcessing}
                      disabled={stopping}
                    />
                  </Flex>
                  <progress
                    value={batchDone}
                    max={batchTotal}
                    aria-label={t('progress.batch', {done: batchDone, total: batchTotal})}
                    style={{width: '100%', accentColor: 'var(--card-focus-ring-color)'}}
                  />
                </Stack>
              )}
            </Stack>
          </Card>
        )}

        {/* ── Truncation notice ──────────────────────────────────────── */}
        {showSummary && isTruncated && (
          <Card padding={3} radius={3} tone="caution" border>
            <Text size={1}>
              {t('state.truncated', {
                shown: counts.all,
                total: totalMatches - counts.hidden,
              })}
            </Text>
          </Card>
        )}

        {/* ── Asset list / states ────────────────────────────────────── */}
        {loading ? (
          <Flex padding={6} justify="center" align="center" gap={3}>
            <Spinner muted />
            <Text muted>{t('state.scanning')}</Text>
          </Flex>
        ) : scanError ? (
          <Card padding={5} radius={3} tone="critical" border>
            <Flex justify="center" align="center" gap={3}>
              <Text size={2}>
                <ErrorOutlineIcon />
              </Text>
              <Text align="center">{t('state.scan-error', {message: scanError})}</Text>
            </Flex>
          </Card>
        ) : visibleAssets.length === 0 ? (
          <Card padding={5} radius={3} tone="positive" border>
            <Flex justify="center" align="center" gap={3}>
              <Text size={2}>
                <CheckmarkCircleIcon />
              </Text>
              <Text align="center">{t('state.all-good')}</Text>
            </Flex>
          </Card>
        ) : (
          <Stack gap={2}>
            {visibleAssets.map((asset) => (
              <AssetCard
                key={asset._id}
                asset={asset}
                onProcess={processAsset}
                settings={settings}
                disabled={processingAll}
              />
            ))}
          </Stack>
        )}
      </Stack>

      {/* ── Confirmation dialog ────────────────────────────────────── */}
      {confirmBatch && (
        <Dialog
          id="image-resizer-confirm"
          header={t(confirmBatch === 'skipped' ? 'confirm.title-retry' : 'confirm.title')}
          onClose={() => setConfirmBatch(null)}
          width={1}
          footer={
            <Box padding={3}>
              <Flex gap={2} justify="flex-end">
                <Button
                  text={t('confirm.cancel')}
                  mode="ghost"
                  onClick={() => setConfirmBatch(null)}
                />
                <Button
                  text={
                    confirmBatch === 'skipped'
                      ? t('action.retry-skipped', {count: counts.retryable})
                      : t('confirm.confirm')
                  }
                  tone="critical"
                  onClick={() => {
                    setConfirmBatch(null)
                    void processAll(confirmBatch === 'skipped')
                  }}
                />
              </Flex>
            </Box>
          }
        >
          <Box padding={4}>
            <Text>
              {t('confirm.body', {
                count: confirmBatch === 'skipped' ? counts.retryable : actionable,
              })}
            </Text>
          </Box>
        </Dialog>
      )}

      {/* ── Settings dialog ────────────────────────────────────────── */}
      {showSettings && (
        <Dialog
          id="image-resizer-settings"
          header={t('settings.title')}
          onClose={() => setShowSettings(false)}
          width={1}
        >
          <Box padding={4}>
            <Stack gap={4}>
              {TOGGLES.filter(({key}) => editable.includes(key)).map(({key, label}) => (
                <Flex as="label" key={key} align="center" gap={3} style={{cursor: 'pointer'}}>
                  <Switch
                    checked={settings[key]}
                    onChange={(e) => setSetting(key, e.currentTarget.checked)}
                  />
                  <Text size={1} weight="medium">
                    {t(label)}
                  </Text>
                </Flex>
              ))}
              {LIMITS.filter(({key}) => editable.includes(key)).map(({key, label, unit}) => (
                <Flex as="label" key={key} align="center" justify="space-between" gap={3}>
                  <Text size={1} weight="medium">
                    {t(label)}
                  </Text>
                  <Box style={{width: 96, flexShrink: 0}}>
                    {/* Uncontrolled, so a half-typed or emptied field keeps the last valid limit */}
                    <TextInput
                      type="number"
                      min={0}
                      step="any"
                      fontSize={1}
                      defaultValue={settings[key] / unit}
                      onChange={(e) => {
                        const next = Math.round(Number(e.currentTarget.value) * unit)
                        if (Number.isFinite(next) && next > 0) setSetting(key, next)
                      }}
                    />
                  </Box>
                </Flex>
              ))}
              {editable.some((key) => key !== 'concurrency') && (
                <Text size={1} muted>
                  {t('settings.apply-hint')}
                </Text>
              )}
              {editable.includes('concurrency') && (
                <Flex as="label" align="center" justify="space-between" gap={3}>
                  <Stack gap={2} flex={1}>
                    <Text size={1} weight="medium">
                      {t('settings.concurrency')}
                    </Text>
                    <Text size={1} muted>
                      {t('settings.concurrency-hint')}
                    </Text>
                  </Stack>
                  <Box style={{width: 72, flexShrink: 0}}>
                    <Select
                      fontSize={1}
                      value={concurrency}
                      onChange={(e) => setSetting('concurrency', Number(e.currentTarget.value))}
                    >
                      {CONCURRENCY_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </Select>
                  </Box>
                </Flex>
              )}
            </Stack>
          </Box>
        </Dialog>
      )}
    </Container>
  )
}
