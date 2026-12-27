import {definePlugin} from 'sanity'

import {applyConfig, type ImageResizerOptions} from './helpers'
import {imageResizerUsEnglishLocaleBundle, imageResizerLocaleNamespace} from './i18n'
import {ImageResizerView} from './tool/ImageResizer'

/**
 * Usage in `sanity.config.ts` (or .js)
 *
 * ```ts
 * import { defineConfig } from 'sanity'
 * import { imageResizerPlugin } from 'sanity-plugin-image-resizer'
 *
 * export default defineConfig({
 *   // ...
 *   plugins: [
 *     imageResizerPlugin({
 *       imageAccept: 'image/jpeg, image/png, image/gif, image/webp',
 *       imageMaxSize: 20 * 1000 * 1000,
 *       imageMaxWidth: 6000,
 *       // Set by the developer for everyone
 *       pngToWebp: true,
 *       // The only setting editors can change in the Studio
 *       editorSettings: ['concurrency'],
 *     }),
 *   ],
 * })
 * ```
 */

/**
 * @public
 */
export const imageResizerPlugin = definePlugin<ImageResizerOptions | void>((options) => {
  applyConfig(options ?? undefined)

  return {
    name: 'sanity-plugin-image-resizer',

    tools: (prev) => {
      return [
        ...prev,
        {
          name: 'image-resizer',
          title: 'Image Resizer',
          component: ImageResizerView,
          i18n: {
            title: {
              key: 'tool.title',
              ns: imageResizerLocaleNamespace,
            },
          },
        },
      ]
    },

    i18n: {
      bundles: [imageResizerUsEnglishLocaleBundle],
    },
  }
})
