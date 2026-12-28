import assert from 'node:assert/strict'
import {afterEach, mock, test} from 'node:test'

import {
  applyConfig,
  buildScanFilter,
  formatSize,
  isLargerThanOriginal,
  loadSettings,
  loadSkipped,
  PermanentError,
  processImage,
  rememberSkipped,
  saveSetting,
  skipKey,
  toImageAssets,
  validateImageSize,
} from '../src/helpers.ts'

const URL_ = 'https://cdn.sanity.io/images/p/d/abc-8000x4500.jpg'
const BUDGET = 1000

applyConfig({imageMaxSize: BUDGET})
const SETTINGS = loadSettings()
const jpg = (_id) => ({_id, mimeType: 'image/jpeg'})
afterEach(() => mock.restoreAll())

/** Minimal WebP header; the animation bit lives in byte 20 of a `VP8X` file. */
function webp(animated) {
  const bytes = new Uint8Array(32)
  bytes.set(new TextEncoder().encode('RIFF____WEBPVP8X'))
  bytes[20] = animated ? 2 : 0
  return bytes
}

test('steps quality down without downloading bodies that are over budget', async () => {
  const sizes = {92: 3000, 80: 2000, 70: 900}
  const downloaded = []
  mock.method(globalThis, 'fetch', async (url) => {
    const q = new URL(url).searchParams.get('q')
    const res = new Response(new Uint8Array(sizes[q]), {headers: {'content-length': sizes[q]}})
    const blob = res.blob.bind(res)
    res.blob = () => {
      downloaded.push(q)
      return blob()
    }
    return res
  })

  const {blob} = await processImage(URL_, 'image/jpeg', 8000, SETTINGS)

  assert.equal(blob.size, 900)
  assert.deepEqual(downloaded, ['70'])
})

test('still steps down when the response has no content-length', async () => {
  const sizes = {92: 3000, 80: 900}
  mock.method(globalThis, 'fetch', async (url) => {
    return new Response(new Uint8Array(sizes[new URL(url).searchParams.get('q')]))
  })

  const {blob} = await processImage(URL_, 'image/jpeg', 8000, SETTINGS)

  assert.equal(blob.size, 900)
})

test('refuses GIFs instead of flattening them to one frame', async () => {
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(1)))

  await assert.rejects(processImage(URL_, 'image/gif', 800, SETTINGS), /animation/)
  assert.equal(fetchMock.mock.callCount(), 0)
})

for (const [source, output, rejects] of [
  [true, false, true],
  [true, true, false],
  [false, false, false],
]) {
  test(`WebP: animated source=${source}, animated output=${output}`, async () => {
    mock.method(globalThis, 'fetch', async (url) => {
      return new Response(webp(new URL(url).searchParams.has('fm') ? output : source))
    })
    const run = processImage(URL_, 'image/webp', 800, SETTINGS)

    if (rejects) await assert.rejects(run, /animation/)
    else assert.equal((await run).outFormat, 'webp')
  })
}

test('WebP: rejects when the source cannot be checked for animation', async () => {
  mock.method(globalThis, 'fetch', async (url) => {
    return new URL(url).searchParams.has('fm')
      ? new Response(webp(false))
      : new Response('Service unavailable, try again', {status: 503})
  })

  await assert.rejects(processImage(URL_, 'image/webp', 800, SETTINGS), /HTTP 503/)
})

for (const [mimeType, newSize, expected] of [
  ['image/jpeg', 101, true],
  ['image/png', 101, true],
  ['image/jpeg', 100, false],
  ['image/jpeg', 99, false],
  ['image/tiff', 101, false],
]) {
  test(`100-byte ${mimeType} re-encoded to ${newSize} bytes: larger=${expected}`, () => {
    assert.equal(isLargerThanOriginal({mimeType, size: 100}, newSize), expected)
  })
}

test('scan filter leaves out Media Library assets whatever the reason they match', () => {
  assert.equal(
    buildScanFilter({...SETTINGS, pngToWebp: true, jpgToWebp: true}),
    `!defined(media) && (mimeType == "image/tiff" || size > ${BUDGET} || mimeType == "image/png" || mimeType == "image/jpeg")`,
  )
})

for (const {name, asset, expected} of [
  {
    name: 'accepts a wide but light image',
    asset: {mimeType: 'image/jpeg', size: BUDGET, width: 9000},
    expected: /^true$/,
  },
  {
    name: 'rejects a heavy image',
    asset: {mimeType: 'image/jpeg', size: BUDGET + 1, width: 100},
    expected: /Image size/,
  },
  {
    name: 'rejects a type that is not accepted',
    asset: {mimeType: 'image/tiff', size: 1, width: 1},
    expected: /not allowed/,
  },
]) {
  test(`validateImageSize ${name}`, async () => {
    const context = {getClient: () => ({fetch: async () => asset})}
    const result = await validateImageSize({asset: {_ref: 'image-a'}}, context)

    assert.match(JSON.stringify(result), expected)
  })
}

/** Replaces the browser storage; pass `setItem` to simulate a failing one. */
function stubStorage(initial, setItem) {
  const data = new Map(initial)
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: setItem ?? ((key, value) => data.set(key, value)),
  }
  Object.defineProperty(globalThis, 'localStorage', {value: storage, configurable: true})
}

test('remembers every skipped image across scans', () => {
  stubStorage()
  rememberSkipped(jpg('image-a'), SETTINGS, 'larger')
  rememberSkipped(jpg('image-b'), SETTINGS, 'too heavy')

  const skipped = loadSkipped()

  assert.equal(skipped.get(skipKey(jpg('image-a'), SETTINGS)), 'larger')
  assert.equal(skipped.get(skipKey(jpg('image-b'), SETTINGS)), 'too heavy')
  assert.equal(skipped.has(skipKey(jpg('image-c'), SETTINGS)), false)
})

for (const changed of [
  {imageMaxSize: BUDGET + 1},
  {imageMaxWidth: 3000},
  {jpgToWebp: true},
  {qualitySteps: [60, 30]},
]) {
  test(`offers a skipped image again once ${Object.keys(changed)[0]} changes`, (t) => {
    t.after(() => applyConfig({imageMaxSize: BUDGET}))
    stubStorage()
    rememberSkipped(jpg('image-a'), SETTINGS, 'too heavy')

    applyConfig({imageMaxSize: BUDGET, ...changed})
    assert.equal(loadSkipped().has(skipKey(jpg('image-a'), loadSettings())), false)

    applyConfig({imageMaxSize: BUDGET})
    assert.equal(loadSkipped().has(skipKey(jpg('image-a'), loadSettings())), true)
  })
}

test('a GIF stays left out whatever setting changes', (t) => {
  t.after(() => applyConfig({imageMaxSize: BUDGET}))
  stubStorage()
  const gif = {_id: 'image-g', mimeType: 'image/gif'}
  rememberSkipped(gif, SETTINGS, 'GIF')

  applyConfig({imageMaxSize: BUDGET + 1, imageMaxWidth: 3000, qualitySteps: [60, 30]})

  assert.equal(loadSkipped().has(skipKey(gif, loadSettings())), true)
})

test('still hides the images skipped by a version that saved a plain list of keys', () => {
  const settings = {...SETTINGS, jpgToWebp: true}
  stubStorage([['image-resizer-skipped', `["image-a|${BUDGET}|6000"]`]])

  assert.equal(loadSkipped().has(skipKey(jpg('image-a'), settings)), true)

  rememberSkipped(jpg('image-b'), settings, 'larger')
  assert.equal(loadSkipped().has(skipKey(jpg('image-a'), settings)), true)
})

for (const [name, mimeType, response, permanent] of [
  ['a GIF is a permanent failure', 'image/gif', null, true],
  [
    'an image that never fits the size limit is a permanent failure',
    'image/jpeg',
    new Uint8Array(BUDGET + 1),
    true,
  ],
  ['a failed download is not a permanent failure', 'image/jpeg', 503, false],
]) {
  test(name, async () => {
    mock.method(globalThis, 'fetch', async () =>
      typeof response === 'number' ? new Response('', {status: response}) : new Response(response),
    )

    const error = await processImage(URL_, mimeType, 800, SETTINGS).catch((err) => err)

    assert.equal(error instanceof PermanentError, permanent)
  })
}

for (const corrupt of ['not json', '3', 'null']) {
  test(`treats corrupt skipped data as empty: ${corrupt}`, () => {
    stubStorage([['image-resizer-skipped', corrupt]])

    assert.equal(loadSkipped().size, 0)
  })
}

test('a full storage does not make a skip fail', () => {
  stubStorage([], () => {
    throw new Error('QuotaExceededError')
  })

  assert.doesNotThrow(() => rememberSkipped(jpg('image-a'), SETTINGS, 'larger'))
  assert.doesNotThrow(() => saveSetting('concurrency', 5))
})

test('lists images skipped earlier after the pending ones, without using up the limit', () => {
  const png = (_id) => ({_id, mimeType: 'image/png', size: 1, width: 1})
  const settings = {...SETTINGS, pngToWebp: true}
  const skipped = new Map([
    [skipKey(png('image-a'), settings), 'larger'],
    [skipKey(png('image-c'), settings), null],
  ])

  const assets = toImageAssets(
    ['image-a', 'image-b', 'image-c', 'image-d', 'image-e'].map(png),
    skipped,
    settings,
    2,
  )

  assert.deepEqual(
    assets.map((a) => [a._id, a.status, a.violations, a.error]),
    [
      ['image-b', 'idle', ['format'], undefined],
      ['image-d', 'idle', ['format'], undefined],
      ['image-a', 'hidden', ['format'], 'larger'],
      ['image-c', 'hidden', ['format'], undefined],
    ],
  )
})

test('an editor choice only applies to the settings the plugin opens to editors', (t) => {
  t.after(() => applyConfig({imageMaxSize: BUDGET}))
  stubStorage([
    ['image-resizer-settings', JSON.stringify({pngToWebp: true, concurrency: 99, imageMaxSize: 5})],
  ])

  applyConfig({jpgToWebp: true, concurrency: 2, editorSettings: ['pngToWebp', 'concurrency']})

  assert.deepEqual(loadSettings(), {
    imageMaxSize: 20e6, // saved, but not open to editors
    imageMaxWidth: 6000,
    pngToWebp: true, // saved and open to editors
    jpgToWebp: true, // plugin option
    tiffToJpg: false,
    concurrency: 2, // saved value is not a valid choice
  })
})

test('saves only the setting the editor changed', (t) => {
  t.after(() => applyConfig({imageMaxSize: BUDGET}))
  stubStorage([['image-resizer-settings', 'not json']])
  applyConfig({editorSettings: ['imageMaxSize', 'tiffToJpg']})

  saveSetting('imageMaxSize', 5e6)
  saveSetting('tiffToJpg', true)

  assert.equal(
    localStorage.getItem('image-resizer-settings'),
    '{"imageMaxSize":5000000,"tiffToJpg":true}',
  )
  // The untouched ones keep following the plugin options
  applyConfig({pngToWebp: true, editorSettings: ['imageMaxSize', 'tiffToJpg', 'pngToWebp']})
  assert.deepEqual(loadSettings(), {
    ...loadSettings(),
    imageMaxSize: 5e6,
    tiffToJpg: true,
    pngToWebp: true,
  })
})

test('tries the configured quality steps only', async (t) => {
  t.after(() => applyConfig({imageMaxSize: BUDGET}))
  applyConfig({imageMaxSize: BUDGET, qualitySteps: [85, 75]})
  const tried = []
  mock.method(globalThis, 'fetch', async (url) => {
    tried.push(new URL(url).searchParams.get('q'))
    return new Response(new Uint8Array(BUDGET + 1))
  })

  await assert.rejects(processImage(URL_, 'image/jpeg', 800, loadSettings()), /Cannot compress/)
  assert.deepEqual(tried, ['85', '75'])
})

test('formatSize shows KB below 1 MB and MB from there', () => {
  assert.equal(formatSize(37382), '37 KB')
  assert.equal(formatSize(999_499), '999 KB')
  assert.equal(formatSize(999_500), '1.0 MB')
  assert.equal(formatSize(2_340_000), '2.3 MB')
  assert.equal(formatSize(37382, true), '37.4 KB')
  assert.equal(formatSize(2_340_000, true), '2.34 MB')
})
