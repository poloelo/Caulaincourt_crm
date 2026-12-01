import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Bouton, Carte, Chargement, Vide } from '../components/ui.jsx';
import Calendrier from '../components/Calendrier.jsx';
import NotesBoutique from '../components/NotesBoutique.jsx';
import {
  TON_TYPE_RAPPEL, dateDuJour, echeanceLisible, formatDate, formatNomClient, formatPrix, titreRappel,
} from '../lib/format.js';

function Tuile({ valeur, libelle, ton = 'neutre', lien }) {
  const contenu = (
    <>
      <span className="tuile__valeur">{valeur}</span>
      <span className="tuile__libelle">{libelle}</span>
    </>
  );
  return lien
    ? <Link to={lien} className={`tuile tuile--${ton} tuile--cliquable`}>{contenu}</Link>
    : <div className={`tuile tuile--${ton}`}>{contenu}</div>;
}

function Histogramme({ donnees }) {
  if (donnees.length === 0) return <Vide titre="Aucune vente sur les 12 derniers mois" />;
  const max = Math.max(...donnees.map((d) => d.nb), 1);
  return (
    <>
      <div className="histo">
        {donnees.map((d) => (
          <div
            className="histo__colonne"
            key={d.mois}
            title={`${d.nb} paire(s) — ${formatPrix(d.ca)} de paires vendues`}
          >
            <div className="histo__barre" style={{ height: `${Math.max((d.nb / max) * 100, 4)}%` }} />
            <span className="histo__label">{d.mois.slice(5)}/{d.mois.slice(2, 4)}</span>
          </div>
        ))}
      </div>
      {/* Les soins n'ont pas de prix et le stock n'a pas de mouvements : ce
          montant ne couvre que les paires. Le dire plutôt que de laisser lire
          un chiffre d'affaires de boutique. */}
      <p className="cellule__secondaire">
        Valeur des paires vendues uniquement — les soins et les produits ne sont pas chiffrés.
      </p>
    </>
  );
}

/** To-do « relances du jour » : échéances dues ou en retard, actionnables sur place. */
function RelancesDuJour({ relances, total, aujourdhui, portee, onAction, enCours }) {
  if (relances.length === 0) {
    return <Vide titre="Rien à relancer aujourd’hui">Les échéances à venir sont dans le calendrier.</Vide>;
  }

  return (
    <>
      {/* L'API plafonne la to-do à 50 lignes : le dire, plutôt que de laisser
          croire que la journée tient en une page. */}
      {total > relances.length && (
        <p className="cellule__secondaire">
          {relances.length} premières sur {total} — la file complète est dans l’onglet Rappels.
        </p>
      )}
      <ul className="todo">
        {relances.map((r) => {
          const echeance = echeanceLisible(r.date_echeance, aujourdhui);
          return (
            <li key={r.id} className={`todo__ligne todo__ligne--${echeance.niveau}`}>
              <div className="todo__info">
                <span className="todo__titre">
                  <span className={`pastille pastille--${TON_TYPE_RAPPEL[r.type] ?? 'libre'}`} />
                  {r.client_vip === 1 && <span className="etoile-vip" title="Client VIP">⭐</span>}
                  <Link to={`/clients/${r.client_id}`} className="lien-table">{formatNomClient(r)}</Link>
                </span>
                <span className="todo__detail">
                  {titreRappel(r)}
                  {r.modele_libelle ? ` · ${r.modele_libelle}` : ''}
                  {r.client_telephone ? ` · ${r.client_telephone}` : ''}
                  {portee.globale ? ` · ${r.boutique_assignee_nom}` : ''}
                  {r.nb_reports === 1 ? ' · reporté ×1' : ''}
                  {r.nb_reports >= 2 && <span className="echeance__reports echeance__reports--alerte"> reporté ×{r.nb_reports}</span>}
                </span>
                <span className={`etiquette etiquette--${echeance.niveau}`}>
                  {echeance.texte} — {formatDate(r.date_echeance)}
                </span>
              </div>
              <div className="actions-ligne">
                <Bouton
                  variante="primaire" taille="petit" disabled={enCours === r.id}
                  onClick={() => onAction(r, { statut: 'traite' })}
                >
                  Traité
                </Bouton>
                <Bouton
                  taille="petit" disabled={enCours === r.id}
                  onClick={() => onAction(r, { reporter: 7 })}
                >
                  +7 j
                </Bouton>
                <Bouton
                  variante="fantome" taille="petit" disabled={enCours === r.id}
                  onClick={() => onAction(r, { statut: 'ignore' })}
                >
                  Ignorer
                </Bouton>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function DashboardPage() {
  const { estAdmin, utilisateur } = useAuth();
  const { boutiques } = useReferentiel();
  const [portee, setPortee] = useState('');
  const [donnees, setDonnees] = useState(null);
  const [mois, setMois] = useState(() => dateDuJour().slice(0, 7));
  const [calendrier, setCalendrier] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [message, setMessage] = useState(null);
  const [enCours, setEnCours] = useState(null);

  const parametres = useCallback(
    () => (estAdmin && portee ? { boutique_id: portee } : {}),
    [estAdmin, portee],
  );

  const chargerDashboard = useCallback(async () => {
    try {
      setDonnees(await api.dashboard(parametres()));
    } catch (e) {
      setErreur(e.message);
    }
  }, [parametres]);

  const chargerCalendrier = useCallback(async () => {
    try {
      setCalendrier(await api.calendrier({ ...parametres(), mois }));
    } catch (e) {
      setErreur(e.message);
    }
  }, [parametres, mois]);

  useEffect(() => { chargerDashboard(); }, [chargerDashboard]);
  useEffect(() => { chargerCalendrier(); }, [chargerCalendrier]);

  const traiterRelance = async (rappel, action) => {
    setEnCours(rappel.id);
    setErreur(null);
    try {
      if (action.reporter) {
        await api.reporterRappel(rappel.id, { jours: action.reporter });
      } else {
        const { rappel_suivant: suivant } = await api.majRappel(rappel.id, { statut: action.statut });
        if (suivant) {
          setMessage(`Relance annuelle reconduite au ${formatDate(suivant.date_echeance)}.`);
        }
      }
      await Promise.all([chargerDashboard(), chargerCalendrier()]);
    } catch (e) {
      setErreur(e.message);
    } finally {
      setEnCours(null);
    }
  };

  if (erreur && !donnees) return <Alerte>{erreur}</Alerte>;
  if (!donnees) return <Chargement />;

  const { rappels, volumes } = donnees;
  const boutiqueNotes = estAdmin
    ? (portee ? Number(portee) : null)
    : utilisateur.boutique_id;

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Tableau de bord</h1>
          <p className="page__sous-titre">
            {donnees.portee.globale
              ? 'Vue consolidée — toutes boutiques'
              : donnees.portee.boutique_nom ?? utilisateur.boutique_nom}
            {' · '}
            Soin à {donnees.delai_relance_mois} mois · fournisseur à {donnees.delai_fournisseur_mois} mois
          </p>
        </div>

        {estAdmin && (
          <label className="filtre">
            <span>Boutique</span>
            <select value={portee} onChange={(e) => setPortee(e.target.value)}>
              <option value="">Toutes les boutiques</option>
              {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
            </select>
          </label>
        )}
      </div>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>
      <Alerte ton="succes" onFermer={() => setMessage(null)}>{message}</Alerte>

      <div className="tuiles">
        <Tuile valeur={rappels.en_retard} libelle="Rappels en retard" ton="retard" lien="/rappels" />
        <Tuile valeur={rappels.aujourdhui} libelle="Échéances du jour" ton="aujourdhui" lien="/rappels" />
        <Tuile valeur={volumes.clients} libelle="Clients" lien="/clients" />
        <Tuile valeur={volumes.vip} libelle="Clients VIP" ton="vip" lien="/clients" />
        <Tuile valeur={volumes.paires} libelle="Paires suivies" />
        <Tuile valeur={volumes.soins} libelle="Soins réalisés" />
        <Tuile
          valeur={donnees.alertes_stock}
          libelle="Alertes stock"
          ton={donnees.alertes_stock > 0 ? 'retard' : 'neutre'}
          lien="/stock"
        />
      </div>

      <div className="grille grille--2">
        <Carte
          // `a_traiter_maintenant` et non la longueur de la liste : celle-ci est
          // plafonnée à 50 côté API, et annoncerait « 50 » un jour à 120.
          titre={`Relances du jour (${rappels.a_traiter_maintenant})`}
          action={<Link className="lien-action" to="/rappels">Voir la file complète →</Link>}
        >
          <RelancesDuJour
            relances={donnees.relances_du_jour}
            total={rappels.a_traiter_maintenant}
            aujourdhui={donnees.aujourdhui}
            portee={donnees.portee}
            onAction={traiterRelance}
            enCours={enCours}
          />
          <p className="cellule__secondaire">
            Depuis le début : {rappels.traites} relance{rappels.traites > 1 ? 's' : ''} traitée
            {rappels.traites > 1 ? 's' : ''} · {rappels.ignores} ignorée
            {rappels.ignores > 1 ? 's' : ''} · {rappels.a_venir} à venir
          </p>
        </Carte>

        <Carte titre="Calendrier">
          {calendrier
            ? (
              <Calendrier
                donnees={calendrier}
                mois={mois}
                onChangerMois={setMois}
                aujourdhui={donnees.aujourdhui}
              />
            )
            : <Chargement />}
        </Carte>
      </div>

      <div className="grille grille--2">
        <Carte titre="Paires vendues (12 derniers mois)">
          <Histogramme donnees={donnees.ventes_par_mois} />
          <div className="repartition">
            {donnees.par_collection.slice(0, 5).map((c) => (
              <div className="repartition__ligne" key={c.collection}>
                <span>{c.collection}</span>
                <span className="repartition__valeur">{c.nb}</span>
              </div>
            ))}
          </div>
        </Carte>

        {boutiqueNotes ? (
          <NotesBoutique
            boutiqueId={estAdmin ? boutiqueNotes : null}
            boutiqueNom={donnees.portee.boutique_nom ?? utilisateur.boutique_nom}
          />
        ) : (
          <Carte titre="Notes de la boutique">
            <Vide titre="Choisissez une boutique">
              Les notes sont propres à chaque point de vente : sélectionnez une boutique
              en haut de page pour la consulter.
            </Vide>
          </Carte>
        )}
      </div>

      {donnees.par_boutique && (
        <Carte titre="Comparatif boutiques">
          <div className="table-conteneur">
            <table className="table">
              <thead>
                <tr>
                  <th>Boutique</th>
                  <th>Clients</th>
                  <th>Dont VIP</th>
                  <th>Paires</th>
                  <th>Soins</th>
                  <th>Rappels ouverts</th>
                  <th>Dont en retard</th>
                </tr>
              </thead>
              <tbody>
                {donnees.par_boutique.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <button type="button" className="lien-table" onClick={() => setPortee(String(b.id))}>
                        {b.nom}
                      </button>
                    </td>
                    <td>{b.clients}</td>
                    <td>{b.vip}</td>
                    <td>{b.paires}</td>
                    <td>{b.soins}</td>
                    <td>{b.rappels_ouverts}</td>
                    <td className={b.rappels_en_retard > 0 ? 'cellule--retard' : ''}>{b.rappels_en_retard}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Carte>
      )}
    </div>
  );
}
