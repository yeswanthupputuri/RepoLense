import {
  Box,
  Cpu,
  Database,
  FileCode2,
  FlaskConical,
  Globe,
  HardDrive,
  Layers,
  Lock,
  Package,
  Server,
  Shield,
  Terminal,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

interface BrandGlyph {
  color: string;
  bgLight: string;
  bgDark: string;
  short: string;
  viewBox?: string;
  path: string;
  stroke?: boolean;
}

// Crisp, lightweight inline brand glyphs for common stacks (zero external CDN or heavy icon bundle)
const BRAND_GLYPHS: Array<{ match: RegExp; glyph: BrandGlyph }> = [
  {
    match: /\breact\b|\bjsx\b|\btsx\b/i,
    glyph: {
      color: '#0EA5E9',
      bgLight: '#E0F2FE',
      bgDark: 'rgba(14, 165, 233, 0.16)',
      short: 'Re',
      path: 'M12 10.1a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8zm9.5 1.9c0-1.6-1.8-3.1-4.6-4 .7-2.8.3-5.1-1.1-5.9-1.4-.8-3.6.3-5.4 2.5C8.6 2.4 6.4 1.3 5 2.1 3.6 2.9 3.2 5.2 3.9 8c-2.8.9-4.6 2.4-4.6 4s1.8 3.1 4.6 4c-.7 2.8-.3 5.1 1.1 5.9 1.4.8 3.6-.3 5.4-2.5 1.8 2.2 4 3.3 5.4 2.5 1.4-.8 1.8-3.1 1.1-5.9 2.8-.9 4.6-2.4 4.6-4z',
      stroke: true,
    },
  },
  {
    match: /\btypescript\b|\btsc\b/i,
    glyph: {
      color: '#2563EB',
      bgLight: '#DBEAFE',
      bgDark: 'rgba(37, 99, 235, 0.2)',
      short: 'TS',
      path: 'M3 4a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4zm4.5 6.8h2.2V18h1.8v-7.2h2.2V9.3H7.5v1.5zm6.6 5.1c.4.8 1.1 1.3 2.3 1.3 1.3 0 2.2-.7 2.2-1.8 0-.9-.5-1.5-1.7-1.9l-.7-.3c-.6-.2-.9-.4-.9-.8 0-.4.3-.7.9-.7.5 0 .8.2 1.1.7l1.2-.8c-.5-.8-1.2-1.2-2.3-1.2-1.3 0-2.2.7-2.2 1.8 0 .9.5 1.5 1.6 1.9l.7.3c.7.3 1 .5 1 .9 0 .4-.4.7-1 .7-.6 0-1.1-.3-1.3-.9l-1.2.8z',
    },
  },
  {
    match: /\bjavascript\b|\becmascript\b|\besm\b/i,
    glyph: {
      color: '#CA8A04',
      bgLight: '#FEF9C3',
      bgDark: 'rgba(234, 179, 8, 0.18)',
      short: 'JS',
      path: 'M3 4a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4zm7.4 12.1c0 .9-.4 1.3-1.1 1.3-.5 0-.8-.2-1-.6l-1.4.8c.4.8 1.2 1.3 2.5 1.3 1.7 0 2.7-.9 2.7-2.7V9.8h-1.7v6.3zm3.6.7c.4.8 1.3 1.3 2.5 1.3 1.4 0 2.4-.8 2.4-2 0-1-.6-1.6-1.8-2.1l-.7-.3c-.6-.2-.9-.4-.9-.8 0-.4.3-.7.8-.7.5 0 .8.2 1.1.6l1.3-.8c-.5-.7-1.2-1.1-2.4-1.1-1.4 0-2.3.8-2.3 1.9 0 1 .6 1.6 1.7 2l.7.3c.7.3 1 .5 1 .9 0 .5-.4.8-1 .8-.7 0-1.1-.3-1.4-.9l-1.2.9z',
    },
  },
  {
    match: /\bnode\.?js\b|\bnodejs\b/i,
    glyph: {
      color: '#16A34A',
      bgLight: '#DCFCE7',
      bgDark: 'rgba(22, 163, 74, 0.18)',
      short: 'No',
      path: 'M12 2 3.5 6.9v10.2L12 22l8.5-4.9V6.9L12 2zm0 2.3 6.5 3.7v7.5L12 19.2l-6.5-3.7V8L12 4.3z',
    },
  },
  {
    match: /\bexpress\b/i,
    glyph: {
      color: '#334155',
      bgLight: '#F1F5F9',
      bgDark: 'rgba(148, 163, 184, 0.18)',
      short: 'Ex',
      path: 'M4 8h7v1.8H6v2h4.4v1.8H6v2.1h5.2V17.5H4V8zm9.2 1.8h2l1.6 2.5 1.6-2.5h2l-2.6 3.8 2.8 3.9h-2.1l-1.7-2.6-1.8 2.6h-2l2.8-3.9-2.6-3.8z',
    },
  },
  {
    match: /\bnext\.?js\b/i,
    glyph: {
      color: '#0F172A',
      bgLight: '#F1F5F9',
      bgDark: 'rgba(248, 250, 252, 0.14)',
      short: 'Nx',
      path: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm3.8 14.3-5.9-7.9V16H8.3V7.6h1.9l5.8 7.7V7.6h1.6v8.7h-1.8z',
    },
  },
  {
    match: /\bvite\b/i,
    glyph: {
      color: '#7C3AED',
      bgLight: '#EDE9FE',
      bgDark: 'rgba(124, 58, 237, 0.2)',
      short: 'Vi',
      path: 'M19.8 5.2 12.6 19.6a.65.65 0 0 1-1.2 0L4.2 5.2a.65.65 0 0 1 .7-.93l7.1 1.3 7.1-1.3a.65.65 0 0 1 .7.93zM13.5 3.6l-2.7 6.3h2.3l-1.2 5.2 4-6.8h-2.5l1.6-4.7h-1.5z',
    },
  },
  {
    match: /\btailwind/i,
    glyph: {
      color: '#06B6D4',
      bgLight: '#CFFAFE',
      bgDark: 'rgba(6, 182, 212, 0.18)',
      short: 'Tw',
      path: 'M12 6c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.31.74 1.91 1.35.98 1 2.09 2.15 4.59 2.15 2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.3-.74-1.91-1.35C15.61 7.15 14.5 6 12 6zM7 12c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.3.74 1.91 1.35C8.39 16.85 9.5 18 12 18c2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.3-.74-1.91-1.35C10.61 13.15 9.5 12 7 12z',
    },
  },
  {
    match: /\bpython\b|\bpytest\b/i,
    glyph: {
      color: '#3B82F6',
      bgLight: '#DBEAFE',
      bgDark: 'rgba(59, 130, 246, 0.18)',
      short: 'Py',
      path: 'M12 2.5c-3.3 0-3.1 1.4-3.1 1.4V5.9h3.2v.6H7.6S5 6.2 5 9.5s2.2 3.2 2.2 3.2H8.6V11s-.1-2.2 2.2-2.2h3.1s2.1 0 2.1-2.1V4.6s.3-2.1-4-2.1zm-1.6 1.3a.65.65 0 1 1 0 1.3.65.65 0 0 1 0-1.3zM12 21.5c3.3 0 3.1-1.4 3.1-1.4v-2h-3.2v-.6h4.5s2.6.3 2.6-3-2.2-3.2-2.2-3.2h-1.4V13s.1 2.2-2.2 2.2h-3.1s-2.1 0-2.1 2.1v2.1s-.3 2.1 4 2.1zm1.6-1.3a.65.65 0 1 1 0-1.3.65.65 0 0 1 0 1.3z',
    },
  },
  {
    match: /\bfirebase\b|\bfirestore\b/i,
    glyph: {
      color: '#F59E0B',
      bgLight: '#FEF3C7',
      bgDark: 'rgba(245, 158, 11, 0.18)',
      short: 'Fb',
      path: 'M6 17.5 8.2 4.3a.6.6 0 0 1 1.13-.18l2.1 4 3.8-4.7a.6.6 0 0 1 1.05.28l2.4 13.8L12 21.2 6 17.5z',
    },
  },
  {
    match: /\bpostgres|\bpsql\b|\bpostgresql\b/i,
    glyph: {
      color: '#336791',
      bgLight: '#DBEAFE',
      bgDark: 'rgba(51, 103, 145, 0.24)',
      short: 'PG',
      path: 'M12 3C7.6 3 4 4.8 4 7v10c0 2.2 3.6 4 8 4s8-1.8 8-4V7c0-2.2-3.6-4-8-4zm0 2c3.5 0 6 1.2 6 2s-2.5 2-6 2-6-1.2-6-2 2.5-2 6-2zm6 12c0 .8-2.5 2-6 2s-6-1.2-6-2v-2.4c1.5.9 3.6 1.4 6 1.4s4.5-.5 6-1.4V17zm0-5c0 .8-2.5 2-6 2s-6-1.2-6-2V9.6c1.5.9 3.6 1.4 6 1.4s4.5-.5 6-1.4V12z',
    },
  },
  {
    match: /\bmongo|\bmongoose\b/i,
    glyph: {
      color: '#10B981',
      bgLight: '#D1FAE5',
      bgDark: 'rgba(16, 185, 129, 0.18)',
      short: 'Mg',
      path: 'M12 2.5c-.3 1.8-5.5 4.8-5.5 10.2 0 4.2 3.2 6.8 4.8 7.5v2.3h1.4v-2.3c1.6-.7 4.8-3.3 4.8-7.5 0-5.4-5.2-8.4-5.5-10.2z',
    },
  },
  {
    match: /\bredis\b/i,
    glyph: {
      color: '#DC2626',
      bgLight: '#FEE2E2',
      bgDark: 'rgba(220, 38, 38, 0.18)',
      short: 'Rd',
      path: 'M12 3 3 7.5 12 12l9-4.5L12 3zm-9 8.5L12 16l9-4.5M3 16l9 4.5 9-4.5',
      stroke: true,
    },
  },
  {
    match: /\bdocker\b|\bcompose\b/i,
    glyph: {
      color: '#0284C7',
      bgLight: '#E0F2FE',
      bgDark: 'rgba(2, 132, 199, 0.2)',
      short: 'Dk',
      path: 'M4 11h3v2.5H4V11zm3.5 0h3v2.5h-3V11zm3.5 0h3v2.5h-3V11zm-3.5-3h3v2.5h-3V8zm3.5 0h3v2.5h-3V8zm9 3.6c-.8-.6-1.9-.6-2.7-.2-.2-1-.9-1.8-1.6-2.3l-.5-.3-.3.5c-.5.9-.5 2.4.1 3.3-.4.2-1 .4-1.6.4H2.3c-.2 2.4.4 4.7 1.8 6.2 1.3 1.4 3.3 2 6.1 2 5.3 0 8.5-2.6 9.8-7 .7 0 1.8 0 2.4-1.1l.2-.4-.4-.2c-.6-.4-1.5-.6-2.2-.9z',
    },
  },
  {
    match: /\bgraphql\b|\bapollo\b/i,
    glyph: {
      color: '#E11D48',
      bgLight: '#FFE4E6',
      bgDark: 'rgba(225, 29, 72, 0.18)',
      short: 'GQ',
      path: 'M12 2.5 20.2 7.2v9.6L12 21.5l-8.2-4.7V7.2L12 2.5zm0 2.1L5.8 15.6h12.4L12 4.6z',
      stroke: true,
    },
  },
  {
    match: /\bprisma\b|\bdrizzle\b|\bsql\b|\bsqlite\b|\bmysql\b|\bsupabase\b/i,
    glyph: {
      color: '#4F46E5',
      bgLight: '#E0E7FF',
      bgDark: 'rgba(79, 70, 229, 0.2)',
      short: 'DB',
      path: 'M12 3 4.5 18.2 12 21l7.5-2.8L12 3zm0 4.2 4.6 9.3L12 18.3V7.2z',
    },
  },
  {
    match: /\bzod\b|\bjwk|\bjwt\b|\bauth|\bhelmet\b|\bcors\b|\bbcrypt\b|\boauth\b/i,
    glyph: {
      color: '#0D9488',
      bgLight: '#CCFBF1',
      bgDark: 'rgba(13, 148, 136, 0.18)',
      short: 'Au',
      path: 'M12 2.5 4.5 5.8v5.5c0 4.8 3.2 9.1 7.5 10.2 4.3-1.1 7.5-5.4 7.5-10.2V5.8L12 2.5zm-1.1 12.9-2.8-2.8 1.2-1.2 1.6 1.6 3.7-3.7 1.2 1.2-4.9 4.9z',
    },
  },
  {
    match: /\bgo\b|\bgolang\b/i,
    glyph: {
      color: '#0891B2',
      bgLight: '#CFFAFE',
      bgDark: 'rgba(8, 145, 178, 0.18)',
      short: 'Go',
      path: 'M3 9h5.5v1.6H4.8v2.8h2v-1.2H5.6V10.7h2.9v4.2H3V9zm8.5 0H18v6h-6.5V9zm1.8 1.6v2.8h2.9v-2.8h-2.9z',
    },
  },
  {
    match: /\brust\b|\bcargo\b/i,
    glyph: {
      color: '#EA580C',
      bgLight: '#FFEDD5',
      bgDark: 'rgba(234, 88, 12, 0.18)',
      short: 'Rs',
      path: 'M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9zm0 3a6 6 0 1 1-6 6 6 6 0 0 1 6-6zm0 3a3 3 0 1 0 3 3 3 3 0 0 0-3-3z',
    },
  },
  {
    match: /\bvue\b|\bnuxt\b/i,
    glyph: {
      color: '#10B981',
      bgLight: '#D1FAE5',
      bgDark: 'rgba(16, 185, 129, 0.18)',
      short: 'Vu',
      path: 'M2.5 4h4.2L12 13.1 17.3 4h4.2L12 20.5 2.5 4zm7.4 0h4.2L12 7.7 9.9 4z',
    },
  },
  {
    match: /\bsvelte\b/i,
    glyph: {
      color: '#EA580C',
      bgLight: '#FFEDD5',
      bgDark: 'rgba(234, 88, 12, 0.18)',
      short: 'Sv',
      path: 'M17.2 4.6a4.3 4.3 0 0 0-6-.8L7.1 6.4a4 4 0 0 0-1.5 4.8l.4.9-.5.8a4.2 4.2 0 0 0 .9 5.5 4.3 4.3 0 0 0 5.9.8l4.1-2.6a4 4 0 0 0 1.5-4.8l-.4-.9.5-.8a4.2 4.2 0 0 0-.8-5.5z',
      stroke: true,
    },
  },
  {
    match: /\bfastapi\b/i,
    glyph: {
      color: '#059669',
      bgLight: '#D1FAE5',
      bgDark: 'rgba(5, 150, 105, 0.2)',
      short: 'FA',
      path: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-.8 4h5.3l-4.5 5.4h3.5L9.5 18l1.7-5.4H7.8L11.2 6z',
    },
  },
  {
    match: /\bdjango\b|\bflask\b/i,
    glyph: {
      color: '#166534',
      bgLight: '#DCFCE7',
      bgDark: 'rgba(22, 101, 52, 0.24)',
      short: 'Dj',
      path: 'M11 4h2.6v11.8c-1.3.3-2.3.4-3.4.4-3.2 0-4.9-1.5-4.9-4.2 0-2.6 1.7-4.3 4.4-4.3.5 0 .9.1 1.3.2V4zm0 6.1c-.3-.1-.7-.2-1.1-.2-1.3 0-2.1.8-2.1 2.1 0 1.3.7 2 2.1 2 .4 0 .7 0 1.1-.1v-3.8zm4.6-2.2h2.5v7.6c0 2.7-.5 4-1.8 5l-2.3-1.1c1.1-.6 1.6-1.5 1.6-3.4V7.9zm0-3.7h2.5v2.4h-2.5V4.2z',
    },
  },
  {
    match: /\bgithub\b|\bactions\b|\bgit\b/i,
    glyph: {
      color: '#475569',
      bgLight: '#F1F5F9',
      bgDark: 'rgba(148, 163, 184, 0.16)',
      short: 'Gt',
      path: 'M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.5 9.5 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z',
    },
  },
  {
    match: /\bgemini\b|\bgenai\b|\bopenai\b|\bllm\b/i,
    glyph: {
      color: '#4F46E5',
      bgLight: '#E0E7FF',
      bgDark: 'rgba(79, 70, 229, 0.2)',
      short: 'AI',
      path: 'M12 2c.7 4.8 5.2 9.3 10 10-4.8.7-9.3 5.2-10 10-.7-4.8-5.2-9.3-10-10 4.8-.7 9.3-5.2 10-10z',
    },
  },
  {
    match: /\bjest\b|\bvitest\b|\bplaywright\b|\bcypress\b|\bmocha\b|\bsupertest\b/i,
    glyph: {
      color: '#9333EA',
      bgLight: '#F3E8FF',
      bgDark: 'rgba(147, 51, 234, 0.18)',
      short: 'Ts',
      path: 'M9 3h6v2l-1 .2V9l4.2 7.2A2.5 2.5 0 0 1 16 20H8a2.5 2.5 0 0 1-2.2-3.8L10 9V5.2L9 5V3z',
      stroke: true,
    },
  },
  {
    match: /\beslint\b|\bprettier\b|\bbiome\b|\bswc\b|\besbuild\b|\bwebpack\b|\bbabel\b/i,
    glyph: {
      color: '#6366F1',
      bgLight: '#E0E7FF',
      bgDark: 'rgba(99, 102, 241, 0.2)',
      short: 'Tl',
      path: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
      stroke: true,
    },
  },
  {
    match: /\bhtml\b/i,
    glyph: {
      color: '#E34F26',
      bgLight: '#FFEDD5',
      bgDark: 'rgba(227, 79, 38, 0.18)',
      short: 'HT',
      path: 'M4 3h16l-1.5 15L12 21l-6.5-3L4 3zm4.5 5 .3 3h6.4l-.2 2.3L12 14.3l-3-1-.2-1.8H6.9l.4 3.5L12 16.5l4.7-1.5.7-7H8.5z',
    },
  },
  {
    match: /\bcss\b|\bscss\b|\bsass\b|\bless\b/i,
    glyph: {
      color: '#2563EB',
      bgLight: '#DBEAFE',
      bgDark: 'rgba(37, 99, 235, 0.18)',
      short: 'CS',
      path: 'M4 3h16l-1.5 15L12 21l-6.5-3L4 3zm3.5 4.2.2 2h8.6l-.3 2.5H8.5l.2 2h6.8l-.3 2.2L12 17l-3.2-1.1-.2-1.5H6.7l.4 3L12 19l4.9-1.6L18 7.2H7.5z',
    },
  },
  {
    match: /\baxios\b|\bfetch\b|\bhttp\b|\brest\b|\bswagger\b|\bopenapi\b/i,
    glyph: {
      color: '#0369A1',
      bgLight: '#E0F2FE',
      bgDark: 'rgba(3, 105, 161, 0.2)',
      short: 'AP',
      path: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 0a14 14 0 0 1 0 20m0-20a14 14 0 0 0 0 20M2 12h20',
      stroke: true,
    },
  },
];

const CATEGORY_META: Record<string, { icon: LucideIcon; color: string; bgLight: string; bgDark: string }> = {
  'Core Runtime': { icon: Cpu, color: '#2563EB', bgLight: '#DBEAFE', bgDark: 'rgba(37, 99, 235, 0.18)' },
  'Frontend / UI': { icon: Layers, color: '#0284C7', bgLight: '#E0F2FE', bgDark: 'rgba(2, 132, 199, 0.18)' },
  'Backend / API': { icon: Server, color: '#0F766E', bgLight: '#CCFBF1', bgDark: 'rgba(15, 118, 110, 0.2)' },
  'Data & State': { icon: Database, color: '#15803D', bgLight: '#DCFCE7', bgDark: 'rgba(21, 128, 61, 0.18)' },
  'Build & Tooling': { icon: Wrench, color: '#7C3AED', bgLight: '#EDE9FE', bgDark: 'rgba(124, 58, 237, 0.18)' },
  Testing: { icon: FlaskConical, color: '#9333EA', bgLight: '#F3E8FF', bgDark: 'rgba(147, 51, 234, 0.18)' },
  Infrastructure: { icon: HardDrive, color: '#B45309', bgLight: '#FEF3C7', bgDark: 'rgba(180, 83, 9, 0.2)' },
  Security: { icon: Shield, color: '#0D9488', bgLight: '#CCFBF1', bgDark: 'rgba(13, 148, 136, 0.2)' },
};

export function getCategoryIcon(category: string): LucideIcon {
  const lower = category.toLowerCase();
  if (lower.includes('front') || lower.includes('ui')) return Layers;
  if (lower.includes('back') || lower.includes('api') || lower.includes('server')) return Server;
  if (lower.includes('data') || lower.includes('state') || lower.includes('db')) return Database;
  if (lower.includes('build') || lower.includes('tool')) return Wrench;
  if (lower.includes('test')) return FlaskConical;
  if (lower.includes('infra') || lower.includes('cloud') || lower.includes('deploy')) return HardDrive;
  if (lower.includes('sec') || lower.includes('auth')) return Shield;
  if (lower.includes('core') || lower.includes('runtime')) return Cpu;
  return Box;
}

interface TechIconProps {
  name: string;
  category?: string;
  size?: 'sm' | 'md';
  isDark?: boolean;
  className?: string;
}

export function TechIcon({ name, category, size = 'md', isDark, className = '' }: TechIconProps) {
  const matched = BRAND_GLYPHS.find((entry) => entry.match.test(name));
  const boxClass = size === 'sm' ? 'w-5 h-5 rounded' : 'w-7 h-7 rounded-md';
  const iconClass = size === 'sm' ? 'w-3 h-3' : 'w-4 h-4';

  if (matched) {
    const { glyph } = matched;
    const style =
      isDark !== undefined
        ? { backgroundColor: isDark ? glyph.bgDark : glyph.bgLight, color: glyph.color }
        : { color: glyph.color };
    const bgClass = isDark !== undefined ? '' : 'bg-slate-100 dark:bg-slate-800/90';
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 border border-slate-200/70 dark:border-slate-700/70 ${boxClass} ${bgClass} ${className}`}
        style={style}
        title={name}
        aria-hidden="true"
      >
        <svg viewBox={glyph.viewBox ?? '0 0 24 24'} className={iconClass} fill={glyph.stroke ? 'none' : 'currentColor'} stroke={glyph.stroke ? 'currentColor' : 'none'} strokeWidth={glyph.stroke ? 1.8 : undefined} strokeLinecap="round" strokeLinejoin="round">
          <path d={glyph.path} />
        </svg>
      </span>
    );
  }

  // Fallback to category icon or smart package icon
  const catMeta = category ? CATEGORY_META[category] : undefined;
  let FallbackIcon: LucideIcon = catMeta?.icon ?? Package;
  let color = catMeta?.color ?? '#64748B';

  const lower = name.toLowerCase();
  if (/cli|shell|bash|script|tsx|ts-node/.test(lower)) {
    FallbackIcon = Terminal;
    color = '#64748B';
  } else if (/lock|key|secret|crypto|csrf|rate/.test(lower)) {
    FallbackIcon = Lock;
    color = '#0D9488';
  } else if (/socket|ws|sse|stream|web|http|cdn|dns|proxy/.test(lower)) {
    FallbackIcon = Globe;
    color = '#0284C7';
  } else if (/cache|queue|worker|event|fast/.test(lower)) {
    FallbackIcon = Zap;
    color = '#D97706';
  } else if (/\.js|\.ts|\.py|\.go|\.rs|code|ast|parse|lint/.test(lower)) {
    FallbackIcon = FileCode2;
    color = '#2563EB';
  }

  const fallbackStyle =
    isDark !== undefined
      ? {
          backgroundColor: isDark ? catMeta?.bgDark ?? 'rgba(100, 116, 139, 0.16)' : catMeta?.bgLight ?? '#F1F5F9',
          color,
        }
      : { color };
  const fallbackBgClass = isDark !== undefined ? '' : 'bg-slate-100 dark:bg-slate-800/90';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 border border-slate-200/70 dark:border-slate-700/70 ${boxClass} ${fallbackBgClass} ${className}`}
      style={fallbackStyle}
      title={name}
      aria-hidden="true"
    >
      <FallbackIcon className={iconClass} strokeWidth={1.9} />
    </span>
  );
}
