import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'SparkTools AI — Free AI tools for everyday work', description: 'A simple collection of AI tools for writing, summarizing, translating and more.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
