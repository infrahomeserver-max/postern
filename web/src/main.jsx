import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import WinBar from './WinBar.jsx';
import './styles.css';
import './prefs.js';
import { watchLabels } from './labels.js';
createRoot(document.getElementById('root')).render(<div className="win"><WinBar /><div className="win-page"><App /></div></div>);
watchLabels();
