import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionForm } from '@/components/ActionForm';
import { Money, Pagination, Status } from '@/components/ui';
import type { ActionState } from '@/lib/actions/state';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

afterEach(cleanup);

describe('ui components', () => {
  it('renders money with an optional compare-at price', () => {
    render(<Money minor={1999} compareAt={2499} />);
    expect(screen.getByText('$19.99')).toBeTruthy();
    expect(screen.getByText('$24.99').tagName).toBe('S');
  });

  it('renders a status badge with a humanized label', () => {
    render(<Status value="pending_payment" />);
    expect(screen.getByText('Pending payment').className).toContain('pending_payment');
  });

  it('keeps filters in pagination links and hides when there is one page', () => {
    const { container, rerender } = render(<Pagination basePath="/admin/orders" page={2} pageSize={10} total={35} params={{ status: 'paid' }} />);
    const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/admin/orders?status=paid&page=1', '/admin/orders?status=paid&page=3']);
    rerender(<Pagination basePath="/x" page={1} pageSize={10} total={5} />);
    expect(container.querySelector('nav')).toBeNull();
  });
});

describe('ActionForm', () => {
  it('submits form data to the action and shows its message and field errors', async () => {
    const action = vi.fn(
      async (_state: ActionState, form: FormData): Promise<ActionState> => ({
        ok: false,
        message: `Rejected ${String(form.get('code'))}`,
        fieldErrors: { code: 'unknown code' },
      }),
    );
    render(
      <ActionForm action={action} submitLabel="Apply">
        <input name="code" defaultValue="SPRING" />
      </ActionForm>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    });
    expect(action).toHaveBeenCalledOnce();
    expect((await screen.findByRole('alert')).textContent).toBe('Rejected SPRING');
    expect(screen.getByText('code: unknown code')).toBeTruthy();
  });

  it('shows success as a status message', async () => {
    const action = vi.fn(async (): Promise<ActionState> => ({ ok: true, message: 'Saved.' }));
    render(
      <ActionForm action={action} submitLabel="Save">
        <span />
      </ActionForm>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect((await screen.findByRole('status')).textContent).toBe('Saved.');
  });
});
