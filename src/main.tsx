// @node: F1.7
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installBrowserCssProbe } from './engine/checks/cssProbeBrowser';
import './styles.css';
import './styles/screen1.css';
import './styles/screen2.css';
import './styles/screen3.css'; // @node: F16.1
import './styles/screen4.css'; // @node: F17.2

installBrowserCssProbe(); // @node: F12.4
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element.');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
