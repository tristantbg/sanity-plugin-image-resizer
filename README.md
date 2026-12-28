# sanity-plugin-image-resizer

> This is a **Sanity Studio v6 (6.25+) and v7** plugin.

Batch-resize image assets in your Sanity dataset. Scans all `sanity.imageAsset` documents for assets worth optimising (TIFF format, or files over the size budget) and lets editors resize, compress and convert them in-place — re-encoding via the Sanity Image API, uploading the resized version, re-linking all references atomically and cleaning up the old asset.

## Features

- **Format conversion** — TIFF → WebP (or JPG), optional PNG → WebP and JPG → WebP
- **Smart resize** — caps over-wide images to a max width, but only when the asset is already being re-encoded (a wide-yet-light image is served resized by the CDN, so it is skipped)
- **Compress** — progressively lowers quality until the file fits within the size budget
- **Batch processing** — process all flagged assets in parallel (1 to 10 at the same time), with a confirmation step, live progress bar and reclaimed-space totals
- **Status filter** — show only the pending, processing, done, skipped or failed assets
- **Animation-safe** — GIFs over the size budget are never re-encoded, because the Image API can silently reduce a large animation to its first frame
- **Never larger** — a JPG or PNG whose converted version would be bigger is skipped and the original is kept
- **No repeated dead ends** — an image that was skipped, or that failed in a way a retry cannot fix (a GIF, an animation that would be lost, a file that cannot fit the size budget), is left out of later scans. This is saved in the browser, so it lasts across sessions. The image is offered again when you change a setting that could change the result (a limit, the conversion that applies to it, or `qualitySteps`), except a GIF, which no setting can make processable. The **skipped earlier** filter lists these images with the reason, and **Retry** processes one again by hand, or **Retry skipped** all of them at once
- **Media Library aware** — images linked from a Sanity Media Library are left out of the scan, so their link is never broken
- **Atomic reference patching** — re-links every referencing document in a single transaction and only deletes the original once it is no longer referenced (so links can never be orphaned)
- **Configurable** — set every limit, conversion and batch setting from the plugin config, and choose which of them editors can change in the Studio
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
      pngToWebp: false,
      jpgToWebp: false,
      tiffToJpg: false,
      concurrency: 3,
      qualitySteps: [92, 80, 70, 60, 50, 40],
      scanLimit: 500,
      editorSettings: ['pngToWebp', 'jpgToWebp', 'tiffToJpg', 'concurrency'],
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
3. The tool scans your image assets and lists those worth optimising, largest first, up to 500 at a time (`scanLimit`). If there are more, process these and click **Refresh**.
4. Click **Process All** to batch-resize, or process individual assets.

The ⚙ Settings button opens the settings that the plugin config lets editors change (see [`editorSettings`](#choosing-what-editors-can-change)). Their choices are saved in their browser, and so is the list of skipped images.

## Configuration options

| Option           | Type       | Default                                                  | Description                                                                                   |
| ---------------- | ---------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `imageAccept`    | `string`   | `'image/jpeg, image/png, image/gif, image/webp'`         | MIME types `validateImageSize` accepts (comma-separated). Does not change what the tool scans |
| `imageMaxSize`   | `number`   | `20000000` (20 MB)                                       | Max file size in bytes, for the tool and `validateImageSize`                                  |
| `imageMaxWidth`  | `number`   | `6000`                                                   | Max width in pixels, applied when the tool re-encodes an image                                |
| `pngToWebp`      | `boolean`  | `false`                                                  | Convert PNG images to WebP                                                                    |
| `jpgToWebp`      | `boolean`  | `false`                                                  | Convert JPG images to WebP                                                                    |
| `tiffToJpg`      | `boolean`  | `false`                                                  | Convert TIFF images to JPG instead of WebP                                                    |
| `concurrency`    | `number`   | `3`                                                      | How many images a batch processes at the same time, from 1 to 10                              |
| `qualitySteps`   | `number[]` | `[92, 80, 70, 60, 50, 40]`                               | Qualities tried in turn, highest first, until the file fits `imageMaxSize`                    |
| `scanLimit`      | `number`   | `500`                                                    | Max number of images listed per scan, largest first                                           |
| `editorSettings` | `string[]` | `['pngToWebp', 'jpgToWebp', 'tiffToJpg', 'concurrency']` | The settings editors can change in the tool's Settings dialog                                 |

### Choosing what editors can change

Every setting has a value in the plugin config. `editorSettings` lists the ones editors can also change in the Studio, from the tool's ⚙ Settings dialog. It accepts `imageMaxSize`, `imageMaxWidth`, `pngToWebp`, `jpgToWebp`, `tiffToJpg` and `concurrency`.

```ts
imageResizerPlugin({
  // Everyone converts PNG to WebP, and editors cannot turn it off
  pngToWebp: true,
  // Editors start at 10 MB and 4 images at a time, and can change both
  imageMaxSize: 10 * 1000 * 1000,
  concurrency: 4,
  editorSettings: ['imageMaxSize', 'concurrency'],
})
```

- A setting that is listed uses the value from the config until the editor changes it. Their choice is saved in their browser and applies to them only.
- A setting that is not listed always uses the value from the config. A choice an editor saved before you removed it from the list is ignored.
- `editorSettings: []` removes the Settings button.
- `validateImageSize` always uses the `imageMaxSize` from the config, whatever an editor chose in the tool.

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
