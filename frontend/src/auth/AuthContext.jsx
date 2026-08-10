import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import { api, stockageToken, surSessionExpiree } from '../api/client.js';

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

  const connecter = useCallback(async (email, motDePasse) => {
    const { token, utilisateur: u } = await api.login(email, motDePasse);
    stockageToken.ecrire(token);
    setUtilisateur(u);
    return u;
  }, []);

  const valeur = useMemo(() => ({
    utilisateur,
    chargement,
    connecter,
    deconnecter,
    estAdmin: utilisateur?.role === 'admin',
  }), [utilisateur, chargement, connecter, deconnecter]);

  return <AuthContext.Provider value={valeur}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return ctx;
}
