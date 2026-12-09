import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App, ErrorBoundary } from './App';
import { SyncProvider } from './sync/provider';
import './styles.css';

registerSW();

createRoot(document.getElementById('root')!).render(<ErrorBoundary><SyncProvider><App /></SyncProvider></ErrorBoundary>);
