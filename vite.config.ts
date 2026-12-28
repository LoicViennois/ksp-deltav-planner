import { execSync } from 'node:child_process';

import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function resolveCommitSha(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    return process.env.VERCEL_GIT_COMMIT_SHA;
  }
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}

const iconSizes = [72, 96, 128, 144, 152, 192, 384, 512];

// The Matomo tracking code of the former app, kept alongside Vercel Analytics
// for now. Only in builds, and not in Vercel previews, so that neither the dev
// server, the e2e tests nor the previews count as visits.
const matomo: Plugin = {
  name: 'matomo',
  apply: (_, { command }) =>
    command === 'build' &&
    (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production'),
  transformIndexHtml: () => [
    {
      tag: 'script',
      injectTo: 'head',
      children: `
      var _paq = (window._paq = window._paq || []);
      // Not for a reload made by an update (see src/lib/auto-reload.ts).
      if (!('autoReload' in document.documentElement.dataset)) {
        _paq.push(['trackPageView']);
      }
      _paq.push(['enableLinkTracking']);
      (function () {
        var u = '//matomo.loicviennois.com/';
        _paq.push(['setTrackerUrl', u + 'matomo.php']);
        _paq.push(['setSiteId', '1']);
        var d = document,
          g = d.createElement('script'),
          s = d.getElementsByTagName('script')[0];
        g.async = true;
        g.src = u + 'matomo.js';
        s.parentNode.insertBefore(g, s);
      })();
    `,
    },
  ],
};

// Umami analytics, only in Vercel production builds, so that neither the dev
// server, the e2e tests nor the previews count as visits.
const umami: Plugin = {
  name: 'umami',
  apply: (_, { command }) =>
    command === 'build' && process.env.VERCEL_ENV === 'production',
  transformIndexHtml: () => [
    {
      tag: 'script',
      injectTo: 'head',
      // Drops the page view of a reload made by an update (see
      // src/lib/auto-reload.ts). The flag stays for Vercel Analytics, which may
      // run first and remove it, hence window.__wasAutoReload.
      children: `
      (function () {
        var skippedAutoReload = false;
        window.umamiBeforeSend = function (type, payload) {
          if (!skippedAutoReload && type === 'event' && !payload.name &&
              (document.documentElement.dataset.autoReload !== undefined ||
               window.__wasAutoReload)) {
            skippedAutoReload = true;
            return false;
          }
          return payload;
        };
      })();
    `,
    },
    {
      tag: 'script',
      injectTo: 'head',
      attrs: {
        defer: true,
        src: 'https://track.loicviennois.com/script.js',
        'data-website-id': '40ed7f9b-bcce-4c14-a87e-9d0d165d840c',
        'data-domains': 'ksp.loicviennois.com',
        'data-performance': 'true',
        'data-do-not-track': 'true',
        'data-before-send': 'umamiBeforeSend',
      },
    },
  ],
};

export default defineConfig({
  define: {
    __COMMIT_SHA__: JSON.stringify(resolveCommitSha()),
  },
  plugins: [
    // Must come before the React plugin
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    matomo,
    umami,
    VitePWA({
      // Registered from src/lib/update.ts, which activates an update once the
      // page is hidden rather than on the spot.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'favicon.64.png', 'apple-touch-icon.png'],
      // The manifest icons are only fetched when the app is installed, so
      // precaching them would cost every visitor a request per icon.
      includeManifestIcons: false,
      manifest: {
        name: 'KSP Delta-V Planner',
        short_name: 'KSP Δv Planner',
        description:
          'Calculate rocket Delta-V for interplanetary travel in Kerbal Space Program.',
        theme_color: '#14111c',
        background_color: '#14111c',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          ...iconSizes.map((size) => ({
            src: `icons/icon-${size}x${size}.png`,
            sizes: `${size}x${size}`,
            type: 'image/png',
            purpose: 'any',
          })),
          {
            src: 'icons/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webp,woff2}'],
        globIgnores: [
          // Only there to retire the former Angular service worker.
          'ngsw-worker.js',
          // Only for the manifest (installed app) and the social previews.
          'icons/**',
          'favicon.512.png',
          // Font subsets for scripts the app does not use: the browser still
          // fetches them on demand through their unicode-range.
          '**/*-{cyrillic,greek,vietnamese}-*.woff2',
          // Outer Planets Mod bodies: most visitors never turn the mod on, so
          // they are cached on first use instead of precached.
          'planets/outer-planets/**',
        ],
        runtimeCaching: [
          {
            // Workbox only matches a cross-origin URL from its start, so this
            // stays on our own origin.
            urlPattern: /\/planets\/outer-planets\/[^/]+\.webp$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'opm-planets',
              // Not content-hashed, so let a changed image through eventually.
              expiration: { maxEntries: 20, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
        ],
        navigateFallback: '/index.html',
      },
    }),
  ],
});
