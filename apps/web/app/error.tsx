'use client';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card">
      <h1>Something went wrong</h1>
      <p className="muted">
        Please try again. If the problem continues, quote reference <code>{error.digest ?? 'n/a'}</code>.
      </p>
      <button onClick={() => reset()}>Try again</button>
    </div>
  );
}
