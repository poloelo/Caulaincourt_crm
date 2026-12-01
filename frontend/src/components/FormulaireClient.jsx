import { useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';

/**
 * Création et édition d'un client, partagées par la liste et la fiche.
 *
 * Cocher VIP déclenche côté API la création des trois relances annuelles
 * (anniversaire, collection hiver, collection été) ; le décocher annule celles
 * qui sont encore ouvertes. L'encart sous la case l'annonce avant validation.
 */
export default function FormulaireClient({ client = null, onFermer, onEnregistre }) {
  const { estAdmin, utilisateur } = useAuth();
  const { boutiques } = useReferentiel();
  const edition = client !== null;

  const [form, setForm] = useState({
    nom: client?.nom ?? '',
    prenom: client?.prenom ?? '',
    email: client?.email ?? '',
    telephone: client?.telephone ?? '',
    date_anniversaire: client?.date_anniversaire ?? '',
    vip: Boolean(client?.vip),
    consentement_marketing: Boolean(client?.consentement_marketing),
    notes: client?.notes ?? '',
    boutique_referente_id: client?.boutique_referente_id
      ?? (estAdmin ? (boutiques[0]?.id ?? '') : utilisateur.boutique_id),
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);

    const donnees = {
      nom: form.nom,
      prenom: form.prenom,
      email: form.email,
      telephone: form.telephone,
      date_anniversaire: form.date_anniversaire || null,
      vip: form.vip,
      consentement_marketing: form.consentement_marketing,
      notes: form.notes,
    };
    if (estAdmin) donnees.boutique_referente_id = Number(form.boutique_referente_id);

    try {
      const reponse = edition
        ? await api.majClient(client.id, donnees)
        : await api.creerClient(donnees);
      onEnregistre(reponse);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  const vipActive = form.vip && !client?.vip;
  const vipRetire = !form.vip && client?.vip;

  return (
    <Modale titre={edition ? 'Modifier le client' : 'Nouveau client'} onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>

        <div className="grille-form">
          <Champ label="Nom *"><input value={form.nom} onChange={maj('nom')} required /></Champ>
          <Champ label="Prénom"><input value={form.prenom} onChange={maj('prenom')} /></Champ>
          <Champ label="Email"><input type="email" value={form.email} onChange={maj('email')} /></Champ>
          <Champ label="Téléphone"><input value={form.telephone} onChange={maj('telephone')} /></Champ>
          <Champ label="Date d’anniversaire" aide="Sert au rappel annuel des clients VIP.">
            <input type="date" value={form.date_anniversaire} onChange={maj('date_anniversaire')} />
          </Champ>
          {estAdmin && (
            <Champ label="Boutique référente">
              <select value={form.boutique_referente_id} onChange={maj('boutique_referente_id')}>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>

        <label className="case">
          <input
            type="checkbox"
            checked={form.vip}
            onChange={(e) => setForm({ ...form, vip: e.target.checked })}
          />
          <span>⭐ Client VIP</span>
        </label>

        {vipActive && (
          <p className="note-info">
            Trois relances annuelles seront créées : collection hiver, collection été
            {form.date_anniversaire
              ? ' et anniversaire.'
              : ' — le rappel d’anniversaire attendra que la date soit renseignée.'}
          </p>
        )}
        {vipRetire && (
          <p className="note-info note-info--attention">
            Les relances annuelles encore ouvertes de ce client seront supprimées.
            Celles déjà traitées restent dans l’historique.
          </p>
        )}

        <label className="case">
          <input
            type="checkbox"
            checked={form.consentement_marketing}
            onChange={(e) => setForm({ ...form, consentement_marketing: e.target.checked })}
          />
          <span>
            Le client accepte d’être sollicité (invitations, sorties de collection, offres)
          </span>
        </label>
        <p className="champ__aide">
          À cocher seulement si le client l’a demandé ou accepté explicitement. Les rappels
          d’entretien de ses paires n’en dépendent pas.
        </p>

        <Champ label="Notes" aide="Préférences et informations utiles au service — pas de données de santé ni d’appréciation personnelle.">
          <textarea rows="3" value={form.notes} onChange={maj('notes')} />
        </Champ>

        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : edition ? 'Enregistrer' : 'Créer le client'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
