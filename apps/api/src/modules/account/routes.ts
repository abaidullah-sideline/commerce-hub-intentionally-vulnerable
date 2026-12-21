import { Router } from 'express';
import { addressInput, addressUpdate, changePasswordRequest, idParam, updateProfileRequest } from '@commerce-hub/contracts';
import { requireUser } from '../../platform/auth.ts';
import { currentUserId, parseBody, parseParam } from '../../platform/http.ts';
import type { SessionManager } from '../../platform/session.ts';
import type { AccountService } from './service.ts';

export function accountRoutes(account: AccountService, sessions: SessionManager): Router {
  const router = Router();
  router.use('/account', requireUser);

  router.patch('/account/profile', (req, res) => {
    const { fullName } = parseBody(updateProfileRequest, req);
    account.updateProfile(currentUserId(req), fullName);
    const user = req.session?.user ? { ...req.session.user, fullName } : null;
    res.json({ user });
  });

  router.post('/account/password', async (req, res) => {
    const body = parseBody(changePasswordRequest, req);
    const userId = currentUserId(req);
    await account.changePassword(userId, body.currentPassword, body.newPassword);
    // Sign out every other device; the current session stays valid.
    sessions.revokeAllForUser(userId, req.session?.idHash);
    res.status(204).end();
  });

  router.get('/account/addresses', (req, res) => {
    res.json({ items: account.addresses(currentUserId(req)) });
  });

  router.post('/account/addresses', (req, res) => {
    res.status(201).json({ address: account.addAddress(currentUserId(req), parseBody(addressInput, req)) });
  });

  router.patch('/account/addresses/:id', (req, res) => {
    res.json({ address: account.updateAddress(currentUserId(req), parseParam(idParam, req, 'id'), parseBody(addressUpdate, req)) });
  });

  router.delete('/account/addresses/:id', (req, res) => {
    account.deleteAddress(currentUserId(req), parseParam(idParam, req, 'id'));
    res.status(204).end();
  });

  return router;
}
