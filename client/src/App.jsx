import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import { AppProvider } from './context/AppContext.jsx';
import AppGuidePage from './pages/AppGuidePage.jsx';
import GuidePage from './pages/GuidePage.jsx';
import HomePage from './pages/HomePage.jsx';
import MarketPage from './pages/MarketPage.jsx';
import OnboardingPage from './pages/OnboardingPage.jsx';
import PlotPage from './pages/PlotPage.jsx';
import SplashPage from './pages/SplashPage.jsx';
import VerifyPage from './pages/VerifyPage.jsx';

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<SplashPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/guide" element={<GuidePage />} />

          <Route path="/app" element={<AppLayout />}>
            <Route index element={<Navigate to="/app/home" replace />} />
            <Route path="home" element={<HomePage />} />
            <Route path="market" element={<MarketPage />} />
            <Route path="plot" element={<PlotPage />} />
            <Route path="guide" element={<AppGuidePage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
