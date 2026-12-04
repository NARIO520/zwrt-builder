import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import './styles/tokens.css';
import './styles/global.css';
import './styles/layout-portrait.css';
import './styles/layout-landscape.css';
import './styles/ui.css';
import './styles/mahjong.css';
import './styles/doudizhu.css';

const container = document.getElementById('root');
if (!container) {
  // index.html 里必定存在 #root；缺失属于打包配置错误，直接抛出更利于定位。
  throw new Error('找不到 #root 挂载点，index.html 可能被破坏');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
