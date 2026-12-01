import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Badge, Bouton, Carte, Chargement, Modale, Champ, Vide } from '../components/ui.jsx';
import {
  LIBELLE_STATUT, LIBELLE_TYPE_RAPPEL, TON_TYPE_RAPPEL, echeanceLisible, formatDate,
  formatNomClient, titreRappel,
} from '../lib/format.js';

function ModaleReport({ rappel, onFermer, onReporte }) {
  const [jours, setJours] = useState(15);
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const reporter = async (nbJours) => {
    setEnvoi(true);
    setErreur(null);
    try {
      const { rappel: maj } = await api.reporterRappel(rappel.id, { jours: nbJours });
      onReporte(maj);
      onFermer();
    } catch (e) {
      setErreur(e.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre="Reporter le rappel" onFermer={onFermer}>
      <p className="modale__intro">
        {formatNomClient(rappel)} — {rappel.modele_libelle ?? titreRappel(rappel)}<br />
        Échéance actuelle : <strong>{formatDate(rappel.date_echeance)}</strong>
        {rappel.nb_reports > 0 && ` · déjà reporté ${rappel.nb_reports} fois`}
      </p>
      <Alerte>{erreur}</Alerte>
      <div className="actions-rapides">
        {[7, 15, 30, 90].map((n) => (
          <Bouton key={n} onClick={() => reporter(n)} disabled={envoi}>+{n} j</Bouton>
        ))}
      </div>
      <Champ label="Autre délai (jours)">
        <input type="number" min="1" max="3650" value={jours} onChange={(e) => setJours(e.target.value)} />
      </Champ>
      <div className="modale__actions">
        <Bouton onClick={onFermer}>Annuler</Bouton>
        <Bouton variante="primaire" onClick={() => reporter(Number(jours))} disabled={envoi}>
          Reporter
        </Bouton>
      </div>
    </Modale>
  );
}

export default function RappelsPage() {
  const { estAdmin } = useAuth();
  const { boutiques } = useReferentiel();
  const [filtres, setFiltres] = useState({
    statut: 'a_traiter', type: '', boutique_id: '', q: '', reports_min: '',
  });
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [message, setMessage] = useState(null);
  const [aReporter, setAReporter] = useState(null);
  const [enCours, setEnCours] = useState(null);

  const charger = useCallback(async () => {
    try {
      const params = {
        statut: filtres.statut, type: filtres.type, q: filtres.q, reports_min: filtres.reports_min,
      };
      if (estAdmin && filtres.boutique_id) params.boutique_id = filtres.boutique_id;
      setDonnees(await api.rappels(params));
    } catch (e) {
      setErreur(e.message);
    }
  }, [filtres, estAdmin]);

  useEffect(() => { charger(); }, [charger]);

  const changerStatut = async (rappel, statut) => {
    setEnCours(rappel.id);
    setErreur(null);
    try {
      const { rappel_suivant: suivant } = await api.majRappel(rappel.id, { statut });
      // Les rappels annuels (VIP) sont reconduits à la clôture : on le dit,
      // sinon le rappel semble simplement disparaître de la file.
      if (suivant) {
        setMessage(
          `Relance annuelle de ${formatNomClient(rappel)} reconduite au ${formatDate(suivant.date_echeance)}.`,
        );
      }
      await charger();
    } catch (e) {
      setErreur(e.message);
    } finally {
      setEnCours(null);
    }
  };

  if (erreur && !donnees) return <Alerte>{erreur}</Alerte>;
  if (!donnees) return <Chargement />;

  const { rappels, stats, aujourdhui, total } = donnees;

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Rappels</h1>
          <p className="page__sous-titre">
            {stats.ouverts} ouverts · {stats.en_retard} en retard · {stats.aujourdhui} aujourd’hui
          </p>
        </div>
      </div>

      <Carte className="carte--filtres">
        <div className="filtres">
          <label className="filtre">
            <span>Statut</span>
            <select value={filtres.statut} onChange={(e) => setFiltres({ ...filtres, statut: e.target.value })}>
              <option value="a_traiter">À traiter</option>
              <option value="traite">Traités</option>
              <option value="ignore">Ignorés</option>
              <option value="tous">Tous</option>
            </select>
          </label>

          <label className="filtre">
            <span>Type</span>
            <select value={filtres.type} onChange={(e) => setFiltres({ ...filtres, type: e.target.value })}>
              <option value="">Tous</option>
              <option value="soin">Soin</option>
              <option value="fournisseur">Fournisseur (MTO)</option>
              <option value="anniversaire">Anniversaire</option>
              <option value="collection_hiver">Collection hiver</option>
              <option value="collection_ete">Collection été</option>
              <option value="renouvellement">Renouvellement</option>
              <option value="libre">Personnalisé</option>
            </select>
          </label>

          <label className="filtre">
            <span>Reports</span>
            <select
              value={filtres.reports_min}
              onChange={(e) => setFiltres({ ...filtres, reports_min: e.target.value })}
            >
              <option value="">Tous</option>
              <option value="2">Reportés 2 fois ou plus</option>
            </select>
          </label>

          {estAdmin && (
            <label className="filtre">
              <span>Boutique</span>
              <select
                value={filtres.boutique_id}
                onChange={(e) => setFiltres({ ...filtres, boutique_id: e.target.value })}
              >
                <option value="">Toutes</option>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </label>
          )}

          <label className="filtre filtre--large">
            <span>Recherche</span>
            <input
              type="search"
              placeholder="Client ou modèle…"
              value={filtres.q}
              onChange={(e) => setFiltres({ ...filtres, q: e.target.value })}
            />
          </label>
        </div>
      </Carte>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>
      <Alerte ton="succes" onFermer={() => setMessage(null)}>{message}</Alerte>
      {total > rappels.length && (
        <Alerte ton="info">
          {total} rappels correspondent à ce filtre : seuls les {rappels.length} premiers (par échéance)
          sont affichés. Affinez le filtre (type, boutique, recherche) pour voir les suivants.
        </Alerte>
      )}

      {rappels.length === 0 ? (
        <Vide titre="Aucun rappel sur ce filtre">
          Les rappels de soin sont créés automatiquement à l’ajout d’une paire.
        </Vide>
      ) : (
        <div className="table-conteneur">
          <table className="table table--rappels">
            <thead>
              <tr>
                <th>Échéance</th>
                <th>Client</th>
                <th>Paire</th>
                <th>Type</th>
                {estAdmin && <th>Boutique</th>}
                <th>Statut</th>
                <th className="table__actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rappels.map((r) => {
                const echeance = echeanceLisible(r.date_echeance, aujourdhui);
                const ouvert = r.statut === 'a_traiter';
                return (
                  <tr key={r.id} className={ouvert && echeance.niveau === 'retard' ? 'ligne--retard' : ''}>
                    <td>
                      <div className={`echeance echeance--${ouvert ? echeance.niveau : 'clos'}`}>
                        <strong>{formatDate(r.date_echeance)}</strong>
                        {ouvert && <span>{echeance.texte}</span>}
                        {r.nb_reports > 0 && (
                          <span
                            className={`echeance__reports${r.nb_reports >= 2 ? ' echeance__reports--alerte' : ''}`}
                            title={r.nb_reports >= 2 ? 'Client difficile à joindre ? Changez de canal ou de moment.' : undefined}
                          >
                            reporté ×{r.nb_reports}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {r.client_vip === 1 && <span className="etoile-vip" title="Client VIP">⭐</span>}
                      <Link to={`/clients/${r.client_id}`} className="lien-table">{formatNomClient(r)}</Link>
                      <div className="cellule__secondaire">{r.client_telephone ?? r.client_email ?? '—'}</div>
                    </td>
                    <td>
                      {r.modele_libelle ?? <em>—</em>}
                      {r.mto === 1 && <Badge ton="fournisseur">MTO</Badge>}
                      <div className="cellule__secondaire">
                        {[r.type_patine, r.forme && `forme ${r.forme}`].filter(Boolean).join(' · ')
                          || (r.libelle ?? '—')}
                        {r.dernier_soin ? ` · dernier soin ${formatDate(r.dernier_soin)}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className="type-rappel">
                        <span className={`pastille pastille--${TON_TYPE_RAPPEL[r.type] ?? 'libre'}`} />
                        {LIBELLE_TYPE_RAPPEL[r.type]}
                      </span>
                      {r.recurrence === 'annuelle' && <div className="cellule__secondaire">annuel</div>}
                    </td>
                    {estAdmin && <td>{r.boutique_assignee_nom}</td>}
                    <td>
                      <Badge ton={r.statut === 'a_traiter' ? 'ouvert' : r.statut === 'traite' ? 'succes' : 'neutre'}>
                        {LIBELLE_STATUT[r.statut]}
                      </Badge>
                    </td>
                    <td className="table__actions">
                      {ouvert ? (
                        <div className="actions-ligne">
                          <Bouton
                            variante="primaire"
                            taille="petit"
                            disabled={enCours === r.id}
                            onClick={() => changerStatut(r, 'traite')}
                          >
                            Traité
                          </Bouton>
                          <Bouton taille="petit" disabled={enCours === r.id} onClick={() => setAReporter(r)}>
                            Reporter
                          </Bouton>
                          <Bouton
                            variante="fantome"
                            taille="petit"
                            disabled={enCours === r.id}
                            onClick={() => changerStatut(r, 'ignore')}
                          >
                            Ignorer
                          </Bouton>
                        </div>
                      ) : (
                        <Bouton taille="petit" onClick={() => changerStatut(r, 'a_traiter')}>Rouvrir</Bouton>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {aReporter && (
        <ModaleReport
          rappel={aReporter}
          onFermer={() => setAReporter(null)}
          onReporte={charger}
        />
      )}
    </div>
  );
}
