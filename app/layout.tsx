import type { Metadata } from 'next';
import './globals.css';
import ThemeProvider from '@/components/theme-provider';

export const metadata: Metadata = {
  title: 'SparkTools AI — Your everyday AI workspace',
  description: 'A creative AI workspace for writing, learning, planning and getting work done.'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}