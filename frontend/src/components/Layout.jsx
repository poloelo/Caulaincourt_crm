import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ModaleMotDePasse } from './ChangementMotDePasse.jsx';

const LIENS = [
  { to: '/', libelle: 'Tableau de bord', exact: true },
  { to: '/rappels', libelle: 'Rappels' },
  { to: '/clients', libelle: 'Clients' },
  { to: '/commandes', libelle: 'Commandes' },
  { to: '/evenements', libelle: 'Événements / RDV' },
  { to: '/stock', libelle: 'Stock' },
];

export default function Layout() {
  const { utilisateur, deconnecter, estAdmin } = useAuth();
  const navigate = useNavigate();
  const [modaleMdp, setModaleMdp] = useState(false);

  const liens = estAdmin ? [...LIENS, { to: '/parametres', libelle: 'Paramètres' }] : LIENS;

  return (
    <div className="app">
      <header className="entete">
        <div className="entete__marque">
          <span className="entete__logo">CAULAINCOURT</span>
          <span className="entete__sous-titre">CRM boutique</span>
        </div>

        <nav className="entete__nav">
          {liens.map((lien) => (
            <NavLink
              key={lien.to}
              to={lien.to}
              end={lien.exact}
              className={({ isActive }) => `entete__lien${isActive ? ' entete__lien--actif' : ''}`}
            >
              {lien.libelle}
            </NavLink>
          ))}
        </nav>

        <div className="entete__compte">
          <div className="entete__identite">
            <strong>{utilisateur.nom}</strong>
            <span>{estAdmin ? 'Administrateur' : utilisateur.boutique_nom}</span>
          </div>
          <button type="button" className="btn btn--fantome btn--petit" onClick={() => setModaleMdp(true)}>
            Mot de passe
          </button>
          <button
            type="button"
            className="btn btn--fantome btn--petit"
            onClick={() => { deconnecter(); navigate('/connexion'); }}
          >
            Déconnexion
          </button>
        </div>
      </header>

      <main className="contenu">
        <Outlet />
      </main>

      {modaleMdp && <ModaleMotDePasse onFermer={() => setModaleMdp(false)} />}
    </div>
  );
}
