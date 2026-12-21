import { listingById, setListingStatus } from '@/lib/listings';
import { authErrorResponse, requireStaff } from '@/lib/session';

type Context = { params: Promise<{ id: string }> };

async function loadForStaff(id: string) {
  await requireStaff();
  return listingById(id);
}

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  try {
    const listing = await loadForStaff(id);
    return listing ? Response.json(listing) : Response.json({ error: 'not found' }, { status: 404 });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const { status } = (await request.json()) as { status?: string };
  if (status !== 'live' && status !== 'paused' && status !== 'draft') {
    return Response.json({ error: 'status must be live, paused or draft' }, { status: 400 });
  }
  if (!listingById(id)) return Response.json({ error: 'not found' }, { status: 404 });
  setListingStatus(id, status);
  return Response.json({ ok: true });
}
