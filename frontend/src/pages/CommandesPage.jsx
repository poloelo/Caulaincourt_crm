import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Badge, Bouton, Carte, Chargement, Vide } from '../components/ui.jsx';
import { formatDate, formatPrix } from '../lib/format.js';

const PAR_PAGE = 50;

/**
 * Écran transverse des ventes : « la commande de M. Dubois », « la référence
 * Shopify #CAUL-1234 », « les MTO pas encore arrivées ». Le modèle reste
 * client-centré : chaque ligne renvoie à la fiche du client, où la commande se
 * gère.
 */
export default function CommandesPage() {
  const { estAdmin } = useAuth();
  const { boutiques } = useReferentiel();
  const navigate = useNavigate();
  const [filtres, setFiltres] = useState({
    q: '', portee: 'ma_boutique', boutique_id: '', du: '', au: '', mto: '',
  });
  const [offset, setOffset] = useState(0);
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);

  const charger = useCallback(async (courants, decalage) => {
    try {
      const params = {
        q: courants.q, du: courants.du, au: courants.au, mto: courants.mto,
        portee: courants.portee, limite: PAR_PAGE, offset: decalage || '',
      };
      if (estAdmin && courants.boutique_id) params.boutique_id = courants.boutique_id;
      setDonnees(await api.commandes(params));
    } catch (e) {
      setErreur(e.message);
    }
  }, [estAdmin]);

  useEffect(() => {
    const t = setTimeout(() => charger(filtres, offset), 300);
    return () => clearTimeout(t);
  }, [filtres, offset, charger]);

  const maj = (champ) => (e) => { setOffset(0); setFiltres({ ...filtres, [champ]: e.target.value }); };

  const debut = donnees ? offset + 1 : 0;
  const fin = donnees ? offset + donnees.commandes.length : 0;

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Commandes</h1>
          <p className="page__sous-titre">
            {donnees ? `${donnees.total} commande${donnees.total > 1 ? 's' : ''}` : '…'}
            {' · '}pour enregistrer une vente, passez par la fiche du client
          </p>
        </div>
      </div>

      <Carte className="carte--filtres">
        <div className="filtres">
          <label className="filtre filtre--large">
            <span>Recherche</span>
            <input
              type="search"
              placeholder="Client, référence Shopify ou modèle…"
              value={filtres.q}
              onChange={maj('q')}
            />
          </label>
          {!estAdmin && (
            <label className="filtre">
              <span>Périmètre</span>
              <select value={filtres.portee} onChange={maj('portee')}>
                <option value="ma_boutique">Ma boutique</option>
                <option value="toutes">Toutes les boutiques</option>
              </select>
            </label>
          )}
          {estAdmin && (
            <label className="filtre">
              <span>Boutique</span>
              <select value={filtres.boutique_id} onChange={maj('boutique_id')}>
                <option value="">Toutes</option>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </label>
          )}
          <label className="filtre">
            <span>Du</span>
            <input type="date" value={filtres.du} onChange={maj('du')} />
          </label>
          <label className="filtre">
            <span>Au</span>
            <input type="date" value={filtres.au} onChange={maj('au')} />
          </label>
          <label className="filtre">
            <span>MTO</span>
            <select value={filtres.mto} onChange={maj('mto')}>
              <option value="">Toutes</option>
              <option value="en_cours">Avec MTO non reçue</option>
            </select>
          </label>
        </div>
      </Carte>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>

      {!donnees ? <Chargement /> : donnees.commandes.length === 0 ? (
        <Vide titre="Aucune commande sur ce filtre">
          {!estAdmin && filtres.portee === 'ma_boutique'
            ? 'Essayez d’élargir le périmètre à toutes les boutiques.'
            : 'Ajustez la recherche ou la période.'}
        </Vide>
      ) : (
        <div className="table-conteneur">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Client</th>
                <th>Paires</th>
                <th>Référence</th>
                <th>Boutique</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {donnees.commandes.map((c) => (
                <tr key={c.id} className="ligne--cliquable" onClick={() => navigate(`/clients/${c.client_id}`)}>
                  <td><strong>{formatDate(c.date_achat)}</strong></td>
                  <td>
                    <Link to={`/clients/${c.client_id}`} className="lien-table" onClick={(e) => e.stopPropagation()}>
                      {[c.client_prenom, c.client_nom].filter(Boolean).join(' ')}
                    </Link>
                  </td>
                  <td>
                    {c.modeles ?? '—'}
                    <div className="cellule__secondaire">
                      {c.nb_paires} paire{c.nb_paires > 1 ? 's' : ''}
                      {c.nb_mto_en_cours > 0 && <> · <Badge ton="fournisseur">{c.nb_mto_en_cours} MTO en attente</Badge></>}
                    </div>
                  </td>
                  <td className="cellule__secondaire">{c.reference_shopify ?? '—'}</td>
                  <td>{c.boutique_vente_nom}</td>
                  <td>{formatPrix(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {donnees && donnees.total > PAR_PAGE && (
        <div className="pagination">
          <Bouton taille="petit" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAR_PAGE))}>
            ← Précédentes
          </Bouton>
          <span className="pagination__position">{debut}–{fin} sur {donnees.total}</span>
          <Bouton taille="petit" disabled={fin >= donnees.total} onClick={() => setOffset(offset + PAR_PAGE)}>
            Suivantes →
          </Bouton>
        </div>
      )}
    </div>
  );
}
