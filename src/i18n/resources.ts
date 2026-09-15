export default {
  // ── Tool ────────────────────────────────────────────────────────────────
  /** Tool title shown in the Studio sidebar */
  'tool.title': 'Image Resizer',

  // ── Header ──────────────────────────────────────────────────────────────
  /** Main heading on the tool page */
  'header.title': 'Image Resizer',
  /** Description below the heading ({{maxWidth}} = pixel limit, {{maxSize}} = MB limit) */
  'header.description':
    'Converts TIFF images to WebP. Resizes/compresses oversized images to fit within {{maxWidth}}px / {{maxSize}} MB.',

  // ── Actions ─────────────────────────────────────────────────────────────
  /** Refresh button label */
  'action.refresh': 'Refresh',
  /** Process-all button label ({{count}} = number of pending assets) */
  'action.process-all': 'Process All ({{count}})',
  /** Label for the button that stops processing (with live count) */
  'action.finish-ongoing': 'Finish ongoing tasks ({{count}})',
  /** Accessible label for the icon-only settings button */
  'action.settings': 'Conversion settings',

  // ── Status badges ───────────────────────────────────────────────────────
  /** Pending badge ({{count}} = number) */
  'status.pending': '{{count}} pending',
  /** Processing badge */
  'status.processing': '{{count}} processing',
  /** Done badge */
  'status.done': '{{count}} done',
  /** Failed badge */
  'status.failed': '{{count}} failed',

  // ── Totals ──────────────────────────────────────────────────────────────
  /** Aggregate size of all flagged assets ({{size}} MB across {{count}} assets) */
  'totals.flagged': '{{size}} MB flagged across {{count}} assets',
  /** Space reclaimed so far ({{size}} MB) */
  'totals.reclaimed': '{{size}} MB reclaimed',

  // ── Batch progress ──────────────────────────────────────────────────────
  /** Live batch progress ({{done}} of {{total}}) */
  'progress.batch': 'Processing {{done}} / {{total}}',

  // ── Empty / loading / error states ──────────────────────────────────────
  /** Shown while scanning assets */
  'state.scanning': 'Scanning assets…',
  /** Shown when no violating assets are found */
  'state.all-good': 'All images meet the requirements.',
  /** Shown when the scan query itself fails ({{message}} = error detail) */
  'state.scan-error': 'Could not scan assets: {{message}}',
  /** Shown when results were capped ({{shown}} of {{total}}) */
  'state.truncated':
    'Showing the {{shown}} largest of {{total}} flagged assets. Process and refresh to load more.',

  // ── Settings dialog ─────────────────────────────────────────────────────
  /** Settings dialog header */
  'settings.title': 'Conversion Settings',
  /** PNG → WebP toggle label */
  'settings.png-to-webp': 'Convert PNG → WebP',
  /** JPG → WebP toggle label */
  'settings.jpg-to-webp': 'Convert JPG → WebP',
  /** TIFF → JPG toggle label */
  'settings.tiff-to-jpg': 'Convert TIFF → JPG (instead of WebP)',
  /** Hint below toggles */
  'settings.apply-hint': 'Changes apply on next Refresh.',

  // ── Confirmation dialog ─────────────────────────────────────────────────
  /** Confirm dialog header */
  'confirm.title': 'Process all images?',
  /** Confirm dialog body ({{count}} = number of assets) */
  'confirm.body':
    'This will re-encode and permanently delete {{count}} original asset(s), replacing every reference. This cannot be undone.',
  /** Confirm button */
  'confirm.confirm': 'Process all',
  /** Cancel button */
  'confirm.cancel': 'Cancel',

  // ── Navigation guard ────────────────────────────────────────────────────
  /** Confirm dialog shown when navigating away during processing */
  'nav.confirm-leave':
    'Image processing is in progress ({{count}}). Leaving now may cause data loss. Are you sure?',

  // ── Asset card ──────────────────────────────────────────────────────────
  /** Violation badge: TIFF → WebP */
  'violation.tiff-to-webp': 'TIFF → WebP',
  /** Violation badge: TIFF → JPG */
  'violation.tiff-to-jpg': 'TIFF → JPG',
  /** Violation badge: PNG → WebP */
  'violation.png-to-webp': 'PNG → WebP',
  /** Violation badge: JPG → WebP */
  'violation.jpg-to-webp': 'JPG → WebP',
  /** Violation badge: exceeds max width ({{maxWidth}} = pixel limit) */
  'violation.width': '> {{maxWidth}}px',
  /** Violation badge: exceeds max size ({{maxSize}} = MB limit) */
  'violation.size': '> {{maxSize}} MB',
  /** Asset size summary ({{size}} MB — {{width}}px wide) */
  'asset.summary': '{{size}} MB — {{width}}px wide',
  /** Asset done summary ({{oldSize}} MB → {{newSize}} MB — {{width}}px wide) */
  'asset.summary-done': '{{oldSize}} MB → {{newSize}} MB{{reduction}} — {{width}}px wide',
  /** Reduction percentage shown after size (e.g. " (−32%)") */
  'asset.reduction': ' (−{{percent}}%)',
  /** Width reduction badge ({{oldWidth}}px → {{newWidth}}px) */
  'asset.width-reduced': '{{oldWidth}}px → {{newWidth}}px',
  /** Skip message when the re-encoded file is not smaller ({{newSize}}, {{oldSize}} MB) */
  'asset.skip-not-smaller':
    'Skipped: re-encoded file ({{newSize}} MB) is not smaller than the original ({{oldSize}} MB).',
  /** Warning when the old asset is still referenced and could not be deleted */
  'asset.refs-remaining':
    'Replaced, but the original asset is still referenced and was kept to avoid broken links.',
  /** Process button */
  'asset.process': 'Process',
  /** Done badge */
  'asset.done': 'Done',
  /** Retry button */
  'asset.retry': 'Retry',
}
