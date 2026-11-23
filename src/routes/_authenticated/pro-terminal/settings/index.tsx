import { createFileRoute } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { SettingsView } from '@/features/terminal/components/settings-view';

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
      <SettingsView />
    </AppShell>
  );
}
