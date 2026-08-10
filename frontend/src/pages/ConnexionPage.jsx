import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { Alerte, Bouton, Champ, Chargement } from '../components/ui.jsx';

export default function ConnexionPage() {
  const { utilisateur, chargement, connecter } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  if (chargement) return <Chargement texte="Ouverture de la session…" />;
  if (utilisateur) return <Navigate to="/" replace />;

  const soumettre = async (e) => {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    try {
      await connecter(email, motDePasse);
      navigate('/');
    } catch (err) {
      setErreur(err.message);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="connexion">
      <form className="connexion__carte" onSubmit={soumettre}>
        <div className="connexion__marque">
          <span className="connexion__logo">CAULAINCOURT</span>
          <p className="connexion__accroche">
            Suivi client, paires, patines et soins — pour les 4 boutiques.
          </p>
        </div>

        <Alerte ton="erreur">{erreur}</Alerte>

        <Champ label="Email">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
          />
        </Champ>

        <Champ label="Mot de passe">
          <input
            type="password"
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
            autoComplete="current-password"
            required
          />
        </Champ>

        <Bouton variante="primaire" type="submit" disabled={envoi}>
          {envoi ? 'Connexion…' : 'Se connecter'}
        </Bouton>

        <p className="connexion__aide">
          Comptes de démonstration : <code>admin@caulaincourt.paris</code> ou{' '}
          <code>vendeur1@caulaincourt.paris</code> — mot de passe <code>caulaincourt</code>.
        </p>
      </form>
    </div>
  );
}
