import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useClient, useTranslation } from 'sanity'
import {
  Badge,
  Box,
  Button,
  Card,
  Container,
  Dialog,
  Flex,
  Heading,
  Label,
  Spinner,
  Stack,
  Switch,
  Text,
} from '@sanity/ui'
import { CogIcon } from '@sanity/icons'
import {
  type ConversionSettings,
  type ImageAsset,
  API_VERSION,
  CONCURRENCY,
  DEFAULT_SETTINGS,
  IMAGE_MAX_SIZE,
  IMAGE_MAX_WIDTH,
  buildReplacementPatch,
  buildScanFilter,
  copyAssetMetadata,
  getViolations,
  processImage,
} from '../helpers'
import { AssetCard } from './components/AssetCard'
import { imageResizerLocaleNamespace } from '../i18n'

/** Max number of assets fetched per scan (largest first). */
const SCAN_LIMIT = 500

const KV_SETTINGS_KEY = 'image-resizer-settings'

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

function loadSettings(): ConversionSettings {
  try {
    const raw = localStorage.getItem(KV_SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        pngToWebp:
          typeof parsed.pngToWebp === 'boolean'
            ? parsed.pngToWebp
            : DEFAULT_SETTINGS.pngToWebp,
        tiffToJpg:
          typeof parsed.tiffToJpg === 'boolean'
            ? parsed.tiffToJpg
            : DEFAULT_SETTINGS.tiffToJpg,
      }
    }
  } catch {
    // ignore corrupt data
  }
  return DEFAULT_SETTINGS
}

/**
 * Studio tool that scans all image assets for constraint violations
 * (TIFF format, oversized filesize, and over-wide images that are *also*
 * heavy) and lets editors batch-resize them in-place — re-encoding,
 * resizing and re-linking references.
 */
export function ImageResizerView() {
  const client = useClient({ apiVersion: API_VERSION })
  const { t } = useTranslation(imageResizerLocaleNamespace)
  const [assets, setAssets] = useState<ImageAsset[]>([])
  const [loading, setLoading] = useState(true)
  const [scanError, setScanError] = useState<string | null>(null)
  const [totalMatches, setTotalMatches] = useState(0)
  const [processingAll, setProcessingAll] = useState(false)
  const [batchTotal, setBatchTotal] = useState(0)
  const [settings, setSettings] = useState<ConversionSettings>(loadSettings)
  const [showSettings, setShowSettings] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  /** Human-readable size limit, recomputed at render so config changes apply. */
  const maxSizeMb = IMAGE_MAX_SIZE / 1024 / 1024

  /** Wraps setSettings to also persist to localStorage. */
  const updateSettings = useCallback(
    (updater: (prev: ConversionSettings) => ConversionSettings) => {
      setSettings((prev) => {
        const next = updater(prev)
        localStorage.setItem(KV_SETTINGS_KEY, JSON.stringify(next))
        return next
      })
    },
    []
  )

  // Ref keeps processAll's sequential loop in sync with latest state
  const assetsRef = useRef(assets)
  useEffect(() => {
    assetsRef.current = assets
  }, [assets])

  // Cancellation flag — checked between items in the batch loop
  const cancelRef = useRef(false)

  // Ids included in the current batch run (drives the progress bar)
  const batchIdsRef = useRef<Set<string>>(new Set())

  // Ref mirrors counts.processing for use inside non-React callbacks
  const processingCountRef = useRef(0)
  // Ref for the i18n confirm message, updated reactively
  const confirmMsgRef = useRef('')

  // ── data fetching ───────────────────────────────────────────────────────

  /** Fetches the image assets worth processing (largest first). */
  const fetchAssets = useCallback(async () => {
    setLoading(true)
    setScanError(null)
    try {
      const filter = buildScanFilter(settings)
      // The list is essential; the count only feeds the truncation banner, so a
      // failing count must never blank an otherwise-successful scan.
      const [listRes, countRes] = await Promise.allSettled([
        client.fetch<Omit<ImageAsset, 'violations' | 'status'>[]>(
          `*[_type == "sanity.imageAsset" && (${filter})] | order(size desc) [0...${SCAN_LIMIT}] {
            _id, url, originalFilename, mimeType, size,
            "width": metadata.dimensions.width
          }`
        ),
        client.fetch<number>(
          `count(*[_type == "sanity.imageAsset" && (${filter})])`
        ),
      ])
      if (listRes.status === 'rejected') throw listRes.reason
      const raw = listRes.value
      setTotalMatches(
        countRes.status === 'fulfilled'
          ? (countRes.value ?? raw.length)
          : raw.length
      )
      setAssets(
        raw.map((a) => ({
          ...a,
          violations: getViolations(a, settings),
          status: 'idle',
        }))
      )
    } catch (err: unknown) {
      setScanError(err instanceof Error ? err.message : String(err))
      setAssets([])
      setTotalMatches(0)
    } finally {
      setLoading(false)
    }
  }, [client, settings])

  useEffect(() => {
    fetchAssets()
  }, [fetchAssets])

  // ── single-asset processing ─────────────────────────────────────────────

  /** Helper to update a single asset's state by ID. */
  const updateAsset = useCallback(
    (id: string, patch: Partial<ImageAsset>) =>
      setAssets((prev) =>
        prev.map((a) => (a._id === id ? { ...a, ...patch } : a))
      ),
    []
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
      updateAsset(asset._id, { status: 'processing', error: undefined })

      try {
        // 1 — Resize / convert via Sanity Image API
        const { blob, outFormat } = await processImage(
          asset.url,
          asset.mimeType,
          asset.width,
          settings
        )

        // Skip only when filesize is the *sole* reason to process and the
        // re-encode didn't actually shrink it. Format/width conversions are
        // worth keeping even at equal size (processImage already guarantees
        // the result is within the size budget).
        const sizeOnly =
          asset.violations.length === 1 && asset.violations[0] === 'size'
        if (sizeOnly && blob.size >= asset.size) {
          updateAsset(asset._id, {
            status: 'error',
            error: t('asset.skip-not-smaller', {
              newSize: mb(blob.size),
              oldSize: mb(asset.size),
            }),
          })
          return
        }

        // 2 — Upload replacement asset
        const baseName =
          asset.originalFilename?.replace(/\.[^.]+$/, '') || 'image'
        const newAsset = await client.assets.upload('image', blob, {
          filename: `${baseName}.${outFormat}`,
          contentType: `image/${outFormat}`,
        })

        // 2b — Copy metadata to the new asset and fetch all referencing
        //      documents concurrently (independent operations).
        const [refDocs] = await Promise.all([
          client.fetch<{ _id: string; [k: string]: unknown }[]>(
            `*[references($id)]`,
            { id: asset._id }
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
              tx.patch(doc._id, { set: patch })
              patched++
            }
          }
          if (patched > 0) await tx.commit()
        }

        const result: Partial<ImageAsset> = {
          status: 'done',
          newUrl: newAsset.url,
          newSize: blob.size,
          newWidth: Math.min(asset.width, IMAGE_MAX_WIDTH),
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
        updateAsset(asset._id, { status: 'error', error: message })
      }
    },
    [client, updateAsset, settings, t]
  )

  // ── batch processing ────────────────────────────────────────────────────

  /**
   * Processes all pending / failed assets with up to `CONCURRENCY`
   * tasks running in parallel using a simple worker-pool pattern.
   */
  const processAll = useCallback(async () => {
    cancelRef.current = false
    const pending = assetsRef.current.filter(
      (a) => a.status === 'idle' || a.status === 'error'
    )
    if (pending.length === 0) return

    batchIdsRef.current = new Set(pending.map((a) => a._id))
    setBatchTotal(pending.length)
    setProcessingAll(true)

    let idx = 0
    const next = async (): Promise<void> => {
      while (idx < pending.length) {
        if (cancelRef.current) break
        const asset = pending[idx++]
        await processAsset(asset)
      }
    }

    // Spawn `CONCURRENCY` workers that all pull from the same queue
    await Promise.all(Array.from({ length: CONCURRENCY }, () => next()))

    setProcessingAll(false)
  }, [processAsset])

  /** Cancels the batch queue (in-flight items finish, no new ones start). */
  const stopProcessing = useCallback(() => {
    cancelRef.current = true
  }, [])

  // ── derived state (memoised) ────────────────────────────────────────────

  /** Aggregated counts + totals computed in a single pass. */
  const counts = useMemo(() => {
    const acc = {
      pending: 0,
      processing: 0,
      done: 0,
      error: 0,
      flaggedBytes: 0,
      reclaimedBytes: 0,
    }
    for (const a of assets) {
      if (a.status === 'idle') acc.pending++
      else if (a.status === 'processing') acc.processing++
      else if (a.status === 'done') {
        acc.done++
        if (a.newSize != null)
          acc.reclaimedBytes += Math.max(0, a.size - a.newSize)
      } else if (a.status === 'error') acc.error++
      acc.flaggedBytes += a.size
    }
    return acc
  }, [assets])

  /** Completed items within the current batch run (for the progress bar). */
  const batchDone = useMemo(
    () =>
      assets.filter(
        (a) =>
          batchIdsRef.current.has(a._id) &&
          (a.status === 'done' || a.status === 'error')
      ).length,
    [assets]
  )

  const batchPct =
    batchTotal > 0
      ? Math.min(100, Math.round((batchDone / batchTotal) * 100))
      : 0

  /** Assets a batch run would act on: idle plus previously failed (retry). */
  const actionable = counts.pending + counts.error

  // ── navigation guards ───────────────────────────────────────────────────

  // Keep refs in sync for use inside non-React callbacks
  useEffect(() => {
    processingCountRef.current = counts.processing
    confirmMsgRef.current = t('nav.confirm-leave', { count: counts.processing })
  }, [counts.processing, t])

  // Warn before browser close / refresh while processing
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (processingCountRef.current === 0) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [])

  // Intercept in-app navigation (Sanity router uses history.pushState)
  useEffect(() => {
    const original = history.pushState.bind(history)
    history.pushState = function (
      ...args: Parameters<typeof history.pushState>
    ) {
      if (processingCountRef.current > 0) {
        // eslint-disable-next-line no-alert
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

  return (
    <Container width={4} padding={4} sizing="border">
      <Stack space={5}>
        {/* ── Header ─────────────────────────────────────────────────── */}
        <Flex align="flex-start" justify="space-between" gap={4} wrap="wrap">
          <Stack space={2} style={{ flex: 1, minWidth: 0 }}>
            <Heading size={2}>{t('header.title')}</Heading>
            <Card
              size={1}
              tone="transparent"
              style={{ wordBreak: 'break-word' }}
            >
              {t('header.description', {
                maxWidth: IMAGE_MAX_WIDTH,
                maxSize: maxSizeMb,
              })}
            </Card>
          </Stack>
          <Flex gap={2} align="center" wrap="wrap" style={{ flexShrink: 0 }}>
            <Button
              icon={CogIcon}
              mode="ghost"
              aria-label={t('action.settings')}
              title={t('action.settings')}
              onClick={() => setShowSettings(true)}
              disabled={processingAll}
            />
            <Button
              text={t('action.refresh')}
              mode="ghost"
              onClick={fetchAssets}
              disabled={loading || processingAll}
            />
            {actionable > 0 && counts.processing === 0 && (
              <Button
                text={t('action.process-all', { count: actionable })}
                tone="primary"
                onClick={() => setShowConfirm(true)}
                disabled={loading}
              />
            )}
            {counts.processing > 0 && (
              <Button
                text={t('action.finish-ongoing', {
                  count: counts.processing,
                })}
                tone="caution"
                onClick={stopProcessing}
              />
            )}
          </Flex>
        </Flex>

        {/* ── Status badges + totals ─────────────────────────────────── */}
        {!loading && assets.length > 0 && (
          <Stack space={3}>
            <Flex gap={3} wrap="wrap" align="center">
              {counts.pending > 0 && (
                <Badge tone="caution">
                  {t('status.pending', { count: counts.pending })}
                </Badge>
              )}
              {counts.processing > 0 && (
                <Badge tone="primary">
                  {t('status.processing', { count: counts.processing })}
                </Badge>
              )}
              {counts.done > 0 && (
                <Badge tone="positive">
                  {t('status.done', { count: counts.done })}
                </Badge>
              )}
              {counts.error > 0 && (
                <Badge tone="critical">
                  {t('status.failed', { count: counts.error })}
                </Badge>
              )}
            </Flex>
            <Flex gap={3} wrap="wrap">
              <Text size={1} muted>
                {t('totals.flagged', {
                  size: mb(counts.flaggedBytes),
                  count: assets.length,
                })}
              </Text>
              {counts.reclaimedBytes > 0 && (
                <Text size={1} muted>
                  {t('totals.reclaimed', { size: mb(counts.reclaimedBytes) })}
                </Text>
              )}
            </Flex>
          </Stack>
        )}

        {/* ── Batch progress bar ─────────────────────────────────────── */}
        {processingAll && batchTotal > 0 && (
          <Stack space={2}>
            <Flex justify="space-between">
              <Text size={1} muted>
                {t('progress.batch', { done: batchDone, total: batchTotal })}
              </Text>
              <Text size={1} muted>
                {batchPct}%
              </Text>
            </Flex>
            <Card
              radius={2}
              tone="transparent"
              shadow={1}
              style={{ height: 8, overflow: 'hidden' }}
            >
              <Card
                tone="primary"
                style={{
                  height: '100%',
                  width: `${batchPct}%`,
                  transition: 'width 200ms ease',
                }}
              />
            </Card>
          </Stack>
        )}

        {/* ── Truncation notice ──────────────────────────────────────── */}
        {!loading && isTruncated && (
          <Card padding={3} radius={2} tone="caution" border>
            <Text size={1}>
              {t('state.truncated', {
                shown: assets.length,
                total: totalMatches,
              })}
            </Text>
          </Card>
        )}

        {/* ── Asset list / states ────────────────────────────────────── */}
        {loading ? (
          <Flex padding={6} justify="center" align="center" gap={3}>
            <Spinner />
            <Text muted>{t('state.scanning')}</Text>
          </Flex>
        ) : scanError ? (
          <Card padding={5} radius={2} tone="critical" border>
            <Text align="center">
              {t('state.scan-error', { message: scanError })}
            </Text>
          </Card>
        ) : assets.length === 0 ? (
          <Card padding={5} radius={2} tone="positive" border>
            <Text align="center">{t('state.all-good')}</Text>
          </Card>
        ) : (
          <Stack space={2}>
            {assets.map((asset) => (
              <AssetCard
                key={asset._id}
                asset={asset}
                onProcess={processAsset}
                settings={settings}
              />
            ))}
          </Stack>
        )}
      </Stack>

      {/* ── Confirmation dialog ────────────────────────────────────── */}
      {showConfirm && (
        <Dialog
          id="image-resizer-confirm"
          header={t('confirm.title')}
          onClose={() => setShowConfirm(false)}
          width={1}
          footer={
            <Box padding={3}>
              <Flex gap={2} justify="flex-end">
                <Button
                  text={t('confirm.cancel')}
                  mode="ghost"
                  onClick={() => setShowConfirm(false)}
                />
                <Button
                  text={t('confirm.confirm')}
                  tone="critical"
                  onClick={() => {
                    setShowConfirm(false)
                    processAll()
                  }}
                />
              </Flex>
            </Box>
          }
        >
          <Box padding={4}>
            <Text>{t('confirm.body', { count: actionable })}</Text>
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
            <Stack space={4}>
              <Flex align="center" gap={3}>
                <Switch
                  id="png-to-webp"
                  checked={settings.pngToWebp}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked
                    updateSettings((s) => ({ ...s, pngToWebp: checked }))
                  }}
                />
                <Label htmlFor="png-to-webp" style={{ cursor: 'pointer' }}>
                  {t('settings.png-to-webp')}
                </Label>
              </Flex>
              <Flex align="center" gap={3}>
                <Switch
                  id="tiff-to-jpg"
                  checked={settings.tiffToJpg}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked
                    updateSettings((s) => ({ ...s, tiffToJpg: checked }))
                  }}
                />
                <Label htmlFor="tiff-to-jpg" style={{ cursor: 'pointer' }}>
                  {t('settings.tiff-to-jpg')}
                </Label>
              </Flex>
              <Text size={1} muted>
                {t('settings.apply-hint')}
              </Text>
            </Stack>
          </Box>
        </Dialog>
      )}
    </Container>
  )
}
