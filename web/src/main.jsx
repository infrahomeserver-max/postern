import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './prefs.js';
import { watchLabels } from './labels.js';
createRoot(document.getElementById('root')).render(<App />);
watchLabels();
