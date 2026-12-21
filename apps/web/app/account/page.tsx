import type { Metadata } from 'next';
import { ActionForm } from '@/components/ActionForm';
import { changePasswordAction, updateProfileAction } from '@/lib/actions/account';
import { requireUser } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Your account' };

export default async function AccountPage() {
  const user = await requireUser('/account');
  return (
    <>
      <h1>Your account</h1>
      <section className="card">
        <h2>Profile</h2>
        <ActionForm action={updateProfileAction} submitLabel="Save profile">
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" value={user.email} readOnly disabled />
          </div>
          <div className="field">
            <label htmlFor="fullName">Full name</label>
            <input id="fullName" name="fullName" defaultValue={user.fullName} required maxLength={120} autoComplete="name" />
          </div>
        </ActionForm>
      </section>
      <section className="card">
        <h2>Change password</h2>
        <ActionForm action={changePasswordAction} submitLabel="Change password" resetOnSuccess>
          <div className="field">
            <label htmlFor="currentPassword">Current password</label>
            <input id="currentPassword" name="currentPassword" type="password" required autoComplete="current-password" maxLength={128} />
          </div>
          <div className="field">
            <label htmlFor="newPassword">New password</label>
            <input id="newPassword" name="newPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
          </div>
          <div className="field">
            <label htmlFor="confirmPassword">Confirm new password</label>
            <input id="confirmPassword" name="confirmPassword" type="password" required maxLength={128} autoComplete="new-password" />
          </div>
        </ActionForm>
      </section>
    </>
  );
}
