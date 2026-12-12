import '@fontsource/manrope/cyrillic-400.css';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/cyrillic-600.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/cyrillic-700.css';
import '@fontsource/manrope/latin-700.css';
import '@fontsource/cormorant-garamond/cyrillic-400.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { CatalogPage } from './features/catalog/CatalogPage';
import { OrdersPage } from './features/orders/OrdersPage';
import { OverviewPage } from './features/overview/OverviewPage';
import './app/theme.css';
import './shared/controls.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Кореневий елемент CRM відсутній.');
}

createRoot(root).render(
  <StrictMode>
    <App
      pages={{
        overview: <OverviewPage />,
        orders: <OrdersPage />,
        catalog: <CatalogPage />,
      }}
    />
  </StrictMode>,
);
