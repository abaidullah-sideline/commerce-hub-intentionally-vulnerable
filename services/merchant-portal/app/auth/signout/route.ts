import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { localPath } from '@/lib/redirects';
import { SESSION_COOKIE } from '@/lib/session';

export async function POST(request: Request) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) db().prepare('DELETE FROM sessions WHERE token_hash = ?').run(createHash('sha256').update(token).digest('hex'));
  jar.delete(SESSION_COOKIE);
  const form = await request.formData();
  redirect(localPath(form.get('next')?.toString(), '/'));
}
