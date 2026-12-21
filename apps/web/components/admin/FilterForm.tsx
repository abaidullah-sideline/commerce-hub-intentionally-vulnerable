import type { ReactNode } from 'react';

/** A GET form for list filters; submitting resets pagination to page 1. */
export function FilterForm({ children }: { children: ReactNode }) {
  return (
    <form method="get" className="row card" role="search">
      {children}
      <button type="submit" className="secondary">
        Filter
      </button>
    </form>
  );
}
