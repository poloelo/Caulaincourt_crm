import { useState } from 'react';
import { api } from '../api/client.js';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';
import { dateDuJour, formatDate } from '../lib/format.js';

const TYPES = [
  { valeur: 'libre', libelle: 'Personnalisé', aide: 'Une relance qui ne rentre dans aucune catégorie automatique.' },
  { valeur: 'soin', libelle: 'Soin', aide: 'Prochain entretien d’une paire.' },
  { valeur: 'renouvellement', libelle: 'Renouvellement', aide: 'Proposer une nouvelle paire.' },
];

/**
 * Création manuelle d'un rappel.
 *
 * Les types générés automatiquement (fournisseur, relances VIP) ne sont pas
 * proposés : ils naissent d'une commande MTO ou du statut VIP du client, les
 * saisir à la main créerait des doublons que l'API refuserait.
 */
export default function FormulaireRappel({ client, paires = [], onFermer, onCree }) {
  const [form, setForm] = useState({
    type: 'libre',
    libelle: '',
    date_echeance: dateDuJour(),
    paire_id: '',
    commentaire: '',
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });
  // Un rappel de soin porte sur une paire : sans paire, le type n'est pas
  // proposé (l'API le refuserait), et la paire devient obligatoire.
  const types = paires.length > 0 ? TYPES : TYPES.filter((t) => t.valeur !== 'soin');
  const typeChoisi = types.find((t) => t.valeur === form.type);
  const paireObligatoire = form.type === 'soin';

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const { rappel } = await api.creerRappel({
        client_id: client.id,
        type: form.type,
        libelle: form.libelle || null,
        date_echeance: form.date_echeance,
        paire_id: form.paire_id ? Number(form.paire_id) : null,
        commentaire: form.commentaire || null,
      });
      onCree(rappel);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre="Nouveau rappel" onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>

        <div className="grille-form">
          <Champ label="Type" aide={typeChoisi?.aide}>
            <select value={form.type} onChange={maj('type')}>
              {types.map((t) => <option key={t.valeur} value={t.valeur}>{t.libelle}</option>)}
            </select>
          </Champ>

          <Champ label="Échéance *">
            <input type="date" value={form.date_echeance} onChange={maj('date_echeance')} required />
          </Champ>
        </div>

        <Champ
          label={form.type === 'libre' ? 'Intitulé *' : 'Intitulé'}
          aide="Ce que l’équipe verra dans la file de rappels."
        >
          <input
            value={form.libelle}
            onChange={maj('libelle')}
            required={form.type === 'libre'}
            placeholder="Rappeler pour le ressemelage"
          />
        </Champ>

        {paires.length > 0 && (
          <Champ
            label={paireObligatoire ? 'Paire concernée *' : 'Paire concernée'}
            aide={paireObligatoire ? 'Le soin porte sur quelle paire ?' : 'Facultatif — laisser vide pour un rappel client.'}
          >
            <select value={form.paire_id} onChange={maj('paire_id')} required={paireObligatoire}>
              <option value="">{paireObligatoire ? '— Choisir la paire —' : '— Aucune paire —'}</option>
              {paires.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.modele_libelle} — achetée le {formatDate(p.date_achat)}
                </option>
              ))}
            </select>
          </Champ>
        )}

        <Champ label="Note">
          <textarea rows="2" value={form.commentaire} onChange={maj('commentaire')} />
        </Champ>

        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Création…' : 'Créer le rappel'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
