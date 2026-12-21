import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="card">
      <h1>Page not found</h1>
      <p className="muted">The page you were looking for does not exist or is not available to you.</p>
      <Link href="/">Back to the store</Link>
    </div>
  );
}
