/**
 * A section's heading as the approved board sets it: an optional Cinzel label, the Playfair
 * title, and the gold hairline-diamond-hairline ornament under it.
 */
export function SectionHeading({
  title,
  eyebrow,
  id,
  align = 'center',
  className = '',
}: {
  readonly title: React.ReactNode;
  readonly eyebrow?: string;
  readonly id?: string;
  readonly align?: 'center' | 'left';
  readonly className?: string;
}) {
  return (
    <div className={`${align === 'center' ? 'text-center' : 'text-left'} ${className}`}>
      {eyebrow && <p className="sf-eyebrow mb-2.5">{eyebrow}</p>}
      <h2 id={id} className="sf-title">
        {title}
      </h2>
      <Ornament className={`mt-4 ${align === 'left' ? 'justify-start!' : ''}`} />
    </div>
  );
}

export function Ornament({ className = '' }: { readonly className?: string }) {
  return (
    <div aria-hidden="true" className={`sf-ornament ${className}`}>
      <i />
    </div>
  );
}
