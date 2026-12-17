'use client';

import { useEffect, useState } from 'react';

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem('sparktools-theme');
    const theme = saved === 'dark' || saved === 'light' ? saved : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    setReady(true);
  }, []);
  return <div data-theme-ready={ready ? 'true' : 'false'}>{children}</div>;
}
