import 'server-only';
import { notFound } from 'next/navigation';
import { ApiError } from '@commerce-hub/contracts';

/** Renders the not-found page when the API reports a missing (or not visible) resource. */
export async function orNotFound<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
}
