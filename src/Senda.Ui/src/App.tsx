import { AppShell } from './features/layout/AppShell';
import { ErrorBoundary } from './features/layout/ErrorBoundary';

export function App() {
  return (
    <ErrorBoundary scope="Application">
      <AppShell />
    </ErrorBoundary>
  );
}
export default App;
