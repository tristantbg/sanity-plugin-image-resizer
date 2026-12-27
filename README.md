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
- **Never larger** — a JPG or PNG whose converted version would be bigger is skipped and the original is kept. Skipped images are left out of later scans until you change `imageMaxSize` or `imageMaxWidth`; the **skipped earlier** filter lists them
- **Media Library aware** — images linked from a Sanity Media Library are left out of the scan, so their link is never broken
- **Atomic reference patching** — re-links every referencing document in a single transaction and only deletes the original once it is no longer referenced (so links can never be orphaned)
- **Configurable** — override accepted types, max size and max width from plugin config
- **Validation helper** — export a `validateImageSize` custom validator for your schemas

## Before you start

**Processing an image permanently deletes the original.** There is no undo, so back up your dataset first:

```sh
npx sanity dataset export production backup.tar.gz
```

- The new image has a new asset ID and URL. References inside the dataset are updated for you, but image URLs hard-coded elsewhere are not.
- Title, description, alt text, credit line, source and [sanity-plugin-media](https://www.npmjs.com/package/sanity-plugin-media) tags are copied to the new image. Other custom data on the asset is not.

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
3. The tool scans your image assets and lists those worth optimising, largest first, up to 500 at a time. If there are more, process these and click **Refresh**.
4. Click **Process All** to batch-resize, or process individual assets.

Use the ⚙ Settings button to change these. They are saved in your browser, and so is the list of skipped images:

| Setting                              | Default |
| ------------------------------------ | ------- |
| Convert PNG → WebP                   | Off     |
| Convert JPG → WebP                   | Off     |
| Convert TIFF → JPG (instead of WebP) | Off     |
| Images processed at the same time    | 3       |

## Configuration options

| Option          | Type     | Default                                          | Description                                                                                   |
| --------------- | -------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `imageAccept`   | `string` | `'image/jpeg, image/png, image/gif, image/webp'` | MIME types `validateImageSize` accepts (comma-separated). Does not change what the tool scans |
| `imageMaxSize`  | `number` | `20000000` (20 MB)                               | Max file size in bytes, for the tool and `validateImageSize`                                  |
| `imageMaxWidth` | `number` | `6000`                                           | Max width in pixels, applied when the tool re-encodes an image                                |

## Translations

The interface is in English. To translate it, add a [locale resource bundle](https://www.sanity.io/docs/studio/localizing-studio-ui) for the `image-resizer` namespace to your Studio config. The strings are in [src/i18n/resources.ts](src/i18n/resources.ts).

## Develop & test

This plugin uses [@sanity/plugin-kit](https://github.com/sanity-io/plugin-kit)
with default configuration for build & watch scripts.

See [Testing a plugin in Sanity Studio](https://github.com/sanity-io/plugin-kit#testing-a-plugin-in-sanity-studio)
on how to run this plugin with hotreload in the studio.

### Releasing

```sh
npm version patch # or minor, major
git push --follow-tags
```

Pushing a `v*` tag runs [publish.yml](.github/workflows/publish.yml), which tests, builds and publishes the package to npm, then creates the GitHub release. Its notes list the commits since the previous version, and you can edit them on GitHub.

## License

[MIT](LICENSE) © Tristan Bagot
