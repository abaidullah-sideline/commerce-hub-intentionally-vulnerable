import { db } from '@/lib/db';
import { authErrorResponse, requireStaff } from '@/lib/session';

export async function GET(request: Request) {
  try {
    await requireStaff();
  } catch (error) {
    return authErrorResponse(error);
  }
  const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  const rows = db()
    .prepare("SELECT id, display_name, email, role, created_at FROM sellers WHERE display_name LIKE ? ESCAPE '\\' ORDER BY display_name LIMIT 100")
    .all(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return Response.json({ items: rows });
}
