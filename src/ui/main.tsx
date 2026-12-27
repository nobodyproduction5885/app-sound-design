import { h, mount } from './react.js';
import { App } from './App.js';
const root = document.getElementById('root');
if (!root)
    throw new Error('Application root is missing.');
mount(root, <App />);
