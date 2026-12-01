import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import {
  api, stockageToken, surSessionExpiree, surMotDePasseAChanger,
} from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [utilisateur, setUtilisateur] = useState(null);
  const [chargement, setChargement] = useState(true);

  const deconnecter = useCallback(() => {
    stockageToken.effacer();
    setUtilisateur(null);
  }, []);

  // Au premier rendu : si un token traîne en localStorage, on le valide auprès
  // de l'API plutôt que de faire confiance à son contenu.
  useEffect(() => {
    let annule = false;
    (async () => {
      if (!stockageToken.lire()) { setChargement(false); return; }
      try {
        const { utilisateur: u } = await api.moi();
        if (!annule) setUtilisateur(u);
      } catch {
        stockageToken.effacer();
      } finally {
        if (!annule) setChargement(false);
      }
    })();
    return () => { annule = true; };
  }, []);

  useEffect(() => surSessionExpiree(deconnecter), [deconnecter]);
  useEffect(() => surMotDePasseAChanger(() => {
    api.moi().then(({ utilisateur: u }) => setUtilisateur(u)).catch(() => {});
  }), []);

  const connecter = useCallback(async (email, motDePasse) => {
    const { token, utilisateur: u } = await api.login(email, motDePasse);
    stockageToken.ecrire(token);
    setUtilisateur(u);
    return u;
  }, []);

  // Après un changement de mot de passe : le profil renvoyé par l'API remplace
  // l'ancien, ce qui lève l'écran de changement obligatoire.
  const majProfil = useCallback((u) => setUtilisateur(u), []);

  const valeur = useMemo(() => ({
    utilisateur,
    chargement,
    connecter,
    deconnecter,
    majProfil,
    estAdmin: utilisateur?.role === 'admin',
  }), [utilisateur, chargement, connecter, deconnecter, majProfil]);

  return <AuthContext.Provider value={valeur}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return ctx;
}
