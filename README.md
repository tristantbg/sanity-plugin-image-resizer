# sanity-plugin-image-resizer

> This is a **Sanity Studio v6 (6.25+) and v7** plugin.

Batch-resize image assets in your Sanity dataset. Scans all `sanity.imageAsset` documents for assets worth optimising (TIFF format, or files over the size budget) and lets editors resize, compress and convert them in-place — re-encoding via the Sanity Image API, uploading the resized version, re-linking all references atomically and cleaning up the old asset.

## Features

- **Format conversion** — TIFF → WebP (or JPG), optional PNG → WebP and JPG → WebP
- **Smart resize** — caps over-wide images to a max width, but only when the asset is already being re-encoded (a wide-yet-light image is served resized by the CDN, so it is skipped)
- **Compress** — progressively lowers quality until the file fits within the size budget
- **Batch processing** — process all flagged assets in parallel (1 to 10 at the same time), with a confirmation step, live progress bar and reclaimed-space totals
- **Status filter** — show only the pending, processing, done, skipped or failed assets
- **Animation-safe** — GIFs over the size budget are listed but never re-encoded, because the Image API can silently reduce a large animation to its first frame
- **Never larger** — a JPG or PNG whose converted version would be bigger is skipped and the original is kept
- **Media Library aware** — images linked from a Sanity Media Library are left out of the scan, so their link is never broken
- **Atomic reference patching** — re-links every referencing document in a single transaction and only deletes the original once it is no longer referenced (so links can never be orphaned)
- **Configurable** — override accepted types, max size and max width from plugin config
- **Validation helper** — export a `validateImageSize` custom validator for your schemas

## Installation

```sh
npm install sanity-plugin-image-resizer
```

## Usage

Add it as a plugin in `sanity.config.ts` (or .js):

```ts
import {defineConfig} from 'sanity'
import {imageResizerPlugin} from 'sanity-plugin-image-resizer'

export default defineConfig({
  // ...
  plugins: [
    imageResizerPlugin({
      // All options are optional — these are the defaults:
      imageAccept: 'image/jpeg, image/png, image/gif, image/webp',
      imageMaxSize: 20 * 1000 * 1000, // 20 MB
      imageMaxWidth: 6000,
    }),
  ],
})
```

### Image validation in schemas

The plugin exports a `validateImageSize` custom validator you can attach to any image field to enforce the accepted types and max size at document level. A wide image under the max size is accepted, as in the tool:

```ts
import {defineType, defineField} from 'sanity'
import {validateImageSize} from 'sanity-plugin-image-resizer'

export default defineType({
  name: 'myDocument',
  type: 'document',
  fields: [
    defineField({
      name: 'photo',
      type: 'image',
      validation: (rule) => rule.custom(validateImageSize),
    }),
  ],
})
```

### Using the tool

1. Open your Sanity Studio.
2. Navigate to the **Image Resizer** tool in the Studio sidebar.
3. The tool automatically scans all image assets and shows those violating constraints.
4. Click **Process All** to batch-resize, or process individual assets.
5. Use the ⚙ Settings button to toggle PNG → WebP, JPG → WebP and TIFF → JPG conversions, and to choose how many images a batch processes at the same time (3 by default). These settings are saved in your browser.

## Configuration options

| Option          | Type     | Default                                          | Description                           |
| --------------- | -------- | ------------------------------------------------ | ------------------------------------- |
| `imageAccept`   | `string` | `'image/jpeg, image/png, image/gif, image/webp'` | Accepted MIME types (comma-separated) |
| `imageMaxSize`  | `number` | `20000000` (20 MB)                               | Max file size in bytes                |
| `imageMaxWidth` | `number` | `6000`                                           | Max image width in pixels             |

## License

[MIT](LICENSE) © Tristan Bagot

## Develop & test

This plugin uses [@sanity/plugin-kit](https://github.com/sanity-io/plugin-kit)
with default configuration for build & watch scripts.

See [Testing a plugin in Sanity Studio](https://github.com/sanity-io/plugin-kit#testing-a-plugin-in-sanity-studio)
on how to run this plugin with hotreload in the studio.
