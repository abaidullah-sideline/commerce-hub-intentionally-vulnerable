import Link from 'next/link';
import { logoutAction } from '@/lib/actions/auth';
import { getApi } from '@/lib/server/api';
import { getCurrentUser } from '@/lib/server/session';

async function cartCount(): Promise<number> {
  try {
    return (await (await getApi()).cart()).itemCount;
  } catch {
    return 0;
  }
}

export async function SiteHeader() {
  const [user, count] = await Promise.all([getCurrentUser(), cartCount()]);
  return (
    <header className="site-header">
      <div className="container">
        <Link href="/" className="brand">
          Commerce<span>Hub</span>
        </Link>
        <form action="/products" className="site-search" role="search">
          <input type="search" name="q" placeholder="Search products" aria-label="Search products" maxLength={100} />
          <button type="submit">Search</button>
        </form>
        <nav className="site-nav" aria-label="Main">
          <Link href="/products">Shop</Link>
          <Link href="/cart" className="cart-link">
            Cart{count > 0 && <span className="badge-count">{count}</span>}
          </Link>
          {user ? (
            <>
              {user.role !== 'customer' && <Link href="/admin">Back office</Link>}
              <Link href="/account">{user.fullName.split(' ')[0]}</Link>
              <form action={logoutAction}>
                <button type="submit" className="link">
                  Sign out
                </button>
              </form>
            </>
          ) : (
            <Link href="/login">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
