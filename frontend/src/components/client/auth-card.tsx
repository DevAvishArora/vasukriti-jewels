import Link from 'next/link';

/** The brand header and bordered card the login and password pages share. */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-12">
          <Link href="/">
            <span className="block text-2xl font-light text-gray-900 uppercase tracking-widest mb-2">Vasukriti</span>
          </Link>
          <p className="text-xs font-light uppercase tracking-wider" style={{ color: '#7e1219' }}>
            Jewels
          </p>
        </div>
        <div className="bg-white border-2 border-gray-900 p-8">
          <div className="mb-8">
            <h1 className="text-2xl font-light tracking-wide text-gray-900 mb-2">{title}</h1>
            {subtitle && <p className="text-sm font-light text-gray-600">{subtitle}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export const authInputClass =
  'w-full px-4 py-3 border border-gray-200 text-sm font-light text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 transition-colors disabled:opacity-50';

export const authButtonClass =
  'w-full flex items-center justify-center gap-2 px-6 py-3 text-sm font-light uppercase tracking-wider text-white hover:opacity-90 transition-opacity disabled:opacity-50';
