import { ui, useUi } from '../store';
import { Empty, Tabs, Window } from '../common';
import type { CompanyTab } from '../../worker/protocol';
import { OverviewTab } from './OverviewTab';
import { TeamTab } from './TeamTab';
import { HireTab } from './HireTab';
import { ReputationTab } from './ReputationTab';
import { OfficesTab } from './OfficesTab';

const TABS: { id: CompanyTab; label: string; key: string }[] = [
  { id: 'resumen', label: 'Resumen global', key: 'B' },
  { id: 'equipo', label: 'Equipo', key: 'G' },
  { id: 'contratar', label: 'Mercado laboral', key: '' },
  { id: 'reputacion', label: 'Reputación', key: 'U' },
  { id: 'oficinas', label: 'Oficinas', key: 'O' },
];

const SUBTITLE: Record<CompanyTab, string> = {
  resumen: 'Tu empresa en el mundo: países, capacidad por tecnología, patrimonio y posición frente a los competidores',
  equipo: 'Plantilla, salarios frente al mercado, moral, carga y aporte a cada proyecto',
  contratar: 'Candidatos por país con su costo e impacto cuantificado; personal de los competidores',
  reputacion: 'Gobierno y comunidades por país, clientes en todo el mundo: causas, historial y efectos',
  oficinas: 'Representante → oficina local → sede regional: capacidad, costos y efectos',
};

/** Fase 6: ventana Empresa (resumen global, equipo, mercado laboral, reputación y oficinas). */
export function CompanyWindow() {
  const tab = useUi((s) => s.companyTab);
  const alerts = useUi((s) => s.views?.team?.alerts ?? 0);
  const ready = useUi((s) => !!s.views?.team);
  return (
    <Window title="Empresa" subtitle={SUBTITLE[tab]} width={1280} onClose={() => ui.openWindow(null)} testId="company-window">
      <Tabs
        tabs={TABS.map((t) => ({
          id: t.id,
          label: <>{t.label}{t.key && <kbd style={{ marginLeft: 6 }}>{t.key}</kbd>}</>,
          badge: t.id === 'equipo' && alerts > 0 ? <span className="tab-dot" style={{ background: 'var(--warn)' }}>{alerts}</span> : undefined,
        }))}
        value={tab}
        onChange={(t) => ui.setCompanyTab(t)}
      />
      <div className="window-body scroll">
        {!ready ? <Empty>El mundo aún no está activo.</Empty> : (
          <>
            {tab === 'resumen' && <OverviewTab />}
            {tab === 'equipo' && <TeamTab />}
            {tab === 'contratar' && <HireTab />}
            {tab === 'reputacion' && <ReputationTab />}
            {tab === 'oficinas' && <OfficesTab />}
          </>
        )}
      </div>
    </Window>
  );
}
