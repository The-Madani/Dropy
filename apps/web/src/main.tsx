import ReactDOM from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource/vazirmatn/arabic-400.css';
import '@fontsource/vazirmatn/arabic-500.css';
import '@fontsource/vazirmatn/arabic-600.css';
import '@fontsource/vazirmatn/arabic-700.css';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.VITE_NATIVE_PROBE === '1') {
  void import('./native-probe').then(({ runNativeTransportProbe }) => {
    window.__DROPY_RUN_NATIVE_PROBE__ = runNativeTransportProbe;
  });
}
