import { useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';

const AIDE = '10 caractères minimum, au moins une lettre et un chiffre.';

/** Formulaire commun : écran obligatoire et modale « Mot de passe ». */
function FormulaireMotDePasse({ onTermine, onAnnuler, libelleValider = 'Changer le mot de passe' }) {
  const { majProfil } = useAuth();
  const [form, setForm] = useState({ actuel: '', nouveau: '', confirmation: '' });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setErreur(null);
    if (form.nouveau !== form.confirmation) {
      setErreur('La confirmation ne correspond pas au nouveau mot de passe.');
      return;
    }
    setEnvoi(true);
    try {
      const { utilisateur } = await api.changerMotDePasse(form.actuel, form.nouveau);
      onTermine?.();
      majProfil(utilisateur);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <form onSubmit={soumettre}>
      <Alerte>{erreur}</Alerte>
      <Champ label="Mot de passe actuel">
        <input type="password" value={form.actuel} onChange={maj('actuel')} autoComplete="current-password" required />
      </Champ>
      <Champ label="Nouveau mot de passe" aide={AIDE}>
        <input type="password" value={form.nouveau} onChange={maj('nouveau')} autoComplete="new-password" required minLength={10} />
      </Champ>
      <Champ label="Confirmation">
        <input type="password" value={form.confirmation} onChange={maj('confirmation')} autoComplete="new-password" required minLength={10} />
      </Champ>
      <div className="modale__actions">
        {onAnnuler && <Bouton onClick={onAnnuler}>{onAnnuler.libelle ?? 'Annuler'}</Bouton>}
        <Bouton variante="primaire" type="submit" disabled={envoi}>
          {envoi ? 'Enregistrement…' : libelleValider}
        </Bouton>
      </div>
    </form>
  );
}

/** Écran plein, affiché tant que le compte porte un mot de passe initial. */
export function ChangementMotDePasseObligatoire() {
  const { utilisateur, deconnecter } = useAuth();
  const sortir = () => deconnecter();
  sortir.libelle = 'Se déconnecter';

  return (
    <div className="connexion">
      <div className="connexion__carte">
        <div className="connexion__marque">
          <span className="connexion__logo">CAULAINCOURT</span>
          <p className="connexion__accroche">
            Bonjour {utilisateur.nom}. Votre mot de passe a été défini par un
            administrateur : choisissez-en un personnel pour continuer.
          </p>
        </div>
        <FormulaireMotDePasse onAnnuler={sortir} libelleValider="Enregistrer et continuer" />
      </div>
    </div>
  );
}

/** Changement volontaire, depuis l'en-tête. */
export function ModaleMotDePasse({ onFermer }) {
  const [fait, setFait] = useState(false);
  return (
    <Modale titre="Changer mon mot de passe" onFermer={onFermer}>
      {fait ? (
        <>
          <Alerte ton="succes">Mot de passe modifié.</Alerte>
          <div className="modale__actions"><Bouton onClick={onFermer}>Fermer</Bouton></div>
        </>
      ) : (
        <FormulaireMotDePasse onTermine={() => setFait(true)} onAnnuler={onFermer} />
      )}
    </Modale>
  );
}
