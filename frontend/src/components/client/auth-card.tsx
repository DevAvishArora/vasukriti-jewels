import Link from 'next/link';
import Image from 'next/image';
import { Wordmark } from '@/components/emerald/wordmark';

/**
 * The frame every sign-in and password page shares (Emerald Darbar): on a desktop an emerald
 * panel with an arched photograph and the brand line beside the form; on a phone the wordmark
 * over the form. The title is the page's h1.
 */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen bg-ivory lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="on-jade sf-jade sf-framed relative hidden overflow-hidden lg:flex lg:flex-col lg:items-center lg:justify-center lg:px-12">
        <div className="sf-hero-arch relative h-[min(56vh,460px)] w-[min(19vw,270px)] rounded-t-full border-[6px] border-jade-800 outline outline-1 outline-gilt-500">
          <div className="sf-arch relative h-full w-full bg-jade-700">
            <Image src="/images/hero-1.jpg" alt="" fill sizes="270px" className="object-cover" />
          </div>
        </div>
        <p className="mt-10 max-w-sm text-center font-display text-2xl leading-snug text-ivory">
          Heirloom colour, <em className="text-gilt-300">everyday ease.</em>
        </p>
        <p className="mt-3 text-center font-label text-[0.68rem] uppercase tracking-[0.22em] text-gilt-500">Handcrafted jewellery</p>
      </aside>

      <main className="flex flex-col items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-10 text-center">
            <Wordmark size="lg" />
          </div>
          <div className="sf-panel p-7 sm:p-10">
            <h1 className="font-display text-[2rem] font-normal leading-tight text-jade-800">{title}</h1>
            {subtitle && <p className="mt-2 text-ink-muted">{subtitle}</p>}
            <div className="sf-ornament mb-8 mt-5 justify-start! before:hidden" aria-hidden="true">
              <i />
            </div>
            {children}
          </div>
          <p className="mt-8 text-center">
            <Link href="/" className="sf-link">
              Back to the shop
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export const authInputClass = 'sf-field';

export const authButtonClass = 'sf-btn sf-btn-jade w-full';
