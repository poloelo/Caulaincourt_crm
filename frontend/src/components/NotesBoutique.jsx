import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { Alerte, Bouton, Carte, Chargement } from './ui.jsx';

/**
 * Bloc-notes d'organisation interne, une note par boutique.
 * L'enregistrement est explicite : un mémo ne doit pas partir en base à chaque
 * frappe, et l'équipe doit voir que c'est sauvegardé.
 */
export default function NotesBoutique({ boutiqueId, boutiqueNom }) {
  const [contenu, setContenu] = useState('');
  const [enregistre, setEnregistre] = useState(null);
  const [modifie, setModifie] = useState(false);
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const [chargement, setChargement] = useState(true);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const { note } = await api.note(boutiqueId ? { boutique_id: boutiqueId } : {});
      setContenu(note.contenu ?? '');
      setEnregistre(note.updated_at);
      setModifie(false);
      setErreur(null);
    } catch (e) {
      setErreur(e.message);
    } finally {
      setChargement(false);
    }
  }, [boutiqueId]);

  // La zone de saisie n'apparaît qu'une fois la note chargée : sans ça, une
  // frappe rapide juste après un changement de boutique serait écrasée par la
  // réponse de l'API qui arrive derrière.
  useEffect(() => { charger(); }, [charger]);

  const sauvegarder = async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      const { note } = await api.ecrireNote(
        boutiqueId ? { contenu, boutique_id: boutiqueId } : { contenu },
      );
      setEnregistre(note.updated_at);
      setModifie(false);
    } catch (e) {
      setErreur(e.message);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Carte
      titre="Notes de la boutique"
      action={modifie
        ? <Bouton variante="primaire" taille="petit" onClick={sauvegarder} disabled={envoi}>Enregistrer</Bouton>
        : <span className="cellule__secondaire">{enregistre ? 'À jour' : ''}</span>}
    >
      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>
      {chargement ? <Chargement /> : (
        <textarea
          className="notes-boutique"
          rows="7"
          value={contenu}
          placeholder={`Organisation interne${boutiqueNom ? ` — ${boutiqueNom}` : ''} : commandes à passer, consignes, points d’équipe…`}
          onChange={(e) => { setContenu(e.target.value); setModifie(true); }}
        />
      )}
    </Carte>
  );
}
