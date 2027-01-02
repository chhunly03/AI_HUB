'use client';

import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

function getPreferredTheme(): Theme {
  try {
    const saved = window.localStorage.getItem('sparktools-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Storage can be unavailable in private browsing; use the OS preference.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const theme = getPreferredTheme();
    document.documentElement.dataset.theme = theme;
    setReady(true);
  }, []);

  return <div data-theme-ready={ready ? 'true' : 'false'}>{children}</div>;
}
