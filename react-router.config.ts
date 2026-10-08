import type { Config } from '@react-router/dev/config';

export default {
  appDirectory: 'src',
  ssr: false,
  // /404 renders the catch-all route; scripts/flatten-html.mjs turns it into 404.html.
  prerender: ['/', '/about', '/work', '/experience', '/contact', '/404'],
} satisfies Config;
