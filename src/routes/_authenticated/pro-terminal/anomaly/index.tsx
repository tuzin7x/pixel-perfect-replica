import { createFileRoute } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { AnomalyRadarView } from '@/features/terminal/components/anomaly-radar-view';

export const Route = createFileRoute('/_authenticated/pro-terminal/anomaly/')({
  head: () => ({
    meta: [
      { title: 'Radar de Anomalias — Terminal Pro' },
      { name: 'description', content: "Detecção de anomalias em trades de carteiras." },
      { "property": "og:title", "content": "Radar de Anomalias — Terminal Pro" },
      { "property": "og:description", "content": "Detecção de anomalias em trades de carteiras." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: AnomalyPage,
});

function AnomalyPage() {
  return (
    <AppShell>
      <AnomalyRadarView />
    </AppShell>
  );
}
