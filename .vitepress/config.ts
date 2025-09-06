// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vitepress";

// https://vitepress.dev/reference/site-config
export default defineConfig({
  title: "🦔 EdgeHog",
  description: "Algo trading toolkit for TypeScript developers",
  lang: "en-US",
  lastUpdated: true,
  cleanUrls: true,
  srcDir: "docs",

  sitemap: {
    hostname: "https://edgehog.dev/",
    lastmodDateOnly: false,
  },
  head: [
    ["link", { rel: "icon", href: "/favicon.ico", sizes: "48x48" }],
    ["link", { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }],
    ["link", { rel: "apple-touch-icon", href: "/apple-touch-icon.png" }],
    ["link", { rel: "manifest", href: "/site.webmanifest" }],
    ["meta", { name: "theme-color", content: "#3c8772" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:locale", content: "en" }],
    [
      "meta",
      {
        property: "og:title",
        content: "EdgeHog | Algo Trading Toolkit for TypeScript",
      },
    ],
    ["meta", { property: "og:site_name", content: "EdgeHog" }],
    ["meta", { property: "og:url", content: "https://edgehog.dev/" }],
    [
      "meta",
      {
        property: "og:image",
        content: "https://edgehog.dev/edgehog.jpeg",
      },
    ],
  ],
  themeConfig: {
    // https://vitepress.dev/reference/default-theme-config
    nav: [
      { text: "Home", link: "/" },
    ],

    search: {
      provider: "local",
    },

    editLink: {
      pattern: "https://github.com/kriasoft/edgehog/edit/main/docs/:path",
      text: "Edit this page on GitHub",
    },

    sidebar: [],

    socialLinks: [
      { icon: "x", link: "https://x.com/edgehogdev" },
      { icon: "bluesky", link: "https://bsky.app/profile/edgehog.dev" },
      { icon: "discord", link: "https://discord.gg/MxaYrgeRKn" },
      { icon: "github", link: "https://github.com/kriasoft/edgehog" },
    ],

    footer: {
      message:
        'Released under the <a href="https://github.com/kriasoft/edgehog/blob/main/LICENSE">Apache 2.0 License</a>',
      copyright: "Copyright © 2025-present Kriasoft",
    },
  },
  vite: {
    publicDir: "../.vitepress/public",
  },
});
