/**
 * Wraps every customer-facing page in the `.sf` scope that globals.css styles: the Emerald
 * Darbar look. The admin panel is outside it and keeps its own look. The fonts' variables are set
 * on <body> by the root layout, so toasts (rendered outside this wrapper) can use them too.
 */
export function StorefrontRoot({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="sf">{children}</div>;
}
