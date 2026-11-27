
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';
import { setupCameraRestore } from './utils/nativeCamera';
setupCameraRestore();

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<App />);
