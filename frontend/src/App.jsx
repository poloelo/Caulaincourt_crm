import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext.jsx';
import { ReferentielProvider } from './lib/ReferentielContext.jsx';
import Layout from './components/Layout.jsx';
import { Chargement } from './components/ui.jsx';
import ConnexionPage from './pages/ConnexionPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import RappelsPage from './pages/RappelsPage.jsx';
import ClientsPage from './pages/ClientsPage.jsx';
import ClientDetailPage from './pages/ClientDetailPage.jsx';
import CommandesPage from './pages/CommandesPage.jsx';
import EvenementsPage from './pages/EvenementsPage.jsx';
import StockPage from './pages/StockPage.jsx';
import ParametresPage from './pages/ParametresPage.jsx';
import { ChangementMotDePasseObligatoire } from './components/ChangementMotDePasse.jsx';

function RouteProtegee({ children, adminSeulement = false }) {
  const { utilisateur, chargement, estAdmin } = useAuth();
  if (chargement) return <Chargement texte="Ouverture de la session…" />;
  if (!utilisateur) return <Navigate to="/connexion" replace />;
  // Mot de passe initial ou réinitialisé : l'API refuse tout le reste.
  if (utilisateur.doit_changer_mdp) return <ChangementMotDePasseObligatoire />;
  if (adminSeulement && !estAdmin) return <Navigate to="/" replace />;
  return children;
}

function Routage() {
  return (
    <Routes>
      <Route path="/connexion" element={<ConnexionPage />} />
      <Route
        element={(
          <RouteProtegee>
            <ReferentielProvider>
              <Layout />
            </ReferentielProvider>
          </RouteProtegee>
        )}
      >
        <Route path="/" element={<DashboardPage />} />
        <Route path="/rappels" element={<RappelsPage />} />
        <Route path="/clients" element={<ClientsPage />} />
        <Route path="/clients/:id" element={<ClientDetailPage />} />
        <Route path="/commandes" element={<CommandesPage />} />
        <Route path="/evenements" element={<EvenementsPage />} />
        <Route path="/stock" element={<StockPage />} />
        <Route
          path="/parametres"
          element={<RouteProtegee adminSeulement><ParametresPage /></RouteProtegee>}
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routage />
    </AuthProvider>
  );
}
