import React from 'react';import {createRoot} from 'react-dom/client';import {App} from './ui';import './style.css';import './refined.css';import './notices.css';import './panel-finish.css';import './settings-finish.css';
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
