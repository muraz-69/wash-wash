import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '700'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'Laundry Desk',
  description:
    'Searchable laundry shop register for intake, care warnings, pricing, payments, status tracking, and owner financial reports.',
  openGraph: {
    title: 'Laundry Desk',
    description:
      'Searchable laundry shop register for intake, care warnings, pricing, payments, status tracking, and owner financial reports.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Laundry Desk',
    description:
      'Searchable laundry shop register for intake, care warnings, pricing, payments, status tracking, and owner financial reports.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-white text-[#163449]"
      >
        {children}
      </body>
    </html>
  );
}
