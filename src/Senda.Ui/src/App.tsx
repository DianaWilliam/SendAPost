import { AppShell } from './features/layout/AppShell';
import { ErrorBoundary } from './features/layout/ErrorBoundary';
import { useTranslation } from './i18n';

export function App() {
  const { t } = useTranslation();

  return (
    <ErrorBoundary scope={t('modals.errorScopeApplication')}>
      <AppShell />
    </ErrorBoundary>
  );
}
export default App;
