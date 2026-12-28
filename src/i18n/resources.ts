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
  /** Button that retries every skipped image, including those skipped earlier ({{count}} = number of them) */
  'action.retry-skipped': 'Retry skipped ({{count}})',
  /** Button that stops the batch once the {{count}} images in progress are finished */
  'action.finish-ongoing': 'Stop after current ({{count}})',
  /** Same button once clicked, while the last {{count}} images finish */
  'action.stopping': 'Stopping… {{count}} left',
  /** Accessible label for the icon-only settings button */
  'action.settings': 'Settings',

  // ── Status filter ───────────────────────────────────────────────────────
  /** Shows every asset except those skipped earlier ({{count}} = number) */
  'status.all': 'All {{count}}',
  /** Shows pending assets only */
  'status.pending': '{{count}} pending',
  /** Shows assets being processed only */
  'status.processing': '{{count}} processing',
  /** Shows processed assets only */
  'status.done': '{{count}} done',
  /** Shows assets kept as they are: re-encoding made them larger, or cannot work */
  'status.skipped': '{{count}} skipped',
  /** Shows assets skipped in an earlier scan (larger once re-encoded, or impossible to re-encode), which are left out of the list */
  'status.hidden': '{{count}} skipped earlier',
  /** Shows failed assets only */
  'status.failed': '{{count}} failed',

  // ── Totals ──────────────────────────────────────────────────────────────
  /** Aggregate size of all flagged assets ({{size}} includes its unit, e.g. "12.4 MB" or "640 KB") */
  'totals.flagged': '{{size}} flagged across {{count}} assets',
  /** Space reclaimed so far ({{size}} includes its unit) */
  'totals.reclaimed': '{{size}} reclaimed',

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
  'settings.title': 'Settings',
  /** PNG → WebP toggle label */
  'settings.png-to-webp': 'Convert PNG → WebP',
  /** JPG → WebP toggle label */
  'settings.jpg-to-webp': 'Convert JPG → WebP',
  /** TIFF → JPG toggle label */
  'settings.tiff-to-jpg': 'Convert TIFF → JPG (instead of WebP)',
  /** Label of the field that sets the max file size, in MB */
  'settings.max-size': 'Max file size (MB)',
  /** Label of the field that sets the max width, in pixels */
  'settings.max-width': 'Max width (px)',
  /** Hint below the toggles and the limit fields */
  'settings.apply-hint': 'The list updates as soon as you change a conversion or a limit.',
  /** Label of the select that sets how many images a batch processes in parallel */
  'settings.concurrency': 'Images processed at the same time',
  /** Hint below the concurrency label */
  'settings.concurrency-hint': 'Higher is faster but uses more memory and bandwidth.',

  // ── Confirmation dialog ─────────────────────────────────────────────────
  /** Confirm dialog header */
  'confirm.title': 'Process all images?',
  /** Confirm dialog header when retrying the skipped images */
  'confirm.title-retry': 'Retry skipped images?',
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
  /** Asset size summary ({{size}} includes its unit, e.g. "37 KB" or "2.3 MB") */
  'asset.summary': '{{size}} — {{width}}px wide',
  /** Asset done summary ({{oldSize}} and {{newSize}} include their unit) */
  'asset.summary-done': '{{oldSize}} → {{newSize}}{{reduction}} — {{width}}px wide',
  /** Reduction percentage shown after size (e.g. " (−32%)") */
  'asset.reduction': ' (−{{percent}}%)',
  /** Width reduction badge ({{oldWidth}}px → {{newWidth}}px) */
  'asset.width-reduced': '{{oldWidth}}px → {{newWidth}}px',
  /** Skip message when the re-encoded file is larger ({{newSize}} and {{oldSize}} include their unit) */
  'asset.skip-not-smaller':
    'Skipped: re-encoded file ({{newSize}}) is larger than the original ({{oldSize}}).',
  /** Shown on an asset skipped in an earlier scan, when the reason was not saved */
  'asset.skipped-earlier': 'Skipped earlier: the re-encoded file was larger than the original.',
  /** Warning when the old asset is still referenced and could not be deleted */
  'asset.refs-remaining':
    'Replaced, but the original asset is still referenced and was kept to avoid broken links.',
  /** Process button */
  'asset.process': 'Process',
  /** Accessible label of the process button ({{name}} = file name) */
  'asset.process-label': 'Process {{name}}',
  /** Done badge */
  'asset.done': 'Done',
  /** Skipped badge */
  'asset.skipped': 'Skipped',
  /** Retry button */
  'asset.retry': 'Retry',
  /** Accessible label of the retry button ({{name}} = file name) */
  'asset.retry-label': 'Retry {{name}}',
}
