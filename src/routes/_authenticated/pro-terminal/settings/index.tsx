import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { SettingsView } from '@/features/terminal/components/settings-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/settings/')({
  head: () => ({
    meta: [
      { title: 'Configurações — Terminal Pro' },
      { name: 'description', content: "Configurações de monitoramento e wallet tracking." },
      { "property": "og:title", "content": "Configurações — Terminal Pro" },
      { "property": "og:description", "content": "Configurações de monitoramento e wallet tracking." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  return (
    <AppShell>
      <Link
        to='/pro-terminal'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <SettingsView />
    </AppShell>
  );
}
