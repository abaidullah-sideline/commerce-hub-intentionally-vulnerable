import { redirect } from 'next/navigation';
import { TemplateEditor } from '@/components/TemplateEditor';
import { getSession } from '@/lib/session';

export default async function TemplatesPage() {
  const session = await getSession();
  if (!session) redirect('/auth/signin?next=/settings/templates');
  return (
    <main>
      <h1>Templates</h1>
      <TemplateEditor />
    </main>
  );
}
