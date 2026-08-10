import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Carte, Chargement, Vide } from '../components/ui.jsx';
import { echeanceLisible, formatDate, formatNomClient, formatPrix } from '../lib/format.js';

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
    <div className="histo">
      {donnees.map((d) => (
        <div className="histo__colonne" key={d.mois} title={`${d.nb} paire(s) — ${formatPrix(d.ca)}`}>
          <div className="histo__barre" style={{ height: `${Math.max((d.nb / max) * 100, 4)}%` }} />
          <span className="histo__label">{d.mois.slice(5)}/{d.mois.slice(2, 4)}</span>
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const { estAdmin, utilisateur } = useAuth();
  const { boutiques } = useReferentiel();
  const [portee, setPortee] = useState('');
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);

  useEffect(() => {
    let annule = false;
    setDonnees(null);
    api.dashboard(estAdmin && portee ? { boutique_id: portee } : {})
      .then((d) => { if (!annule) setDonnees(d); })
      .catch((e) => { if (!annule) setErreur(e.message); });
    return () => { annule = true; };
  }, [estAdmin, portee]);

  if (erreur) return <Alerte>{erreur}</Alerte>;
  if (!donnees) return <Chargement />;

  const { rappels, volumes } = donnees;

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
            Relance soin à {donnees.delai_relance_mois} mois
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

      <div className="tuiles">
        <Tuile valeur={rappels.en_retard} libelle="Rappels en retard" ton="retard" lien="/rappels" />
        <Tuile valeur={rappels.aujourdhui} libelle="Échéances du jour" ton="aujourdhui" lien="/rappels" />
        <Tuile valeur={rappels.a_venir} libelle="Rappels à venir" ton="a_venir" lien="/rappels" />
        <Tuile valeur={volumes.clients} libelle="Clients" lien="/clients" />
        <Tuile valeur={volumes.paires} libelle="Paires suivies" />
        <Tuile valeur={volumes.soins} libelle="Soins réalisés" />
      </div>

      <div className="grille grille--2">
        <Carte
          titre="À traiter en priorité"
          action={<Link className="lien-action" to="/rappels">Voir la file complète →</Link>}
        >
          {donnees.rappels_urgents.length === 0 ? (
            <Vide titre="Rien à relancer">Aucun rappel ouvert sur ce périmètre.</Vide>
          ) : (
            <ul className="liste-rappels">
              {donnees.rappels_urgents.map((r) => {
                const echeance = echeanceLisible(r.date_echeance, donnees.aujourdhui);
                return (
                  <li key={r.id} className="liste-rappels__ligne">
                    <div>
                      <Link to={`/clients/${r.client_id}`} className="liste-rappels__client">
                        {formatNomClient(r)}
                      </Link>
                      <span className="liste-rappels__detail">
                        {r.modele_libelle ?? 'Sans paire'}
                        {r.client_telephone ? ` · ${r.client_telephone}` : ''}
                        {donnees.portee.globale ? ` · ${r.boutique_assignee_nom}` : ''}
                      </span>
                    </div>
                    <div className={`echeance echeance--${echeance.niveau}`}>
                      <strong>{echeance.texte}</strong>
                      <span>{formatDate(r.date_echeance)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Carte>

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
      </div>

      {donnees.par_boutique && (
        <Carte titre="Comparatif boutiques">
          <div className="table-conteneur">
            <table className="table">
              <thead>
                <tr>
                  <th>Boutique</th>
                  <th>Clients</th>
                  <th>Paires</th>
                  <th>Soins</th>
                  <th>Rappels ouverts</th>
                  <th>Dont en retard</th>
                </tr>
              </thead>
              <tbody>
                {donnees.par_boutique.map((b) => (
                  <tr key={b.id}>
                    <td><button type="button" className="lien-table" onClick={() => setPortee(String(b.id))}>{b.nom}</button></td>
                    <td>{b.clients}</td>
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
