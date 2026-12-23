import {ScreenErrorBoundary} from './components/ScreenErrorBoundary';
import { createRoot } from 'react-dom/client';
import AdminApp from './AdminApp.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<ScreenErrorBoundary><AdminApp /></ScreenErrorBoundary>);
