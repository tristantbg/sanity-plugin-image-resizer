import type {CustomValidator, SanityClient} from 'sanity'

// ─── types ──────────────────────────────────────────────────────────────────

/** @public */
export interface ImageResizerOptions {
  /** Accepted image MIME types (comma-separated). Default: 'image/jpeg, image/png, image/gif, image/webp' */
  imageAccept?: string
  /** Max file size in bytes. Default: 20 * 1000 * 1000 (20 MB) */
  imageMaxSize?: number
  /** Max image width in pixels. Default: 6000 */
  imageMaxWidth?: number
}

export type Violation = 'format' | 'width' | 'size'
/** `hidden` is an image skipped in an earlier scan: only listed on request */
export type ProcessStatus = 'idle' | 'processing' | 'done' | 'skipped' | 'hidden' | 'error'

/** User-configurable format conversion toggles */
export interface ConversionSettings {
  /** Convert PNG images to WebP */
  pngToWebp: boolean
  /** Convert JPG images to WebP */
  jpgToWebp: boolean
  /** Convert TIFF images to JPG (instead of WebP) */
  tiffToJpg: boolean
}

export const DEFAULT_SETTINGS: ConversionSettings = {
  pngToWebp: false,
  jpgToWebp: false,
  tiffToJpg: false,
}

export interface ImageAsset {
  _id: string
  url: string
  originalFilename: string
  mimeType: string
  size: number
  width: number
  violations: Violation[]
  status: ProcessStatus
  /** Why the asset failed or was skipped */
  error?: string
  /** Post-processing result info */
  newUrl?: string
  newSize?: number
  newWidth?: number
  newFilename?: string
}

// ─── plugin config state ────────────────────────────────────────────────────

const DEFAULTS: Required<ImageResizerOptions> = {
  imageAccept: 'image/jpeg, image/png, image/gif, image/webp',
  imageMaxSize: 20 * 1000 * 1000,
  imageMaxWidth: 6000,
}

/** @public */
export let IMAGE_ACCEPT = DEFAULTS.imageAccept
/** @public */
export let IMAGE_MAX_SIZE = DEFAULTS.imageMaxSize
/** @public */
export let IMAGE_MAX_WIDTH = DEFAULTS.imageMaxWidth

export function applyConfig(options?: ImageResizerOptions) {
  const resolved = {...DEFAULTS, ...options}
  IMAGE_ACCEPT = resolved.imageAccept
  IMAGE_MAX_SIZE = resolved.imageMaxSize
  IMAGE_MAX_WIDTH = resolved.imageMaxWidth
}

// ─── constants ──────────────────────────────────────────────────────────────

/** Sanity API version used by every client call in this plugin */
export const API_VERSION = '2025-02-19'

/** Sanity Image API format parameter for each output MIME type */
export const MIME_FORMAT_MAP: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/** Quality steps to try when the image exceeds the size budget (high → low) */
export const QUALITY_STEPS = [92, 80, 70, 60, 50, 40]

/** Choices for how many images a batch run processes at the same time */
export const CONCURRENCY_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
export const DEFAULT_CONCURRENCY = 3

/** The conversion toggles that decide which assets a scan flags */
type ScanSettings = Pick<ConversionSettings, 'pngToWebp' | 'jpgToWebp'>

// ─── scan rules (single source of truth) ────────────────────────────────────
//
// `buildScanFilter` (server-side GROQ) and `getViolations` (client-side) must
// stay in lock-step: an asset is fetched by the scan *iff* `getViolations`
// would return at least one violation for it. Keep both in this section.
// The one exception is Media Library assets, which only the filter excludes.

/**
 * Builds the GROQ filter predicate selecting assets worth processing.
 *
 * Note: a width that exceeds the cap is intentionally NOT a selection
 * criterion on its own — see `getViolations`.
 *
 * Assets linked from a Media Library (they carry a `media` reference) are left
 * out: replacing one with a local upload would break its link to the library.
 */
export function buildScanFilter(settings: ScanSettings): string {
  const clauses = [`mimeType == "image/tiff"`, `size > ${IMAGE_MAX_SIZE}`]
  if (settings.pngToWebp) clauses.push(`mimeType == "image/png"`)
  if (settings.jpgToWebp) clauses.push(`mimeType == "image/jpeg"`)
  return `!defined(media) && (${clauses.join(' || ')})`
}

/** Checks which resize constraints the asset violates. */
export function getViolations(
  asset: Pick<ImageAsset, 'mimeType' | 'size' | 'width'>,
  settings: ScanSettings,
): Violation[] {
  const v: Violation[] = []
  if (asset.mimeType === 'image/tiff') v.push('format')
  if (settings.pngToWebp && asset.mimeType === 'image/png') v.push('format')
  if (settings.jpgToWebp && asset.mimeType === 'image/jpeg') v.push('format')
  if (asset.size > IMAGE_MAX_SIZE) v.push('size')
  // A width above the cap is only worth acting on when the asset is already
  // being re-encoded for another reason (format or filesize). A wide-but-light
  // image (over IMAGE_MAX_WIDTH yet under IMAGE_MAX_SIZE) is served resized by
  // the Sanity CDN anyway, so re-encoding it in place would be pointless.
  if (asset.width > IMAGE_MAX_WIDTH && v.length > 0) v.push('width')
  return v
}

// ─── image processing ───────────────────────────────────────────────────────

/**
 * Determines the Sanity Image API `fm` parameter for the output,
 * taking user conversion settings into account.
 */
export function outputFormat(inputMimeType: string, settings: ConversionSettings): string {
  if (inputMimeType === 'image/tiff') return settings.tiffToJpg ? 'jpg' : 'webp'
  if (inputMimeType === 'image/png' && settings.pngToWebp) return 'webp'
  if (inputMimeType === 'image/jpeg' && settings.jpgToWebp) return 'webp'
  // Fall back to WebP (not PNG) for unknown/lossless inputs so the output is
  // never *larger* than the source — a PNG fallback would balloon AVIF/HEIC.
  return MIME_FORMAT_MAP[inputMimeType] ?? 'webp'
}

/** Reads a WebP header: animated files start with a `VP8X` chunk whose animation bit is set. */
async function isAnimatedWebp(file: ReadableStream<Uint8Array>): Promise<boolean> {
  const reader = file.getReader()
  const {value} = await reader.read()
  await reader.cancel()
  if (!value) return false
  return String.fromCharCode(...value.subarray(12, 16)) === 'VP8X' && (value[20] & 2) !== 0
}

async function assertAnimationKept(sourceUrl: string, output: Blob): Promise<void> {
  if (await isAnimatedWebp(output.stream())) return
  const source = await fetch(sourceUrl)
  // An error page is not an animated WebP either: without this it would pass.
  if (!source.ok) throw new Error(`Fetch failed (HTTP ${source.status})`)
  if (source.body && (await isAnimatedWebp(source.body))) {
    throw new Error('This animated WebP is too large to re-encode without losing its animation')
  }
}

/**
 * Uses the Sanity Image API to resize/re-encode an image server-side.
 * Appends URL parameters (`w`, `fm`, `q`) and progressively lowers
 * quality until the result fits within `IMAGE_MAX_SIZE`.
 *
 * Past 256 megapixels (width × height × frames) the Image API answers with a
 * static first frame instead of an error. The caller deletes the original, so
 * a lost animation has to throw here.
 */
export async function processImage(
  url: string,
  inputMimeType: string,
  currentWidth: number,
  settings: ConversionSettings,
): Promise<{blob: Blob; outFormat: string}> {
  // `q` does not apply to GIF, so a heavy one only ever "fits" by losing its frames.
  if (inputMimeType === 'image/gif') {
    throw new Error('GIF files cannot be compressed without risking their animation')
  }

  const outFormat = outputFormat(inputMimeType, settings)

  const transformUrl = new URL(url)
  transformUrl.searchParams.set('fm', outFormat)
  transformUrl.searchParams.set('w', String(Math.min(currentWidth, IMAGE_MAX_WIDTH)))

  const maxSizeMB = IMAGE_MAX_SIZE / 1e6

  // PNG is lossless: the `q` parameter has no effect, so stepping through every
  // quality level would just re-download identical bytes. Fetch once instead.
  const qualitySteps = outFormat === 'png' ? [undefined] : QUALITY_STEPS

  // Quality steps are tried one at a time on purpose: each download is
  // large and the first one that fits the budget wins.
  for (const q of qualitySteps) {
    if (q !== undefined) transformUrl.searchParams.set('q', String(q))

    // oxlint-disable-next-line no-await-in-loop -- sequential by design
    const res = await fetch(transformUrl.toString())
    if (!res.ok) throw new Error(`Fetch failed (HTTP ${res.status})`)

    // The header already says it is over budget: don't download the body.
    if (Number(res.headers.get('content-length')) > IMAGE_MAX_SIZE) {
      void res.body?.cancel()
      continue
    }

    // oxlint-disable-next-line no-await-in-loop -- sequential by design
    const blob = await res.blob()
    if (blob.size > IMAGE_MAX_SIZE) continue

    // oxlint-disable-next-line no-await-in-loop -- runs once, right before returning
    if (inputMimeType === 'image/webp') await assertAnimationKept(url, blob)
    return {blob, outFormat}
  }

  throw new Error(`Cannot compress image below ${maxSizeMB} MB`)
}

/**
 * True when re-encoding made the file bigger, so the original should be kept.
 * TIFF is always replaced, whatever the size, because browsers can't display it.
 */
export function isLargerThanOriginal(
  asset: Pick<ImageAsset, 'mimeType' | 'size'>,
  newSize: number,
): boolean {
  return asset.mimeType !== 'image/tiff' && newSize > asset.size
}

// ─── skipped images ─────────────────────────────────────────────────────────

const KV_SKIPPED_KEY = 'image-resizer-skipped'

/**
 * Identifies a skip: the image plus the plugin options it was skipped under, so
 * changing an option offers the image again. The conversion toggles are left
 * out because only → WebP conversions can skip, and turning one off already
 * stops flagging the image.
 */
export function skipKey(assetId: string): string {
  return `${assetId}|${IMAGE_MAX_SIZE}|${IMAGE_MAX_WIDTH}`
}

/** Reads the `skipKey`s of every image skipped in this browser. */
export function loadSkipped(): Set<unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KV_SKIPPED_KEY) ?? '[]')
    if (Array.isArray(parsed)) return new Set(parsed)
  } catch {
    // ignore corrupt data
  }
  return new Set()
}

/** Leaves an image out of the next scans, until a plugin option changes. */
export function rememberSkipped(assetId: string): void {
  try {
    const skipped = loadSkipped().add(skipKey(assetId))
    localStorage.setItem(KV_SKIPPED_KEY, JSON.stringify([...skipped]))
  } catch {
    // Storage full or blocked: the image is simply listed again next time
  }
}

/**
 * Turns scan results into list entries: up to `limit` images to process, then
 * the ones skipped earlier.
 */
export function toImageAssets(
  raw: Omit<ImageAsset, 'violations' | 'status'>[],
  skipped: Set<unknown>,
  settings: ScanSettings,
  limit: number,
): ImageAsset[] {
  const assets = raw.map((a): ImageAsset =>
    Object.assign(a, {
      violations: getViolations(a, settings),
      status: skipped.has(skipKey(a._id)) ? ('hidden' as const) : ('idle' as const),
    }),
  )
  return [
    ...assets.filter((a) => a.status === 'idle').slice(0, limit),
    ...assets.filter((a) => a.status === 'hidden'),
  ]
}

// ─── reference re-linking ────────────────────────────────────────────────────

/** A patch value that replaces a reference while preserving its other keys. */
interface RefPatchValue {
  _type: 'reference'
  _ref: string
  [key: string]: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Recursively traverses a document tree and collects every path where a
 * reference points to `oldId` — both `asset._ref` image/file fields and bare
 * `_type: 'reference'` objects (e.g. inside `media.tag` arrays).
 *
 * Returns a flat `{ path: replacementValue }` map compatible with
 * `client.patch().set()`. Replacement values spread the original reference so
 * `_key`, `_weak` and `_strengthenOnPublish` are preserved — only `_ref`
 * changes. Traversal never short-circuits, so an object with several nested
 * references is fully covered.
 */
export function buildReplacementPatch(
  obj: unknown,
  oldId: string,
  newId: string,
  path = '',
): Record<string, RefPatchValue> {
  const result: Record<string, RefPatchValue> = {}
  if (!isRecord(obj)) return result

  if (Array.isArray(obj)) {
    obj.forEach((item, i) => {
      const key =
        item && typeof item === 'object' && typeof item._key === 'string'
          ? `_key=="${item._key}"`
          : String(i)
      const childPath = path ? `${path}[${key}]` : `[${key}]`
      Object.assign(result, buildReplacementPatch(item, oldId, newId, childPath))
    })
    return result
  }

  const record = obj

  // Image/file field: { asset: { _ref } } — replace just the asset ref,
  // keeping any hotspot/crop/alt siblings on the parent object intact.
  const assetRef = isRecord(record.asset) ? record.asset : undefined
  if (assetRef && assetRef._ref === oldId) {
    const assetPath = path ? `${path}.asset` : 'asset'
    result[assetPath] = {...assetRef, _type: 'reference', _ref: newId}
  }

  // Bare reference object — replace the whole node (a reference has no nested
  // document references to recurse into).
  if (record._type === 'reference' && record._ref === oldId) {
    result[path || '_ref'] = {...record, _type: 'reference', _ref: newId}
    return result
  }

  // Recurse into all user keys (skip `asset`, already handled above).
  for (const key of Object.keys(record)) {
    if (key.startsWith('_')) continue
    if (key === 'asset' && assetRef?._ref === oldId) continue
    const childPath = path ? `${path}.${key}` : key
    Object.assign(result, buildReplacementPatch(record[key], oldId, newId, childPath))
  }

  return result
}

// ─── asset metadata ──────────────────────────────────────────────────────────

/**
 * Metadata fields to preserve when replacing an image asset.
 * Covers built-in Sanity asset fields and sanity-plugin-media tags.
 */
const ASSET_METADATA_FIELDS = [
  'title',
  'description',
  'altText',
  'creditLine',
  'source',
  'opt',
] as const

/**
 * Copies user-editable metadata (title, description, alt text, credit,
 * source, and opt.media.tags) from the old asset to the new one.
 */
export async function copyAssetMetadata(
  client: SanityClient,
  oldAssetId: string,
  newAssetId: string,
): Promise<void> {
  const projection = ASSET_METADATA_FIELDS.join(', ')
  const oldMeta = await client.fetch(`*[_id == $id][0]{ ${projection} }`, {
    id: oldAssetId,
  })
  if (!oldMeta) return

  // Build a flat patch with only the fields that actually exist
  const patch: Record<string, unknown> = {}
  for (const field of ASSET_METADATA_FIELDS) {
    if (oldMeta[field] !== undefined && oldMeta[field] !== null) {
      patch[field] = oldMeta[field]
    }
  }

  if (Object.keys(patch).length > 0) {
    await client.patch(newAssetId).set(patch).commit()
  }
}

// ─── validation ─────────────────────────────────────────────────────────────

/**
 * Checks the accepted types and the size budget. Width alone is fine: the CDN
 * serves a wide-but-light image resized, and the tool does not flag it either.
 *
 * @public
 */
export const validateImageSize: CustomValidator = async (value: any, context) => {
  if (!value?.asset?._ref) return true

  const client = context.getClient({apiVersion: API_VERSION})
  const asset = await client.fetch(`*[_id == $id][0]{ size, mimeType }`, {id: value.asset._ref})

  if (!asset) return true

  const allowedMimeTypes = IMAGE_ACCEPT.split(',').map((s) => s.trim())
  if (asset.mimeType && !allowedMimeTypes.includes(asset.mimeType)) {
    return `File type "${asset.mimeType}" is not allowed. Accepted types: ${allowedMimeTypes.join(', ')}`
  }

  if (asset.size && asset.size > IMAGE_MAX_SIZE) {
    const sizeMB = (asset.size / 1e6).toFixed(1)
    const maxMB = (IMAGE_MAX_SIZE / 1e6).toFixed(0)
    return `Image size (${sizeMB}MB) exceeds the maximum of ${maxMB}MB`
  }

  return true
}
