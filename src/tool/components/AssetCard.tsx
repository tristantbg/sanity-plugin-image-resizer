import {Badge, Box, Button, Card, Flex, Spinner, Stack, Text} from '@sanity/ui'
import {memo} from 'react'
import {useTranslation} from 'sanity/i18n'

import {
  type ImageAsset,
  type ProcessStatus,
  type ToolSettings,
  type Violation,
  isUnprocessable,
} from '../../helpers'
import {imageResizerLocaleNamespace} from '../../i18n'

/** Builds a human-readable label for the format violation badge. */
function formatViolationLabel(
  asset: ImageAsset,
  settings: ToolSettings,
  t: (key: string) => string,
): string {
  const parts: string[] = []
  if (asset.mimeType === 'image/tiff') {
    parts.push(settings.tiffToJpg ? t('violation.tiff-to-jpg') : t('violation.tiff-to-webp'))
  }
  if (settings.pngToWebp && asset.mimeType === 'image/png') {
    parts.push(t('violation.png-to-webp'))
  }
  if (settings.jpgToWebp && asset.mimeType === 'image/jpeg') {
    parts.push(t('violation.jpg-to-webp'))
  }
  return parts.join(', ')
}

/** Displays a caution badge indicating which constraint was violated. */
function ViolationBadge({
  asset,
  type,
  settings,
}: {
  asset: ImageAsset
  type: Violation
  settings: ToolSettings
}) {
  const {t} = useTranslation(imageResizerLocaleNamespace)
  let label: string
  if (type === 'format') {
    label = formatViolationLabel(asset, settings, t)
  } else if (type === 'width') {
    label = t('violation.width', {maxWidth: settings.imageMaxWidth})
  } else {
    label = t('violation.size', {maxSize: settings.imageMaxSize / 1e6})
  }
  return (
    <Badge tone="caution" fontSize={1}>
      {label}
    </Badge>
  )
}

/** Resolves the visual tone for an asset card based on its processing status. */
function statusTone(status: ProcessStatus) {
  const map: Record<ProcessStatus, 'positive' | 'critical' | 'primary' | 'default'> = {
    done: 'positive',
    error: 'critical',
    processing: 'primary',
    skipped: 'default',
    hidden: 'default',
    idle: 'default',
  }
  return map[status]
}

/** Renders a single asset row with thumbnail, info, badges and action button. */
function AssetCardComponent({
  asset,
  onProcess,
  settings,
  disabled,
}: {
  asset: ImageAsset
  onProcess: (asset: ImageAsset) => void
  settings: ToolSettings
  /** Set during a batch run, whose queue already includes this asset */
  disabled: boolean
}) {
  const {t} = useTranslation(imageResizerLocaleNamespace)
  const name = asset.originalFilename || asset._id
  const note = asset.error || (asset.status === 'hidden' ? t('asset.skipped-earlier') : undefined)
  const isDone = asset.status === 'done' && Boolean(asset.newUrl)
  const thumbUrl = isDone ? asset.newUrl! : asset.url
  const sizeReduction =
    isDone && asset.newSize != null ? Math.round((1 - asset.newSize / asset.size) * 100) : null

  return (
    <Card tone={statusTone(asset.status)} padding={3} radius={3} border>
      <Flex gap={3} align="center">
        {/* Thumbnail — 64×64 with 2× source for retina */}
        <Card
          radius={2}
          overflow="hidden"
          tone="transparent"
          border
          style={{width: 64, height: 64, flexShrink: 0}}
        >
          <img
            src={`${thumbUrl}?w=128&h=128&fit=crop&auto=format`}
            alt=""
            loading="lazy"
            decoding="async"
            style={{
              display: 'block',
              width: 64,
              height: 64,
              objectFit: 'cover',
            }}
          />
        </Card>

        {/* File info + violation badges */}
        <Stack gap={2} flex={1} style={{minWidth: 0}}>
          <Box style={{width: '100%', minWidth: 0}}>
            <Text size={1} weight="semibold" textOverflow="ellipsis">
              {isDone ? asset.newFilename || name : name}
            </Text>
          </Box>
          {isDone ? (
            <>
              <Text size={1} muted style={{wordBreak: 'break-word'}}>
                {t('asset.summary-done', {
                  oldSize: (asset.size / 1e6).toFixed(1),
                  newSize: (asset.newSize! / 1e6).toFixed(1),
                  reduction:
                    sizeReduction !== null && sizeReduction > 0
                      ? t('asset.reduction', {percent: sizeReduction})
                      : '',
                  width: asset.newWidth,
                })}
              </Text>
              {asset.newWidth != null && asset.newWidth < asset.width && (
                <Flex gap={2} wrap="wrap">
                  <Badge tone="positive" fontSize={1}>
                    {t('asset.width-reduced', {
                      oldWidth: asset.width,
                      newWidth: asset.newWidth,
                    })}
                  </Badge>
                </Flex>
              )}
            </>
          ) : (
            <>
              <Flex gap={2} wrap="wrap">
                {asset.violations.map((v) => (
                  <ViolationBadge key={v} asset={asset} type={v} settings={settings} />
                ))}
              </Flex>
              <Text size={1} muted style={{wordBreak: 'break-word'}}>
                {t('asset.summary', {
                  size: (asset.size / 1e6).toFixed(1),
                  width: asset.width,
                })}
              </Text>
            </>
          )}
          {note && (
            <Text size={1} weight="medium" style={{wordBreak: 'break-word'}}>
              {note}
            </Text>
          )}
        </Stack>

        {/* Action button — contextual per status */}
        <Box style={{flexShrink: 0}}>
          {asset.status === 'idle' && (
            <Button
              text={t('asset.process')}
              aria-label={t('asset.process-label', {name})}
              disabled={disabled}
              mode="ghost"
              tone="primary"
              onClick={() => onProcess(asset)}
            />
          )}
          {asset.status === 'processing' && <Spinner />}
          {asset.status === 'done' && (
            <Badge tone="positive" fontSize={1}>
              {t('asset.done')}
            </Badge>
          )}
          {(asset.status === 'skipped' || asset.status === 'hidden') && (
            <Flex gap={2} align="center">
              <Badge fontSize={1}>{t('asset.skipped')}</Badge>
              {!isUnprocessable(asset.mimeType) && (
                <Button
                  text={t('asset.retry')}
                  aria-label={t('asset.retry-label', {name})}
                  disabled={disabled}
                  mode="ghost"
                  onClick={() => onProcess(asset)}
                />
              )}
            </Flex>
          )}
          {asset.status === 'error' && (
            <Button
              text={t('asset.retry')}
              aria-label={t('asset.retry-label', {name})}
              disabled={disabled}
              mode="ghost"
              tone="critical"
              onClick={() => onProcess(asset)}
            />
          )}
        </Box>
      </Flex>
    </Card>
  )
}

/**
 * Memoised so a status change on one asset doesn't re-render every other row
 * in the list (the batch loop updates assets one at a time).
 */
export const AssetCard = memo(AssetCardComponent)
