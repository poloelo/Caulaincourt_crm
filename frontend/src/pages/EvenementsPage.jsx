import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import {
  Alerte, Badge, Bouton, Carte, Champ, Chargement, Modale, Vide,
} from '../components/ui.jsx';
import {
  AIDE_VISIBILITE, LIBELLE_VISIBILITE, dateDuJour, dateLocaleIso, formatDate,
} from '../lib/format.js';

export const LIBELLE_STATUT_EVENEMENT = { prevu: 'Prévu', honore: 'Honoré', annule: 'Annulé' };
const TON_STATUT_EVENEMENT = { prevu: 'ouvert', honore: 'succes', annule: 'neutre' };

function ModaleEvenement({ evenement = null, boutiqueParDefaut, onFermer, onEnregistre }) {
  const { estAdmin, utilisateur } = useAuth();
  const { boutiques } = useReferentiel();
  const edition = evenement !== null;
  const [form, setForm] = useState({
    titre: evenement?.titre ?? '',
    date: evenement?.date ?? dateDuJour(),
    heure: evenement?.heure ?? '',
    note: evenement?.note ?? '',
    visibilite: evenement?.visibilite ?? 'boutique',
    // Un admin n'est rattaché à aucune boutique : il doit désigner celle dont
    // l'agenda accueille l'événement. Un vendeur, lui, est toujours ramené à la
    // sienne — la liste des boutiques est triée par nom, s'en servir comme
    // valeur par défaut lui ferait proposer la boutique d'un autre.
    boutique_id: evenement?.boutique_id
      ?? (estAdmin ? (boutiqueParDefaut ?? boutiques[0]?.id ?? '') : utilisateur.boutique_id),
  });
  // Seul l'auteur peut changer la visibilité d'un événement existant.
  const peutChangerVisibilite = !edition || evenement.cree_par === utilisateur.id;
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const donnees = {
      titre: form.titre,
      date: form.date,
      heure: form.heure || null,
      note: form.note || null,
    };
    if (peutChangerVisibilite) donnees.visibilite = form.visibilite;
    try {
      if (edition) await api.majEvenement(evenement.id, donnees);
      else await api.creerEvenement({ ...donnees, boutique_id: Number(form.boutique_id) });
      onEnregistre();
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre={edition ? 'Modifier l’événement' : 'Nouvel événement / RDV'} onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <Champ label="Titre *">
          <input value={form.titre} onChange={maj('titre')} required placeholder="Journée patine sur mesure" />
        </Champ>
        <div className="grille-form">
          <Champ label="Date *">
            <input type="date" value={form.date} onChange={maj('date')} required />
          </Champ>
          <Champ label="Heure" aide="Facultatif, format HH:MM.">
            <input type="time" value={form.heure} onChange={maj('heure')} />
          </Champ>
          <Champ
            label="Visibilité *"
            aide={peutChangerVisibilite
              ? AIDE_VISIBILITE[form.visibilite]
              : 'Seul l’auteur peut changer la visibilité.'}
          >
            <select value={form.visibilite} onChange={maj('visibilite')} disabled={!peutChangerVisibilite}>
              {Object.entries(LIBELLE_VISIBILITE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Champ>
          {estAdmin && !edition && (
            <Champ label="Boutique *">
              <select value={form.boutique_id} onChange={maj('boutique_id')} required>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>
        <Champ label="Note">
          <textarea rows="3" value={form.note} onChange={maj('note')} />
        </Champ>
        <p className="note-info">
          L’agenda sert aux rendez-vous et à l’organisation de la boutique. Pour ne pas
          oublier de <strong>relancer un client</strong>, créez plutôt un rappel depuis sa
          fiche : seuls les rappels entrent dans la file « Rappels » et les relances du jour.
        </p>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Enregistrer'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}

const jourPrecedent = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return dateLocaleIso(d);
};

export default function EvenementsPage() {
  const { estAdmin } = useAuth();
  const { boutiques } = useReferentiel();
  const [boutiqueId, setBoutiqueId] = useState('');
  const [visibilite, setVisibilite] = useState('');
  // 'a_venir' | 'a_solder' (passés encore « prévus ») | 'tous'
  const [periode, setPeriode] = useState('a_venir');
  const [evenements, setEvenements] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [modale, setModale] = useState(null);

  const charger = useCallback(async () => {
    try {
      const params = { visibilite };
      if (estAdmin && boutiqueId) params.boutique_id = boutiqueId;
      if (periode === 'a_venir') params.du = dateDuJour();
      if (periode === 'a_solder') {
        params.statut = 'prevu';
        params.au = jourPrecedent(dateDuJour());
      }
      const { evenements: liste } = await api.evenements(params);
      setEvenements(liste);
    } catch (e) {
      setErreur(e.message);
    }
  }, [estAdmin, boutiqueId, periode, visibilite]);

  const changerStatut = async (evenement, statut) => {
    try {
      await api.majEvenement(evenement.id, { statut });
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  useEffect(() => { charger(); }, [charger]);

  const supprimer = async (evenement) => {
    if (!window.confirm(`Supprimer « ${evenement.titre} » ?`)) return;
    try {
      await api.supprimerEvenement(evenement.id);
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Événements / RDV</h1>
          <p className="page__sous-titre">
            {evenements ? `${evenements.length} entrée${evenements.length > 1 ? 's' : ''}` : '…'}
            {' · '}visibles dans le calendrier du tableau de bord
          </p>
        </div>
        <Bouton variante="primaire" onClick={() => setModale({})}>+ Nouvel événement</Bouton>
      </div>

      <Carte className="carte--filtres">
        <div className="filtres">
          <label className="filtre">
            <span>Période</span>
            <select value={periode} onChange={(e) => setPeriode(e.target.value)}>
              <option value="a_venir">À venir</option>
              <option value="a_solder">Passés à solder</option>
              <option value="tous">Tout l’historique</option>
            </select>
          </label>
          <label className="filtre">
            <span>Visibilité</span>
            <select value={visibilite} onChange={(e) => setVisibilite(e.target.value)}>
              <option value="">Toutes</option>
              {Object.entries(LIBELLE_VISIBILITE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>

          {estAdmin && (
            <label className="filtre">
              <span>Boutique</span>
              <select value={boutiqueId} onChange={(e) => setBoutiqueId(e.target.value)}>
                <option value="">Toutes</option>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </label>
          )}
        </div>
      </Carte>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>

      {!evenements ? <Chargement /> : evenements.length === 0 ? (
        <Vide titre="Aucun événement">
          Ajoutez une journée patine, un inventaire ou un rendez-vous client.
        </Vide>
      ) : (
        <div className="table-conteneur">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Titre</th>
                <th>Statut</th>
                <th>Visibilité</th>
                <th>Note</th>
                {estAdmin && <th>Boutique</th>}
                <th>Créé par</th>
                <th className="table__actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {evenements.map((e) => (
                <tr key={e.id} className={e.statut === 'annule' ? 'ligne--annulee' : ''}>
                  <td>
                    <strong>{formatDate(e.date)}</strong>
                    {e.heure && <div className="cellule__secondaire">{e.heure}</div>}
                  </td>
                  <td>
                    {e.titre}
                    {e.client_nom && (
                      <div className="cellule__secondaire">
                        <Link to={`/clients/${e.client_id}`} className="lien-table">
                          {[e.client_prenom, e.client_nom].filter(Boolean).join(' ')}
                        </Link>
                      </div>
                    )}
                  </td>
                  <td>
                    <Badge ton={TON_STATUT_EVENEMENT[e.statut]}>{LIBELLE_STATUT_EVENEMENT[e.statut]}</Badge>
                    {e.statut === 'prevu' && e.date < dateDuJour() && (
                      <div className="cellule__secondaire">passé, à solder</div>
                    )}
                  </td>
                  <td>
                    <Badge ton={`visibilite-${e.visibilite}`}>{LIBELLE_VISIBILITE[e.visibilite]}</Badge>
                  </td>
                  <td className="cellule__secondaire">{e.note ?? '—'}</td>
                  {estAdmin && <td>{e.boutique_nom}</td>}
                  <td className="cellule__secondaire">{e.cree_par_nom ?? '—'}</td>
                  <td className="table__actions">
                    {e.modifiable ? (
                      <div className="actions-ligne">
                        {e.statut === 'prevu' ? (
                          <>
                            <Bouton taille="petit" variante="primaire" onClick={() => changerStatut(e, 'honore')}>Honoré</Bouton>
                            <Bouton taille="petit" onClick={() => changerStatut(e, 'annule')}>Annulé</Bouton>
                          </>
                        ) : (
                          <Bouton taille="petit" onClick={() => changerStatut(e, 'prevu')}>Rétablir</Bouton>
                        )}
                        <Bouton taille="petit" onClick={() => setModale(e)}>Modifier</Bouton>
                        <Bouton variante="fantome" taille="petit" onClick={() => supprimer(e)}>Supprimer</Bouton>
                      </div>
                    ) : (
                      <span className="cellule__secondaire">Lecture seule</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modale && (
        <ModaleEvenement
          evenement={modale.id ? modale : null}
          boutiqueParDefaut={boutiqueId ? Number(boutiqueId) : null}
          onFermer={() => setModale(null)}
          onEnregistre={async () => { setModale(null); await charger(); }}
        />
      )}
    </div>
  );
}
